/**
 * Through the real recordCall: the mirror of F-T-039-1701. The clock is set back while the cable is out; the last lines of
 * an app start were written BEFORE that and arrive after the cable is back. Nothing of that start is from after it.
 */
import assert from "node:assert/strict";
import { it } from "node:test";

import { rig, type Written } from "./rig.js";

const tap = (at: number, n: number, launched: number): Written => ({ at, line: { v: 1, n, t: at - launched, k: "phase", p: "ready", c: null, why: null } });
const every = (from: number, to: number, launched: number, step = 1_000) =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => tap(from + i * step, i + 1, launched));

async function wrongLines(log: Written[], ahead: (at: number) => number, out: [number, number], ms: number) {
  const gone = (at: number) => at >= out[0] && at < out[1];
  const r = rig([{ log, ahead, adb: (_words, at) => (gone(at) ? "no" : undefined), reader: (at) => (gone(at) ? "ends" : "usual") }, {}]);
  const { record } = await r.record(ms);
  const [phone] = record.phones;
  assert.equal(phone.lines.length, log.length);
  const wrong = phone.lines.flatMap((l: { at: { from: number; to: number } | null; arrived: number }, i: number) => {
    const truth = log[i]!.at / 1_000;
    return l.at && (l.at.from > truth + 0.002 || l.at.to < truth - 0.002) ? [{ truth, at: l.at, arrived: l.arrived }] : [];
  });
  return { wrong, phone };
}

/** The moment the cable is back in moves in steps of 0.1 s through one round of the clock looks. */
async function scan(set: number, appGoesOn: boolean) {
  const bad: Array<{ back: number; wrong: unknown[]; untrustedFrom: number | null }> = [];
  for (let back = 60_000; back < 70_500; back += 100) {
    // The clock is set 3.3 s before the cable is back in; the app wrote its last line just before.
    const log = appGoesOn ? every(1_000, 90_000, -500, 300) : [...every(1_000, back - 3_400, -500, 300), ...every(80_500, 90_000, 80_000)];
    const { wrong, phone } = await wrongLines(log, (at) => (at < back - 3_300 ? 0 : set), [40_000, back], 100_000);
    if (wrong.length) bad.push({ back: back / 1_000, wrong, untrustedFrom: phone.clock.untrustedFrom });
  }
  return bad;
}

it("the last lines of an app start, written with the cable out before the clock was set back 4 s", async () => {
  const bad = await scan(-4_000, false);
  assert.equal(bad.length, 0, `wrong at ${bad.length} of 105 moments, first ${JSON.stringify(bad[0])}`);
});

it("control: the same, but the app goes on writing after the set-back", async () => {
  assert.equal((await scan(-4_000, true)).length, 0);
});

it("control: the same without a set clock", async () => {
  assert.equal((await scan(0, false)).length, 0);
});
