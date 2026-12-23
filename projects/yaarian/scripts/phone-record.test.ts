import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

import { clockJumped, clockSample, lineSpans, narrowest, type ReadLine } from "./phone-record-time.js";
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
    ]) takeLogLine(track, text);
    assert.deepEqual([track.lines.length, track.lines[0]!.stamp, track.invalid], [1, EPOCH, 2]);
    assert.doesNotMatch(JSON.stringify(track.lines), /Alice|151/);
    // Android prints a short user name in place of the number.
    const early: Track = { ...newTrack(phone), uid: 10_002 };
    takeLogLine(early, logLine(EPOCH, message(1, 5), "u0_a2"));
    assert.equal(early.lines.length, 1);
    const unknown = newTrack(phone);
    takeLogLine(unknown, logLine(EPOCH, message(1, 5)));
    assert.deepEqual([unknown.lines.length, appUid("package:com.anonymous.yaarian.other uid:7")], [0, undefined]);
  });
});

describe("the clocks", () => {
  /** A line the app wrote at `at`, stamped `slow` ms later, by a clock `ahead` ms ahead. */
  const line = (at: number, n: number, { ahead = 0, slow = 0, start = 0 } = {}): ReadLine & { truth: number } =>
    ({ stamp: EPOCH + ahead + at + slow, line: JSON.parse(message(n, at - start).slice(10)), truth: at });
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

  it("gives each line a span that holds its moment, also with a clock that is off or jumps", () => {
    const off = [line(500, 1, { ahead: 3_000 }), line(12_000, 2, { ahead: 3_000 })];
    const steady = [sample(0, 3_000), sample(10_000, 3_000), sample(20_000, 3_000)];
    assert.equal(clockJumped(steady), false);
    holds(off, lineSpans(off, steady), 100);
    const moved = [line(500, 1, { ahead: 3_000 }), line(12_000, 2, { ahead: 6_500 })];
    const samples = [sample(0, 3_000), sample(10_000, 6_500)];
    assert.equal(clockJumped(samples), true);
    // A clock set forward looks like lateness too: wide, but never wrong.
    holds(moved, lineSpans(moved, samples), 8_000);
    assert.deepEqual(lineSpans(off, []), [null, null]);
  });

  it("widens a line that the log stamped late, measured anew after each start of the app", () => {
    // Then the app starts anew, and in its third start line 1 is lost.
    const lines = [line(500, 1), line(900, 2, { slow: 900 }), line(5_000, 3),
      line(50_000, 1, { start: 49_900 }), line(80_000, 2, { start: 49_900 }), line(92_000, 2, { start: 91_000 }), line(93_000, 3, { start: 91_000 })];
    const spans = lineSpans(lines, [sample(0, 0), sample(100_000, 0)]);
    holds(lines, spans, 1_000);
    assert.ok(spans.every((at, i) => i === 1 || at!.to - at!.from <= 100));
    assert.ok(spans[1]!.to - spans[1]!.from >= 900);
  });
});

describe("the record", () => {
  const ON = { recording: "yes" as const, mode: "communication" as const, speakerOff: "yes" as const };
  const nothing = (): Server => ({ reason: "not read yet", lastRead: null, changes: [] });
  const written = (tracks: Track[], server: Server) =>
    JSON.parse(recordText({ startWall: EPOCH, start: 1_000, commit: "abc1234", proof: "b", tracks, server }, "not finished"));

  it("counts seconds from its start, says what was not seen, and names no phone", () => {
    const track: Track = { ...newTrack(phone), uid: 10_234 };
    track.samples.push(sample(1_000, 3_000));
    takeLogLine(track, logLine(EPOCH + 3_000 + 2_500, message(1, 5)));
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
    assert.deepEqual([one.portsLost, one.lines.length, one.log.read, one.soundModeAndSpeaker, one.widestLine], [[10], 1, "read", "reported", 0.04]);
    assert.ok(one.lines[0].at.from <= 1.5 && 1.5 <= one.lines[0].at.to);
    assert.ok(Math.abs(one.clock.samples[0].phoneAhead.from - 4) < 0.1, "against a wall clock that is 1 s behind the steady one");
    assert.deepEqual([two.android, two.soundModeAndSpeaker, two.log.read, two.widestLine], ["unknown", "this Android does not say", "not read: the app's user id on the phone is not known", null]);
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
    assert.deepEqual(changes[1].calls, [{ call: 1, state: "ringing", created: 20, accepted: null }]);
  });

  const dir = mkdtempSync(join(tmpdir(), "phone-record-"));
  after(() => rmSync(dir, { recursive: true, force: true }));

  it("is a file for its owner only, and stays whole when a write fails", () => {
    const path = join(dir, "runs", "a.json");
    writeRecord(path, "{}");
    writeRecord(path, "{\"a\":1}");
    assert.deepEqual([statSync(path).mode & 0o777, statSync(join(dir, "runs")).mode & 0o777, existsSync(`${path}.part`)], [0o600, 0o700, false]);
    mkdirSync(`${path}.part`);
    assert.throws(() => writeRecord(path, "{\"a\":2}"));
    assert.equal(readFileSync(path, "utf8"), "{\"a\":1}");
  });
});
