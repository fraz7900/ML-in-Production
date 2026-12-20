// T-026 fix-pass-2 Opus check (F-T-026-102 / F-T-026-201). Independent model of scheme B (served watermark) for one
// friendship and one viewer V, used to test H2's residual sentence at fe0a420:
//   "If F (or V) turns consent off in the moment between recording and sending, the update is not sent, but V's number
//    has already moved, so V's next read shows (1) for that one cycle; a connection dropping in that moment does the same."
// Run: node fix2-opus-h2-residual-model.mjs   (exit 0 = every expectation below holds)
// Value = V's projection {mine, mutual}; warm-up is held constant (warmed) and left out.

const key = (v) => `${v.mine ? 1 : 0}${v.mutual ? 1 : 0}`;

function world() {
  const s = { vOn: true, fOn: false, servedRev: 1, served: null, shown: [] };
  const value = () => ({ mine: s.vOn, mutual: s.vOn && s.fOn });
  s.served = key(value());
  const rev = () => (key(value()) === s.served ? s.servedRev : s.servedRev + 1);
  const mark = () => {
    const r = rev();
    s.servedRev = r;
    s.served = key(value());
    return { rev: r, value: value() };
  };
  return {
    s,
    read: () => s.shown.push({ via: "GET", ...mark() }),
    vPut: (on) => { s.vOn = on; s.shown.push({ via: "PUT", ...mark() }); },
    fPut: (on) => { s.fOn = on; },
    // Friend job after F's enable made consent mutual. Step 1 (mark) commits; step 2 (send-time authorize) runs later.
    friendJobMark: () => {
      if (!(s.vOn && s.fOn)) return null;
      const pair = mark();
      return pair;
    },
    friendJobSend: (pair) => {
      if (pair && s.vOn && s.fOn && key(value()) === key(pair.value)) s.shown.push({ via: "event", ...pair });
    },
  };
}

const results = [];
const check = (name, ok, detail) => results.push({ name, ok, detail });

// Baseline: V on and holding (on, not mutual) at r1.
function start() {
  const w = world();
  w.read();
  return w;
}

// Case 1: F enables, mark commits, F revokes before send-time authorize; V's next GET.
{
  const w = start();
  w.fPut(true);
  const p = w.friendJobMark();
  w.fPut(false);
  w.friendJobSend(p);
  w.read();
  const [a, b] = w.s.shown;
  check("1 F revokes in the window: V's next read is +2 with an unchanged value (fact 1)",
    w.s.shown.length === 2 && b.rev - a.rev === 2 && key(a.value) === key(b.value), w.s.shown);
}

// Case 2: same race, but F re-enables before V reads (V on and connected, so the second friend job marks and sends).
{
  const w = start();
  w.fPut(true);
  const p1 = w.friendJobMark();
  w.fPut(false);
  w.friendJobSend(p1);
  w.fPut(true);
  const p2 = w.friendJobMark();
  w.friendJobSend(p2);
  w.read();
  const deltas = w.s.shown.slice(1).map((x, i) => [x.via, x.rev - w.s.shown[i].rev, key(x.value) !== key(w.s.shown[i].value)]);
  const leak = deltas.some(([, d, changed]) => d > 1 || (d > 0 && !changed));
  check("2 F revokes in the window, then re-enables before V reads: nothing reveals the hidden cycle", !leak, deltas);
}

// Case 3: V itself revokes in the window: the leak arrives in V's own PUT reply (value changed by V), not in a read.
{
  const w = start();
  w.fPut(true);
  const p = w.friendJobMark();
  w.vPut(false);
  w.friendJobSend(p);
  const [a, b] = w.s.shown;
  check("3 V revokes in the window: V's PUT reply jumps by 2 (V's own change is +1): F's brief enable is revealed",
    w.s.shown.length === 2 && b.via === "PUT" && b.rev - a.rev === 2, w.s.shown);
}

let failed = 0;
for (const r of results) {
  console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name}`);
  if (!r.ok) { failed += 1; console.log("   ", JSON.stringify(r.detail)); }
}
console.log(
  "\nReading: case 1 and 3 confirm the race leaks one brief 'both on' period, as H2 says. Case 2 shows the leak is not\n" +
  "certain: if F re-enables before V's next read, the served pair is current again and nothing reveals the cycle; in\n" +
  "case 3 the jump arrives in V's own PUT reply with a changed value. So H2's 'V's next read shows (1)' is a slight\n" +
  "overstatement ('can show', 'V's next read or own change'), in the conservative direction (F-T-026-201, MINOR).",
);
process.exit(failed ? 1 : 0);
