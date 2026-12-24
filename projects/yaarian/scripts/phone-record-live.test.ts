import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { liveLines } from "./phone-record-live.js";
import { newTrack, takeDump, type Track } from "./phone-record.js";

const EPOCH = 1_766_500_000_000;
const ON = { recording: "yes" as const, mode: "communication" as const, speakerOff: "yes" as const };

/** A phone whose clock is the computer's plus EPOCH; `say(at, …)` is a line it wrote at `at` ms. */
function phone(index: 1 | 2) {
  const track: Track = newTrack({ index, serial: "SERIAL", androidVersion: "14", apiLevel: "34", abi: "a" });
  track.uid = 10_234;
  track.samples.push({ at: 0, phone: EPOCH, offset: { from: EPOCH, to: EPOCH } });
  const push = (at: number, rest: object) => void track.lines.push({ stamp: EPOCH + at, arrived: at, line: { v: 1, n: track.lines.length + 1, t: at, ...rest } as never });
  return {
    track,
    phase: (at: number, p: string, c: number | null = null) => push(at, { k: "phase", p, c, why: null }),
    reading: (at: number, energy: number | null, c = 1) => push(at, { k: "reading", c, energy }),
  };
}

describe("what the person sees during the recording", () => {
  it("says when both phones are ready, every 30 s how the call goes, and when the record is complete", () => {
    const [one, two] = [phone(1), phone(2)];
    const tell = liveLines(0);
    const at = (now: number) => tell([one.track, two.track], now);
    one.phase(1_000, "ready");
    assert.deepEqual(at(2_000), []);
    two.phase(3_000, "ready");
    assert.deepEqual(at(4_000), ["Both phones are ready. Tap Call on one and Accept on the other."]);
    assert.deepEqual(at(5_000), []);
    one.phase(10_000, "connected", 1);
    two.phase(10_000, "connected", 1);
    one.reading(15_000, 1);
    two.reading(15_000, 1);
    one.reading(40_000, 2);
    two.reading(20_000, 1);
    const [line, ...more] = at(42_000);
    assert.equal(line, "Call 1: phone 1 connected 0:32, sound 2 s ago, reading 2 s ago; phone 2 connected 0:32, sound 27 s ago, reading 22 s ago");
    assert.deepEqual([more, at(50_000)], [[], []]);
    assert.equal(at(73_000).length, 1);
    for (const of of [one, two]) {
      of.phase(80_000, "ended", 1);
      of.phase(90_000, "connected", 2);
      of.phase(100_000, "ended", 2);
    }
    // Two calls have ended, but nobody has blocked.
    assert.deepEqual(at(130_000), []);
    one.phase(101_000, "blocked", 2);
    assert.deepEqual(at(110_000), []);
    assert.deepEqual(at(116_000), ["The recording is complete. Press Ctrl-C."]);
    assert.deepEqual(at(200_000), []);
  });

  it("is not complete while one phone's second call is missing, and claims no sound from an unknown energy", () => {
    const [one, two] = [phone(1), phone(2)];
    const tell = liveLines(0);
    const at = (now: number) => tell([one.track, two.track], now);
    for (const of of [one, two]) {
      of.phase(10_000, "connected", 1);
      of.reading(15_000, 3);
    }
    one.reading(20_000, null);
    one.reading(25_000, 3);
    assert.match(at(31_000)[0]!, /phone 1 connected 0:21, sound 16 s ago/);
    one.phase(40_000, "ended", 1);
    two.phase(40_000, "ended", 1);
    // Phone 2's lines of the second call have not come.
    one.phase(80_000, "connected", 2);
    assert.match(at(90_000)[0]!, /Call 2: phone 1 connected 0:10, .*; phone 2 no call seen/);
    one.phase(100_000, "ended", 2);
    one.phase(100_200, "blocked", 2);
    assert.deepEqual(at(114_000), []);
    // Not yet 20 s after "blocked" (F-T-039-1828).
    assert.deepEqual(at(120_000), []);
    assert.match(at(120_300).join(), /^Not complete: the second call of phone 2 is not all in the record/);
    two.phase(80_000, "connected", 2);
    two.phase(100_000, "ended", 2);
    assert.deepEqual(at(150_000), ["The recording is complete. Press Ctrl-C."]);
  });

  it("says when a phone does not answer and when it answers again, and leaves a missing line to the recorder", () => {
    const [one, two] = [phone(1), phone(2)];
    const tell = liveLines(0);
    const at = (now: number) => tell([one.track, two.track], now);
    for (const from of [5_000, 5_200]) takeDump(one.track, { from, to: from + 20 }, { failed: "no answer" });
    assert.deepEqual(at(5_300), []);
    takeDump(one.track, { from: 5_400, to: 5_420 }, { failed: "no answer" });
    assert.deepEqual(at(5_500), ["Phone 1 does not answer (is the cable out?). The recording goes on."]);
    assert.deepEqual(at(6_000), []);
    takeDump(one.track, { from: 9_000, to: 9_300 }, ON);
    assert.deepEqual(at(9_400), ["Phone 1 answers again."]);
    takeDump(one.track, { from: 10_000, to: 15_000 }, { failed: "no answer in time" });
    assert.equal(at(15_100).length, 1);
    // No line of either phone has come: the recorder says so itself, once.
    assert.deepEqual([at(31_000), at(60_000)], [[], []]);
  });
});
