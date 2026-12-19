// T-026 design note (PR #57 at 5ce5f75), fresh Opus design review round 1: executable reproductions.
// Run: node design-round1-opus-repro.mjs   (exit 1 = at least one design claim fails; every check prints PASS/FAIL)
// The model follows the note literally: section 5 (server bump rules) and section 6 (client: one offer() entry
// point, apply if revision is higher, retire equal values only at idle dispatch, pending entries sent at once).
import assert from "node:assert/strict";

let failed = 0;
function check(name, fn) {
  try { fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.split("\n")[0]}`); }
}

// ---- Server: note section 5, per-viewer revisions --------------------------------------------------------------
class Server {
  constructor() { this.on = { V: false, F: false }; this.rev = { V: 1, F: 1 }; this.outbox = []; }
  other(x) { return x === "V" ? "F" : "V"; }
  proj(x) { return { mine: this.on[x], mutual: this.on[x] && this.on[this.other(x)], revision: this.rev[x] }; }
  key(p) { return `${p.mine}/${p.mutual}`; }
  put(x, enabled) {                       // consent PUT by x
    const y = this.other(x), wasEnabled = this.on[x];
    const before = { [x]: this.key(this.proj(x)), [y]: this.key(this.proj(y)) };
    this.on[x] = enabled;
    for (const s of [x, y]) if (this.key(this.proj(s)) !== before[s]) this.rev[s] += 1;   // bump iff projection changed
    this.outbox.push({ to: x, state: this.proj(x) });                                     // own sessions, every PUT
    const mine = this.proj(x);
    if (mine.mutual && !wasEnabled) {                                                    // to the friend only when it made consent mutual
      this.outbox.push({ to: y, state: this.proj(y), authorize: () => this.on.V && this.on.F });
    }                                                                                    // a revoke bumps y silently
    return mine;
  }
  get(x) { return this.proj(x); }
  deliver(to) {                          // best-effort delivery with the existing authorize check at send time
    const out = this.outbox.filter((e) => e.to === to && (!e.authorize || e.authorize())).map((e) => e.state);
    this.outbox = this.outbox.filter((e) => e.to !== to);
    return out;
  }
  dropAll(to) { this.outbox = this.outbox.filter((e) => e.to !== to); }  // events lost (offline viewer)
}

// ---- F-T-026-1: H2 understates what a revision jump reveals -------------------------------------------------
check("H2 case in the note: V on, F enables then disables while V offline; V's next GET shows no trace of F's activity", () => {
  const s = new Server();
  s.put("V", true);
  const before = s.get("V");
  s.put("F", true); s.dropAll("V"); s.put("F", false);
  const after = s.get("V");
  assert.equal(after.mutual, before.mutual);
  assert.equal(after.revision - before.revision, 0, `gap ${after.revision - before.revision} with an unchanged value reveals F's on/off`);
});

check("Reverse case missing from H2/D-057: a silent revoke and re-enable is revealed by an ORDINARY delivered event (no polling)", () => {
  const s = new Server();
  s.put("V", true); s.put("F", true);
  const confirmed = s.deliver("V").at(-1);            // V's app holds: mutual true at revision r
  assert.equal(confirmed.mutual, true);
  s.put("F", false);                                   // silent revoke: V bumped, no event
  s.put("F", true);                                    // re-enable: event to V (authorize passes)
  const ev = s.deliver("V").at(-1);
  assert.deepEqual([ev.mine, ev.mutual], [confirmed.mine, confirmed.mutual]);
  // Without revisions this event equals what V shows: zero information. With revisions:
  assert.equal(ev.revision - confirmed.revision, 1, `event revision jumps by ${ev.revision - confirmed.revision} with the same value: V learns F revoked silently and re-enabled`);
});

check("F's toggle cycles are countable: k silent revoke/re-enable cycles while V is on give a jump of 2k", () => {
  const s = new Server();
  s.put("V", true); s.put("F", true);
  const r0 = s.deliver("V").at(-1).revision;
  for (let i = 0; i < 3; i++) { s.put("F", false); s.put("F", true); }
  const r1 = s.deliver("V").at(-1).revision;
  assert.equal(r1 - r0, 1, `jump ${r1 - r0} = 2 x 3 cycles`);
});

// ---- F-T-026-2: H1 (a) promises "PUTs sent stay verbatim"; delta probe '5 timeout ...' cannot keep puts [false] -----
class Client {                                         // note section 6, consent resource, one field
  constructor(put) { this.confirmed = null; this.desired = null; this.inFlight = false; this.uncertain = false; this.putFn = put; this.puts = []; }
  offer(st) { if (this.confirmed === null || st.revision > this.confirmed.revision) this.confirmed = st; }
  intend(v) { this.desired = v; this.dispatch(); }
  dispatch() {
    if (this.inFlight || this.desired === null) return;
    if (!this.uncertain && this.confirmed && this.confirmed.mine === this.desired) { this.desired = null; return; } // rule 5 kept
    this.inFlight = true; this.puts.push(this.desired); this.desired = null;
  }
}
check("delta.test.ts '5 timeout requires one fresh read even if reply matches the hint' keeps puts === [false]", () => {
  // Probe: ready(on); onEvent(off) [another session disabled]; flip(false); ...; expect(puts).toEqual([false]).
  const c = new Client();
  c.offer({ mine: true, mutual: true, revision: 1 });   // initial GET
  c.offer({ mine: false, mutual: false, revision: 2 }); // event: another session's disable, now applied directly
  c.intend(false);                                      // flip(false): idle dispatch, equal to confirmed -> retired
  assert.deepEqual(c.puts, [false], `puts is ${JSON.stringify(c.puts)}: a PUT assertion changes, not only a hint assertion`);
});

process.exitCode = failed ? 1 : 0;
