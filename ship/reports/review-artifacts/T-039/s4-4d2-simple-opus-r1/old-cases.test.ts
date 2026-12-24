/** The old reproductions of 1601, 1603, 1701, 1721, 1722 through the real recordCall (sweep.ts), with today's expectation. */
import assert from "node:assert/strict";
import { it } from "node:test";

import { clockSample, fit, lineSpans } from "../../projects/yaarian/scripts/phone-record-time.js";
import { record } from "./sweep.js";

const EPOCH = 1_766_500_000_000;
const sample = (sent: number, off: number, there = 20, back = 20) => clockSample(((EPOCH + sent + there + off) / 1000).toFixed(9), sent, sent + there + back)!;
const step = (at: number, by: number) => (s: number, i: number) => (i === 0 && s >= at ? by : 0);

it("1601: both of the old sample series are seen as a set clock", () => {
  for (const s of [[sample(0, 0), sample(10_000, 0), sample(20_000, -3_000, 800, 20)], [sample(0, 0), sample(10_000, 0), sample(20_000, -3_000)]]) {
    assert.equal(s.slice(1).every((b, i) => fit(s[i]!, b)), false);
  }
});
it("1603: no time between answers 100 s apart, a right one at 60 s", () => {
  const line = (c: number) => [{ stamp: EPOCH + c + 24, arrived: c + 60, line: { v: 1 as const, n: 1, t: c, k: "tap" as const, c: 1, b: "hear" as const } }];
  assert.deepEqual(lineSpans(line(50_000), [sample(0, 0, 5, 5), sample(100_000, 0, 5, 5)]), [null]);
  const [at] = lineSpans(line(30_000), [sample(0, 0, 5, 5), sample(60_000, 0, 5, 5)]);
  assert.ok(at!.from <= 30_000 && at!.to >= 30_000);
});
it("1701 and 1721: a set-back with the cable out before it is a disturbed run without a time", async () => {
  const r = await record({ ahead: step(37_200, -4_000), out: [20_000, 40_500] });
  assert.equal(r.reason, "Phone 1's clock was changed");
  assert.deepEqual([r.timed, r.left], [0, false]);
});
it("1722, named: a set-back after the last answer that the phone gave, cable out to the end", async () => {
  const r = await record({ ahead: step(31_137, -3_000), out: [38_000, 999_000] });
  const bad = r.file.phones[0].lines.filter((l: { at: { to: number } | null; line: { t: number } }) => l.at && l.at.to * 1000 < l.line.t - 1);
  console.log("disturbed:", r.reason ?? "no", "| wrong lines:", JSON.stringify(bad.map((l: { at: object; arrived: number; line: { t: number } }) => ({ truth: l.line.t / 1000, at: l.at, arrived: l.arrived }))), "| told:", JSON.stringify(r.said.filter(([, s]) => /Phone 1/.test(s))));
  assert.equal(bad.length, 0, "a time that is narrow and wrong");
});
it("1722, named: set and set back between two answers", async () => {
  const r = await record({ ahead: (s, i) => (i === 0 && s >= 22_000 && s < 28_000 ? -3_000 : 0) });
  console.log("disturbed:", r.reason ?? "no", "| wrong by at most", Math.round(r.worst), "ms");
});
it("the computer's pause in which both of its clocks stood still is not called a changed phone clock", async () => {
  const r = await record({ ahead: (s) => (s >= 12_000 ? 30_000 : 0), wall: (s) => (s >= 40_000 ? 30_000 : 0) });
  console.log(r.reason, r.said.filter(([, s]) => /count/.test(s)));
  assert.notEqual(r.reason, "Phone 1's clock was changed");
});
