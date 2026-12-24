/** F-T-039-1701 through the real recordCall: a phone clock set back, and no line of this app start from before it. */
import assert from "node:assert/strict";
import { it } from "node:test";

import { rig, type Written } from "./rig.js";

const ready = (at: number, n: number, t: number): Written => ({ at, line: { v: 1, n, t, k: "phase", p: "ready", c: null, why: null } });
const every = (from: number, to: number, launched: number) =>
  Array.from({ length: Math.floor((to - from) / 1_000) + 1 }, (_, i) => ready(from + i * 1_000, i + 1, from + i * 1_000 - launched));

async function check(log: Written[], ahead: (at: number) => number, ms: number) {
  const r = rig([{ log, ahead }, {}]);
  const { record } = await r.record(ms);
  const [phone] = record.phones;
  assert.ok(phone.lines.length > 10);
  const wrong = phone.lines.filter((l: { arrived: number; at: { from: number; to: number } | null }) => {
    // The stand-in hands a line over at most 0.05 s after it was written.
    const truth = l.arrived;
    return l.at && (l.at.to < truth - 0.1 || l.at.from > truth);
  });
  assert.deepEqual(wrong.map((l: { line: { n: number }; at: unknown; arrived: number }) => ({ n: l.line.n, at: l.at, arrived: l.arrived })), [],
    `untrustedFrom ${phone.clock.untrustedFrom}, jumped ${phone.clock.jumped}`);
}

it("the first line of the run comes just after the phone's clock was set back 3 s", async () => {
  await check(every(21_500, 60_000, -500), (at) => (at < 21_000 ? 0 : -3_000), 70_000);
});

it("the app is started anew just after the phone's clock was set back 60 s", async () => {
  await check([...every(1_000, 70_000, -500), ...every(72_100, 110_000, 72_000)], (at) => (at < 71_000 ? 0 : -60_000), 120_000);
});

it("control: the clock is set back 3 s in the middle of one app start", async () => {
  await check(every(1_000, 60_000, -500), (at) => (at < 21_000 ? 0 : -3_000), 70_000);
});
