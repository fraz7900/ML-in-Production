import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

import { clockDrifted, clockSample, fit, lineSpans, narrowest, type ReadLine } from "./phone-record-time.js";
import { appUid, newTrack, recordText, takeDump, takeLogLine, takeServerRead, writeRecord, type Server, type Track } from "./phone-record.js";

const EPOCH = 1_766_500_000_000;
const phone = { index: 1 as const, serial: "SERIAL-ONE", androidVersion: "14", apiLevel: "34", abi: "arm64-v8a" };
const message = (n: number, t: number) => `YHARNESS1 ${JSON.stringify({ v: 1, n, t, k: "phase", p: "ready", c: null, why: null })}`;
const logLine = (stamp: number, text: string, user = "10234") => `      ${(stamp / 1000).toFixed(6)} ${user}  1234  1250 I ReactNativeJS: ${text}`;
/** A `date` answer at `at` of the computer's clock, `ahead` ms ahead of it, after 20 ms each way. */
const sample = (at: number, ahead: number) => clockSample(((EPOCH + ahead + at + 20) / 1000).toFixed(9), at, at + 40)!;

describe("the lines of a log", () => {
  it("keeps only valid lines of our app, once, and counts the invalid ones", () => {
    const track: Track = { ...newTrack(phone), uid: appUid("package:com.anonymous.yaarian uid:10234\n") };
    for (const text of [
      "--------- beginning of main",
      logLine(EPOCH, message(1, 5)),
      logLine(EPOCH, message(1, 5)),
      logLine(EPOCH + 1, message(2, 6), "10999"),
      logLine(EPOCH + 2, "Alice Example called +49 151 2345678"),
      logLine(EPOCH + 3, 'YHARNESS1 {"v":1,"n":3,"who":"Alice Example"}'),
      "not a log line: YHARNESS1 +49 151 2345678",
    ]) takeLogLine(track, text, 0);
    assert.deepEqual([track.lines.length, track.lines[0]!.stamp, track.invalid], [1, EPOCH, 2]);
    assert.doesNotMatch(JSON.stringify(track.lines), /Alice|151/);
    // Android prints a short user name in place of the number.
    const early: Track = { ...newTrack(phone), uid: 10_002 };
    takeLogLine(early, logLine(EPOCH, message(1, 5), "u0_a2"), 0);
    assert.equal(early.lines.length, 1);
    const unknown = newTrack(phone);
    takeLogLine(unknown, logLine(EPOCH, message(1, 5)), 0);
    assert.deepEqual([unknown.lines.length, appUid("package:com.anonymous.yaarian.other uid:7")], [0, undefined]);
  });
});

describe("the clocks", () => {
  /** A line the app wrote at `at`, stamped `slow` ms later, by a clock `ahead` ms ahead. */
  const line = (at: number, n: number, { ahead = 0, slow = 0, start = 0 } = {}): ReadLine & { truth: number } =>
    ({ stamp: EPOCH + ahead + at + slow, arrived: at + slow + 30, line: JSON.parse(message(n, at - start).slice(10)), truth: at });
  const holds = (lines: ReturnType<typeof line>[], spans: ReturnType<typeof lineSpans>, widest: number) => {
    for (const [i, { truth }] of lines.entries()) {
      const { from, to } = spans[i]!;
      assert.ok(from <= truth && truth <= to && to - from <= widest, `line ${i}: ${truth} in ${from}..${to}`);
    }
  };

  it("reads a date answer with its error, a coarse one as wider, and nothing from other text", () => {
    const fine = sample(1_000, -3_000);
    assert.deepEqual([fine.offset.from - EPOCH, fine.offset.to - EPOCH].map(Math.round), [-3_020, -2_980]);
    const coarse = clockSample("1766500001", 1_000, 1_040)!;
    assert.equal(coarse.offset.to - coarse.offset.from, 1_040);
    assert.equal(clockSample("date: bad format", 0, 1), null);
    assert.equal(narrowest([coarse, fine]), fine);
  });

  it("gives a time only to a line with an answer on both sides, at most 60 s apart, widened for drift", () => {
    const off = [line(500, 1, { ahead: 3_000 }), line(12_000, 2, { ahead: 3_000 })];
    const steady = [sample(0, 3_000), sample(10_000, 3_000), sample(20_000, 3_000)];
    assert.equal(clockDrifted(steady), false);
    holds(off, lineSpans(off, steady), 200);
    assert.deepEqual(lineSpans(off, []), [null, null]);
    // Before the first answer and after the last: not known.
    assert.deepEqual(lineSpans(off, [sample(5_000, 3_000), sample(10_000, 3_000)]), [null, null]);
    // A clock that only runs fast has drifted, not been set.
    const slow = Array.from({ length: 40 }, (_, i) => sample(i * 10_000, 3_000 + i * 2));
    assert.deepEqual([slow.every((s, i) => i === 0 || fit(slow[i - 1]!, s)), clockDrifted(slow)], [true, true]);
    // 40 ms of round trip, and 50 ms on each side for the drift.
    const [span] = lineSpans([{ ...line(500, 1), arrived: 5_000 }], [sample(0, 0), sample(10_000, 0)]);
    assert.ok(span!.from <= 430 && span!.to >= 570, `${span!.from}..${span!.to}`);
    // Out and back by 24 ms within what a clock may drift: no time between answers 100 s apart (F-T-039-1603).
    const middle = [line(50_000, 1, { ahead: 24 })];
    assert.deepEqual(lineSpans(middle, [sample(0, 0), sample(100_000, 0)]), [null]);
    assert.notEqual(lineSpans(middle, [sample(0, 0), sample(60_000, 0)])[0], null);
  });

  it("is right in random worlds without a set clock, and every set clock that two answers show does not fit", () => {
    let seed = 7;
    const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    let setWorlds = 0;
    for (let world = 0; world < 1_000; world++) {
      const drift = (random() - 0.5) * 0.0008;
      const setAt = random() < 0.5 ? 10_000 + random() * 100_000 : Infinity;
      const by = (random() < 0.5 ? -1 : 1) * (1_000 + random() * 60_000);
      const ahead = (c: number) => 3_000 + c * drift + (c >= setAt ? by : 0);
      const samples = Array.from({ length: 13 }, (_, i) => {
        const [at, there, back] = [i * 10_000, 5 + random() * 300, 5 + random() * 300];
        return clockSample(((EPOCH + at + there + ahead(at + there)) / 1000).toFixed(9), at, at + there + back)!;
      });
      const shows = samples.some((s, i) => i > 0 && !fit(samples[i - 1]!, s));
      assert.equal(shows, setAt !== Infinity, `world ${world}: set at ${setAt} by ${by}`);
      if (shows) { setWorlds += 1; continue; }
      const truths = Array.from({ length: 30 }, () => 1_000 + random() * 115_000).toSorted((a, b) => a - b);
      const lines = truths.map((c, i) => {
        const late = i === 0 ? 5 : random() * (random() < 0.1 ? 2_000 : 40);
        return { stamp: EPOCH + ahead(c) + c + late, arrived: c + late + 30, line: JSON.parse(message(i + 1, Math.round(c)).slice(10)) };
      });
      for (const [i, at] of lineSpans(lines, samples).entries()) {
        const c = truths[i]!;
        assert.ok(at && at.from <= c + 1 && c - 1 <= at.to, `world ${world}: ${c} is not in ${at?.from}..${at?.to}`);
      }
    }
    assert.ok(setWorlds > 300 && setWorlds < 700, `${setWorlds}`);
  });

  it("widens a line that the log stamped late, measured anew after each start of the app", () => {
    // Then the app starts anew, and in its third start line 1 is lost.
    const lines = [line(500, 1), line(900, 2, { slow: 900 }), line(5_000, 3),
      line(50_000, 1, { start: 49_900 }), line(80_000, 2, { start: 49_900 }), line(92_000, 2, { start: 91_000 }), line(93_000, 3, { start: 91_000 })];
    const spans = lineSpans(lines, [sample(0, 0), sample(50_000, 0), sample(100_000, 0)]);
    assert.ok(spans.every((at) => at));
    holds(lines, spans, 1_100);
    assert.ok(spans.every((at, i) => i === 1 || at!.to - at!.from <= 200));
    assert.ok(spans[1]!.to - spans[1]!.from >= 900);
  });
});

describe("the record", () => {
  const ON = { recording: "yes" as const, mode: "communication" as const, speakerOff: "yes" as const };
  const nothing = (): Server => ({ reason: "not read yet", lastRead: null, changes: [] });
  const written = (tracks: Track[], server: Server) =>
    JSON.parse(recordText({ startWall: EPOCH, start: 1_000, commit: "abc1234", proof: "b", tracks, server, now: 30_000, nowWall: EPOCH + 29_500 }, "not finished"));

  it("counts seconds from its start, says what was not seen, and names no phone", () => {
    const track: Track = { ...newTrack(phone), uid: 10_234 };
    track.samples.push(sample(1_000, 3_000), sample(12_000, 3_000));
    takeLogLine(track, logLine(EPOCH + 3_000 + 2_500, message(1, 5)), 2_550);
    track.readers.push({ from: 1_100, to: 9_000, lines: 4, end: "cable" }, { from: 10_000, to: 0, lines: 0, end: null });
    takeDump(track, { from: 2_000.4, to: 2_300.6 }, ON);
    for (const from of [3_000, 3_500, 4_000]) takeDump(track, { from, to: from + 100 }, { failed: "no answer" });
    takeDump(track, { from: 4_300, to: 9_300 }, { failed: "no answer in time" });
    takeDump(track, { from: 20_000, to: 20_100 }, { failed: "no answer in time" });
    track.portsLost.push(11_000);
    const old = { ...newTrack({ ...phone, index: 2 as never, androidVersion: "11; SERIAL-TWO", apiLevel: "30" }) };
    const record = written([track, old], nothing());
    assert.deepEqual([record.end, record.commit, record.proof, record.start], ["not finished", "abc1234", "b", new Date(EPOCH).toISOString()]);
    const [one, two] = record.phones;
    assert.deepEqual(one.dumps, [
      { from: 1, to: 1.301, ...ON },
      { from: 2, to: 3.1, failed: "no answer", times: 3 },
      { from: 3.3, to: 8.3, failed: "no answer in time", times: 1 },
      { from: 19, to: 19.1, failed: "no answer in time", times: 1 },
    ]);
    assert.deepEqual([one.portsLost, one.lines.length, one.soundModeAndSpeaker, one.widestLine], [[10], 1, "reported", 0.12]);
    assert.ok(one.lines[0].at.from <= 1.5 && 1.5 <= one.lines[0].at.to);
    // The raw stamp by the phone's clock and the arrival, so that the span can be worked out again.
    assert.deepEqual([one.lines[0].stamp, one.lines[0].arrived], [5.5, 1.55]);
    // When the log was really being read; what still runs ends now.
    assert.deepEqual(one.log, { invalidLines: 0, readers: [
      { from: 0.1, to: 8, lines: 4, end: "cable" },
      { from: 9, to: 29, lines: 0, end: "still reading" },
    ] });
    assert.deepEqual([one.clock.drifted, record.disturbed], [false, undefined]);
    assert.deepEqual(record.lasted, { seconds: 29, byWallClock: 29.5 });
    assert.ok(Math.abs(one.clock.samples[0].phoneAhead.from - 4) < 0.1, "against a wall clock that is 1 s behind the steady one");
    assert.deepEqual([two.android, two.soundModeAndSpeaker, two.log.notRead, two.log.readers, two.widestLine],
      ["unknown", "this Android does not say", "the app's user id on the phone is not known", [], null]);
    assert.doesNotMatch(JSON.stringify(record), /SERIAL|10234/);
  });

  it("keeps a change of the server's state with the window in which it happened", () => {
    const server = nothing();
    assert.deepEqual(written([], server).server, { asked: "not asked", reason: "not read yet", changes: [] });
    const row = (state: string) => ({ state, created_at: new Date(EPOCH + 20_000), accepted_at: null, id: "secret-id" });
    const read = (from: number, rows: Array<Record<string, unknown>>, blocks = 0) => takeServerRead(server, { from, to: from + 10 }, rows, blocks);
    read(2_000, []);
    read(4_000, [row("ringing")]);
    read(6_000, [row("ringing")]);
    read(8_000, [row("ended")]);
    read(10_000, [row("ended")], 1);
    const { asked, lastRead, changes } = written([], server).server;
    assert.deepEqual([asked, lastRead], ["yes", { from: 9, to: 9.01 }]);
    type Change = { at: { from: number; to: number }; calls: Array<{ state: string }>; blockStands: boolean };
    assert.deepEqual((changes as Change[]).map((c) => [c.at.from, c.at.to, c.calls[0]?.state, c.blockStands]), [
      [1, 1.01, undefined, false], [1, 3.01, "ringing", false], [5, 7.01, "ended", false], [7, 9.01, "ended", true],
    ]);
    // The first look is how it was found, not a change; these two times are by the wall clock and say so.
    assert.deepEqual((changes as Array<{ asFound?: boolean }>).map((c) => c.asFound), [true, undefined, undefined, undefined]);
    assert.deepEqual(changes[1].calls, [{ call: 1, state: "ringing", createdWall: 20, acceptedWall: null }]);
    assert.match(written([], server).times, /createdWall and acceptedWall.*wall clock/);
  });

  const dir = mkdtempSync(join(tmpdir(), "phone-record-"));
  after(() => rmSync(dir, { recursive: true, force: true }));

  it("is a file for its owner only, and stays whole when a write fails", () => {
    const runs = join(dir, "runs");
    const path = join(runs, "a.json");
    writeRecord(path, "{}");
    // A part file that someone else left, readable by all, is not written into (F-T-039-1610).
    writeFileSync(`${path}.part`, "old", { mode: 0o644 });
    writeRecord(path, "{\"a\":1}");
    assert.deepEqual([statSync(path).mode & 0o777, statSync(runs).mode & 0o777], [0o600, 0o700]);
    rmSync(`${path}.part`);
    chmodSync(runs, 0o500);
    try {
      assert.throws(() => writeRecord(path, "{\"a\":2}"));
    } finally {
      chmodSync(runs, 0o700);
    }
    assert.deepEqual([readFileSync(path, "utf8"), readdirSync(runs)], ["{\"a\":1}", ["a.json"]]);
  });

  it("keeps of a rejected line only that it was there, and counts it once (F-T-039-1609)", () => {
    const track: Track = { ...newTrack(phone), uid: 10_234 };
    const rejected = logLine(EPOCH, "YHARNESS1 {\"name\":\"Example Person\"}");
    assert.deepEqual([takeLogLine(track, rejected, 0), takeLogLine(track, rejected, 1)], [false, false]);
    assert.equal(track.invalid, 1);
    assert.doesNotMatch(JSON.stringify([...track.seen]), /Example/);
  });
});
