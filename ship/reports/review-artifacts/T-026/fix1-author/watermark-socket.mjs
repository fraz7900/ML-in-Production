// T-026 design fix pass 1: scratch adaptation of design-round1-opus-repro.mjs to the served-watermark scheme
// (revision-design.md section 1, scheme B). Run: node watermark-repro.mjs   (exit 1 = a check failed)
// Server: per viewer, revision = served_rev if the value equals served_value, else served_rev + 1. A pair is marked
// (served := pair) BEFORE it is sent: GET and PUT replies and own-session events in the write transaction; a friend
// event in its own transaction at delivery, only if authorize passes AND the current pair equals the event's pair.
import assert from "node:assert/strict";

let failed = 0;
function check(name, fn) {
  try { fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.split("\n")[0]}`); }
}

class Watermark {
  constructor() {
    this.on = { V: false, F: false };
    this.served = { V: { rev: 1, key: "false/false" }, F: { rev: 1, key: "false/false" } };
    this.outbox = [];
    this.sent = { V: [], F: [] }; // every pair actually sent to the viewer, in send order
  }
  other(x) { return x === "V" ? "F" : "V"; }
  key(x) { return `${this.on[x]}/${this.on[x] && this.on[this.other(x)]}`; }
  rev(x) { return this.key(x) === this.served[x].key ? this.served[x].rev : this.served[x].rev + 1; }
  proj(x) { const [mine, mutual] = this.key(x).split("/").map((v) => v === "true"); return { mine, mutual, revision: this.rev(x) }; }
  mark(x) { const p = this.proj(x); this.served[x] = { rev: p.revision, key: this.key(x) }; return p; }
  send(x, p) { this.sent[x].push(p); return p; }
  put(x, enabled) {
    const y = this.other(x), wasEnabled = this.on[x];
    this.on[x] = enabled;
    const mine = this.mark(x);                              // reply and own-session event: marked in the transaction
    this.outbox.push({ to: x, state: mine });
    if (mine.mutual && !wasEnabled) this.outbox.push({ to: y, state: this.proj(y), friend: true }); // NOT marked yet
    return this.send(x, mine);
  }
  get(x) { return this.send(x, this.mark(x)); }
  deliver(to, connected = true, socketCheck = true) {
    const out = [];
    for (const e of this.outbox.filter((ev) => ev.to === to)) {
      if (e.friend && socketCheck && !connected) continue;   // fix pass 1: no socket -> dropped unmarked
      if (e.friend) {                                         // own transaction before the send
        if (!socketCheck && !connected) {                     // mutant: mark although nobody can receive it
          const current = this.proj(to);
          if (this.on.V && this.on.F && current.revision === e.state.revision) this.mark(to);
          continue;
        }
        const authorized = this.on.V && this.on.F;
        const current = this.proj(to);
        if (!authorized || current.revision !== e.state.revision || current.mutual !== e.state.mutual) continue;
        this.mark(to);
      }
      out.push(this.send(to, e.state));
    }
    this.outbox = this.outbox.filter((ev) => ev.to !== to);
    return out;
  }
  dropAll(to) { this.outbox = this.outbox.filter((e) => e.to !== to); }
}

// ---- Checks 1-3 (F-T-026-1), against scheme B --------------------------------------------------------------
check("1 H2 case: V on, F enables then disables while V offline; V's next GET shows no trace", () => {
  const s = new Watermark();
  s.put("V", true);
  const before = s.get("V");
  s.put("F", true); s.dropAll("V"); s.put("F", false);
  const after = s.get("V");
  assert.equal(after.mutual, before.mutual);
  assert.equal(after.revision - before.revision, 0, `gap ${after.revision - before.revision}`);
});

for (const [label, socketCheck, gap] of [["1b", true, 0], ["1b-mutant (no socket check)", false, 2]]) {
  check(`${label}: V on, F enables, the friend job runs while V has no socket, F disables; V's next GET`, () => {
    const s = new Watermark();
    s.put("V", true);
    const before = s.get("V");
    s.put("F", true); s.deliver("V", false, socketCheck); s.put("F", false);
    const after = s.get("V");
    assert.equal(after.mutual, before.mutual);
    assert.equal(after.revision - before.revision, gap, `gap ${after.revision - before.revision}`);
  });
}

check("2 reverse case: silent revoke then re-enable; the ordinary event carries no information", () => {
  const s = new Watermark();
  s.put("V", true); s.put("F", true);
  const confirmed = s.deliver("V").at(-1);
  s.put("F", false); s.put("F", true);
  const ev = s.deliver("V").at(-1);
  assert.deepEqual([ev.mine, ev.mutual], [confirmed.mine, confirmed.mutual]);
  // The round-1 check asserted a jump of exactly 1. Scheme B gives 0: the event equals what V holds and is discarded,
  // exactly as without revisions. (A jump of 1 with an unchanged value would itself reveal a hidden change.)
  assert.equal(ev.revision - confirmed.revision, 0, `jump ${ev.revision - confirmed.revision}`);
});

check("3 cycles: k silent revoke/re-enable cycles while V is on give no jump", () => {
  const s = new Watermark();
  s.put("V", true); s.put("F", true);
  const r0 = s.deliver("V").at(-1).revision;
  for (let i = 0; i < 3; i++) { s.put("F", false); s.put("F", true); }
  const r1 = s.deliver("V").at(-1).revision;
  assert.equal(r1 - r0, 0, `jump ${r1 - r0}`);
});

// ---- Check 4 (F-T-026-2): client rule unchanged by scheme B; puts [] is the correct outcome (H1) -------------
check("4 delta.test.ts:129 '5 timeout ...': puts is [] under revision ordering (listed under H1)", () => {
  let confirmed = null; const puts = [];
  const offer = (st) => { if (confirmed === null || st.revision > confirmed.revision) confirmed = st; };
  offer({ mine: true, mutual: true, revision: 1 });
  offer({ mine: false, mutual: false, revision: 2 });
  const desired = false;
  if (!(confirmed.mine === desired)) puts.push(desired); // rule 5: equal at idle dispatch, not uncertain: retired
  assert.deepEqual(puts, []);
});

// ---- Properties over random schedules: monotonic, unique, zero information, client converges -----------------
function rng(seed) { let x = seed >>> 0; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
function run(seed, steps) {
  const s = new Watermark(); const r = rng(seed);
  const client = { V: null, F: null };
  const offer = (x, p) => { if (client[x] === null || p.revision > client[x].revision) client[x] = p; };
  const markLog = { V: [], F: [] };
  const origMark = s.mark.bind(s);
  s.mark = (x) => { const before = { ...s.served[x] }; const p = origMark(x); markLog[x].push({ before, after: { ...s.served[x] } }); return p; };
  for (let i = 0; i < steps; i++) {
    const x = r() < 0.5 ? "V" : "F"; const op = r();
    if (op < 0.45) offer(x, s.put(x, r() < 0.5));
    else if (op < 0.6) offer(x, s.get(x));
    else if (op < 0.85) for (const p of s.deliver(x)) offer(x, p);
    else s.dropAll(x);
  }
  for (const x of ["V", "F"]) offer(x, s.get(x));
  return { s, client, markLog };
}
check("5 random schedules (2000 x 60 steps): served never decreases; one revision names one sent value", () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const { s, markLog } = run(seed, 60);
    for (const x of ["V", "F"]) {
      for (const m of markLog[x]) assert.ok(m.after.rev >= m.before.rev, `seed ${seed}: served decreased`);
      const names = new Map();
      for (const p of s.sent[x]) {
        const k = `${p.mine}/${p.mutual}`;
        assert.ok(!names.has(p.revision) || names.get(p.revision) === k, `seed ${seed}: revision ${p.revision} names two values`);
        names.set(p.revision, k);
      }
    }
  }
});
check("6 random schedules: every revision sent is a function of the viewer's earlier sent pairs and the value", () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const { s } = run(seed, 60);
    for (const x of ["V", "F"]) {
      let top = { rev: 1, key: "false/false" };
      for (const p of s.sent[x]) {
        const k = `${p.mine}/${p.mutual}`;
        if (p.revision < top.rev) continue;                   // a delayed older pair: the client discards it
        const expected = k === top.key ? top.rev : top.rev + 1;
        assert.equal(p.revision, expected, `seed ${seed}: revision carries information`);
        top = { rev: p.revision, key: k };
      }
    }
  }
});
check("7 random schedules: after a final GET each client holds exactly the server's value", () => {
  for (let seed = 1; seed <= 2000; seed++) {
    const { s, client } = run(seed, 60);
    for (const x of ["V", "F"]) assert.equal(`${client[x].mine}/${client[x].mutual}`, s.key(x), `seed ${seed}`);
  }
});

process.exitCode = failed ? 1 : 0;
