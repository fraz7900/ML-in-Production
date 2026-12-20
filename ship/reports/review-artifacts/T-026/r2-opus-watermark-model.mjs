// T-026 design note, round-2 delta review (Opus), PR #57 at 0ef30f5: an independent model of scheme B
// (revision-design.md section 1, "served watermark"), written before reading the author's fix1 models.
// Run: node r2-opus-watermark-model.mjs   (exit 1 = at least one check fails; every check prints PASS/FAIL)
//
// Server, per viewer x: served[x] = { rev, val }. Current revision is derived: rev if the current value equals val,
// else rev + 1. GET/PUT replies and own events are marked in the write's transaction. A friend event (consent became
// mutual) is a job: (1) socket check, (2) its own transaction: still mutual AND current pair equals the event's pair
// -> mark, commit, (3) delivery.event with the existing send-time authorize (still mutual), then socket.send.
// Today's behaviour (no revision) is modelled alongside: what V receives at all (event or push) in each scenario.
import assert from "node:assert/strict";

let failed = 0;
function check(name, fn) {
  try { fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.split("\n")[0]}`); }
}

const other = (x) => (x === "V" ? "F" : "V");
class Server {
  constructor({ socketCheck = true } = {}) {
    this.on = { V: false, F: false };
    this.served = { V: { rev: 1, val: "00" }, F: { rev: 1, val: "00" } };
    this.socket = { V: false, F: false };
    this.jobs = [];            // friend-event jobs, in queue order
    this.inbox = { V: [], F: [] }; // pairs that reached a socket
    this.marksUnsent = 0;      // friend-event marks whose send was then refused or lost (over-marks)
    this.overmarkCause = [];
    this.socketCheck = socketCheck;
  }
  value(x) { return `${+this.on[x]}${+(this.on[x] && this.on[other(x)])}`; } // mine, mutual (warmedUp fixed true)
  pair(x) {
    const s = this.served[x], v = this.value(x);
    return { rev: v === s.val ? s.rev : s.rev + 1, val: v };
  }
  mark(x, p) { this.served[x] = { rev: p.rev, val: p.val }; }
  get(x) { const p = this.pair(x); this.mark(x, p); return p; }
  put(x, enabled) {
    const y = other(x), was = this.on[x];
    this.on[x] = enabled;
    const mine = this.pair(x); this.mark(x, mine);
    if (this.socket[x]) this.inbox[x].push(mine);                 // own event, marked in the transaction
    if (this.on[x] && this.on[y] && !was) this.jobs.push({ to: y, pair: this.pair(y), stage: 0 });
    return mine;
  }
  // One step of the oldest job. Returns false when there is none.
  step(cause = "") {
    const job = this.jobs[0];
    if (!job) return false;
    const mutual = () => this.on.V && this.on.F;
    if (job.stage === 0) {                                        // socket check + mark transaction
      if (this.socketCheck && !this.socket[job.to]) { this.jobs.shift(); return true; }
      const cur = this.pair(job.to);
      if (!mutual() || cur.rev !== job.pair.rev || cur.val !== job.pair.val) { this.jobs.shift(); return true; }
      this.mark(job.to, cur); job.stage = 1; return true;
    }
    this.jobs.shift();                                            // stage 1: delivery.event, authorize at send time
    if (mutual() && this.socket[job.to]) this.inbox[job.to].push(job.pair);
    else {
      this.marksUnsent++;
      const who = !this.on.F ? " (F revoked)" : " (V revoked)";
      this.overmarkCause.push(mutual() ? "socket closed" : `authorize failed${who}${cause}`);
    }
    return true;
  }
  drain() { while (this.step()); }
}

// Today's code (no revision): does V receive anything (event or push) when F enables and disables quickly?
function todayReceives({ vConnected, revokeBeforeSend }) {
  // consent/routes.ts:94-103: event with authorize (still mutual at send) and push with canSend (still mutual).
  const mutualAtSend = !revokeBeforeSend;
  return { event: vConnected && mutualAtSend, push: mutualAtSend };
}

// ---- (a) claim: the friend event is marked only if V is connected (note section 1, model check 1b) ---------------
check("(a) V on and offline; F enables, job runs, F disables: V's next GET shows gap 0 (socket check holds)", () => {
  const s = new Server();
  s.put("V", true);
  const before = s.get("V");
  s.put("F", true); s.drain(); s.put("F", false);
  const after = s.get("V");
  assert.equal(after.val, before.val);
  assert.equal(after.rev - before.rev, 0);
});

check("(a') mutant without the socket check: the same trace shows gap 2 (fact 1 returns) -- expected to differ", () => {
  const s = new Server({ socketCheck: false });
  s.put("V", true);
  const before = s.get("V");
  s.put("F", true); s.drain(); s.put("F", false);
  const after = s.get("V");
  assert.equal(after.rev - before.rev, 2, "the mutant should leak; if not, the socket check is not what hides it");
});

// ---- Residual: V connected, F enables then revokes between the mark and the send (F-T-026-101) -----------------
check("Residual race: V on and CONNECTED; F enables, job marks, F revokes before the send -> V sees nothing now, " +
  "but V's next GET shows gap 2 with an unchanged value. Today V receives neither event nor push in this trace.", () => {
  const s = new Server();
  s.socket.V = true;
  s.put("V", true);
  const before = s.get("V");
  s.put("F", true);
  s.step();                 // mark (r+1, mutual) committed
  s.put("F", false);        // F revokes before delivery.event's per-socket authorize runs
  s.step();                 // send-time authorize fails: not sent
  assert.equal(s.inbox.V.filter((p) => p.val === "11").length, 0, "V was not sent the mutual pair");
  const after = s.get("V");
  const today = todayReceives({ vConnected: true, revokeBeforeSend: true });
  assert.deepEqual(today, { event: false, push: false });
  // Scheme B claim (H2): "It reveals nothing beyond the value itself"; residual described only as "lost in transit".
  assert.equal(after.rev - before.rev, 0,
    `gap ${after.rev - before.rev} with value unchanged: F's brief enable is revealed by F's own revoke, not by a transit loss (cause: ${s.overmarkCause})`);
});

// ---- Random schedules: ordering safety (uniqueness, monotonic) and which leaks remain -------------------------
function rng(seed) { let x = seed >>> 0 || 1; return () => ((x ^= x << 13, x ^= x >>> 17, x ^= x << 5) >>> 0) / 2 ** 32; }
function run(seed, steps = 60) {
  const r = rng(seed), s = new Server();
  const seen = new Map(); // rev -> val, everything V's account was ever shown
  let top = null, jumps = [];
  const show = (p) => {
    if (seen.has(p.rev)) assert.equal(seen.get(p.rev), p.val, `seed ${seed}: two values at revision ${p.rev}`);
    seen.set(p.rev, p.val);
    if (top && p.rev > top.rev) jumps.push({ gap: p.rev - top.rev, same: p.val === top.val });
    if (!top || p.rev > top.rev) top = p;
  };
  show(s.get("V"));
  for (let i = 0; i < steps; i++) {
    const a = r();
    const inboxLen = s.inbox.V.length;
    if (a < 0.2) s.put("F", r() < 0.5);
    else if (a < 0.3) show(s.put("V", r() < 0.5)); // V's own PUT reply is shown to V's account
    else if (a < 0.45) show(s.get("V"));
    else if (a < 0.55) s.socket.V = !s.socket.V;
    else s.step();
    for (const p of s.inbox.V.slice(inboxLen)) show(p);
  }
  const before = s.inbox.V.length;
  s.drain(); for (const p of s.inbox.V.slice(before)) show(p); show(s.get("V"));
  // A delayed older pair still reaches V (the note's "apart from delayed older pairs"), so the information test is:
  // every revision from 1 to the highest was eventually shown to V's account. A hole is a revision V never saw.
  const holes = [];
  for (let k = 1; k <= top.rev; k++) if (!seen.has(k)) holes.push(k);
  return { jumps, holes, overmarks: s.marksUnsent, causes: s.overmarkCause };
}
check("Random schedules (5000): every pair shown to V is unique per revision (ordering safety)", () => {
  for (let seed = 1; seed <= 5000; seed++) run(seed);
});
check("Random schedules (5000): a revision V never saw (a hole) occurs only with an over-mark; count the causes", () => {
  let leaks = 0, byF = 0, byV = 0, bySocket = 0;
  for (let seed = 1; seed <= 5000; seed++) {
    const { holes, overmarks, causes } = run(seed);
    const leak = holes.length > 0;
    if (leak) {
      assert.ok(overmarks > 0, `seed ${seed}: a leak without any over-mark`);
      leaks++;
      if (causes.some((c) => c.includes("F revoked"))) byF++;
      else if (causes.some((c) => c.includes("V revoked"))) byV++;
      else bySocket++;
    }
  }
  console.log(`     schedules with a hole: ${leaks}; refused send-time authorize because F revoked: ${byF}; ` +
    `because V revoked: ${byV}; socket closed only: ${bySocket}`);
});

if (failed) { console.log(`${failed} check(s) FAIL`); process.exit(1); }
