import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

import { createDefaultDeps, parseCliArgs, runPhoneCallTest } from "./phone-call-test.js";
import { newTrack, recordText, takeDump, takeServerRead, type Server } from "./phone-record.js";
import { showRecord } from "./phone-show.js";
import { CLOCK, dumpsIn, find, good, readings, type World } from "./phone-world.js";

/** The record file of a run of the hint's test world, as the recorder would have written it. */
function recordOf(world: World, over: { asked?: number | null; blocks?: number } = {}): string {
  const tracks = world.phones.map((phone, i) => {
    const track = newTrack({ index: (i + 1) as 1 | 2, serial: "SERIAL", androidVersion: "14", apiLevel: "34", abi: "arm64-v8a" });
    track.uid = 10_234;
    // Two answers of one clock, one before every line and one after.
    track.samples.push({ at: 0, phone: 0, offset: { from: 0, to: 0 } }, { at: CLOCK * 2, phone: CLOCK * 2, offset: { from: 0, to: 0 } });
    for (const [n, line] of [...phone.lines].sort((a, b) => a.t - b.t).entries()) {
      const why = line.why ?? null;
      track.lines.push({ stamp: CLOCK + line.t, arrived: CLOCK + line.t, line: { v: 1, n: n + 1, ...line, ...(line.k === "phase" ? { why } : {}) } as never });
    }
    for (const { from, to, audio } of phone.dumps) takeDump(track, { from, to }, audio);
    return track;
  });
  const server: Server = { reason: "the run's database could not be read", lastRead: null, changes: [] };
  const call = (at: number) => ({ state: "ended", created_at: new Date(CLOCK + at), accepted_at: new Date(CLOCK + at + 1_000) });
  const asked = over.asked === undefined ? 445_000 : over.asked;
  if (asked !== null) takeServerRead(server, { from: CLOCK + asked, to: CLOCK + asked + 10 }, [call(9_000), call(399_000)], over.blocks ?? 1);
  return recordText({ startWall: 0, start: 0, commit: "abc1234", proof: "b", tracks, server, now: CLOCK * 2, nowWall: CLOCK * 2 }, "ended by hand");
}

const shown = (text: string) => showRecord(text).join("\n");
const hint = (out: string, rule: number) => new RegExp(`^  rule ${rule}: (\\w+)`, "m").exec(out)?.[1];
const row = (out: string, phone: number, start: string) =>
  out.split(/^Phone /m)[phone]!.split("\n").slice(1).find((line) => line.trim().startsWith(start)) ?? "";

describe("the table of a record", () => {
  it("shows the numbers of a healthy run, and the hint below them", () => {
    const out = shown(recordOf(good()));
    for (const rule of [0, 1, 2, 3, 4, 5, 6, 7]) assert.equal(hint(out, rule), "PASS", `rule ${rule}\n${out}`);
    assert.ok(out.indexOf("Phone 1") < out.indexOf("only a hint") && out.indexOf("Server:") < out.indexOf("only a hint"));
    assert.match(out, /abc1234.*ended by hand/);
    assert.match(row(out, 1, "1 "), /call 1: 306\.0 s from "connected" to "ended", "local"; call 2: 31\.0 s from "connected" to "ended", "local"/);
    assert.match(row(out, 1, "2 "), /up: 60 of 60 known, 60 tcp 17881; down: 60 of 60 known, 60 tcp 17881/);
    assert.match(row(out, 1, "3 "), /largest gap between readings 5\.0 s; bytes without growth at most 5\.0 s up, 5\.0 s down/);
    assert.match(row(out, 2, "4 "), /dumps, at most \d\.\d s without a look; recording no: 0; not communication mode: 0; speaker on: 0; not understood: 0/);
    assert.match(row(out, 1, "5 "), /End tapped at 1315\.0 on phone 1; this phone ended 1\.0 s after it; last dumps before: yes yes yes; first off 1\.\d s after/);
    assert.match(row(out, 1, "7 "), /call 1: \d+ dumps, microphone on in 0.*call 2: \d+ dumps, microphone on in 0/);
    assert.match(out, /Server: call 1 ended.*call 2 ended.*a block stands/);
    assert.doesNotMatch(out, /SERIAL/);
  });

  it("keeps a line whose time is not known, and places nothing by it", () => {
    const record = JSON.parse(recordOf(good()));
    for (const entry of record.phones[1].lines) entry.at = null;
    record.phones[1].clock.untrustedFrom = 12.5;
    const out = shown(JSON.stringify(record));
    assert.match(row(out, 2, "clock"), /lines without a known time [1-9]\d*; the clock could not be trusted from 12\.5/);
    assert.match(row(out, 2, "1 "), /call 1: 306\.0 s from "connected" to "ended"/);
    assert.match(row(out, 2, "3 "), /60 readings/);
    assert.match(row(out, 2, "4 "), /nothing: the time of the start or the end of the call is not known/);
    // Phone 1's own lines still say when it tapped End.
    assert.match(row(out, 2, "5 "), /End tapped at 1315\.0 on phone 1; this phone ended, how long after it is not known/);
    assert.match(row(out, 2, "7 "), /call 1: the time of its end is not known/);
    assert.match(out, /The program gives no hint: the time of [1-9]\d* lines of a call on the computer's clock is not known/);
    assert.doesNotMatch(out, /rule \d: PASS|overall:|\d{9,}/);
    for (const entry of record.phones[0].lines) entry.at = null;
    const neither = shown(JSON.stringify(record));
    assert.match(row(neither, 1, "5 "), /End tapped at a time not known on phone 1.*cannot be placed/);
    assert.doesNotMatch(neither, /\d{9,}/);
  });

  it("shows when the log was read and why each stretch ended, and the two words of the clock", () => {
    const record = JSON.parse(recordOf(good()));
    record.phones[0].log.readers = [{ from: 0.4, to: 100, lines: 2000, end: "cable" }, { from: 120, to: 450, lines: 0, end: "ended by us" }];
    record.phones[1].log.notRead = "the app's user id on the phone is not known";
    Object.assign(record.phones[0].clock, { jumped: false, drifted: true });
    const out = shown(JSON.stringify(record));
    assert.match(row(out, 1, "reading"), /from 0\.4 to 100\.0 \(2000 log lines, then: cable\), from 120\.0 to 450\.0 \(0 log lines, then: ended by us\); lines of the app between \d+\.\d and \d+\.\d/);
    assert.match(row(out, 2, "reading"), /the log was not read at any time \(the app's user id on the phone is not known\)/);
    assert.match(row(out, 1, "clock"), /jumped: no, drifted: YES/);
    assert.doesNotMatch(row(out, 2, "0 "), /log read/);
  });

  it("shows what the hint cannot see: a connection dead before the tap, a microphone off just before it", () => {
    const world = good();
    const [one] = world.phones;
    for (const reading of readings(one!)) if (reading.t > 295_000) Object.assign(reading, { bytesUp: 29_000, bytesDown: 29_000, energy: 290 });
    dumpsIn(one!, 312_500, 315_000, { recording: "no" });
    const out = shown(recordOf(world));
    assert.match(row(out, 1, "last readings"), /before the End tap: sent \+0 bytes, received \+0 bytes, sound energy \+0\.0/);
    assert.match(row(out, 2, "last readings"), /sent \+500 bytes/);
    assert.match(row(out, 1, "5 "), /last dumps before: no no no/);
  });

  it("shows faults as numbers", () => {
    const world = good();
    const [one, two] = world.phones;
    dumpsIn(one!, 100_000, 120_000, { speakerOff: "no" });
    dumpsIn(two!, 100_000, 120_000, null);
    readings(two!)[10]!.up = { proto: "udp", port: 50_000 };
    for (const reading of readings(two!).slice(20, 26)) reading.bytesDown = 2_000;
    Object.assign(find(two!, "ended", 1), { why: "lost" });
    const record = JSON.parse(recordOf(world));
    record.phones[0].lines.splice(30, 2);
    record.phones[0].dumps.push({ from: 1420, to: 1444.5, failed: "no answer", times: 9 });
    record.phones[0].portsLost.push(1421);
    const out = shown(JSON.stringify(record));
    assert.match(row(out, 1, "0 "), /lines lost 2/);
    assert.match(row(out, 1, "also"), /dumps failed 9 times, the longest stretch 24\.5 s; port mappings lost at 1421\.0/);
    assert.match(row(out, 1, "4 "), /speaker on: [1-9]/);
    assert.match(row(out, 2, "4 "), /at most 2\d\.\d s without a look/);
    assert.match(row(out, 2, "2 "), /up: 60 of 60 known, 59 tcp 17881, other: udp 50000 x1/);
    assert.match(row(out, 2, "3 "), /bytes without growth at most 5\.0 s up, 35\.0 s down/);
    assert.match(row(out, 2, "1 "), /"connected" to "ended", "lost"/);
  });

  it("says what was not seen, and gives the server no answer it did not give", () => {
    const early = shown(recordOf(good(), { asked: 200_000 }));
    assert.equal(hint(early, 5), "UNKNOWN");
    assert.equal(hint(early, 6), "UNKNOWN");
    const none = shown(recordOf(good(), { asked: null }));
    assert.match(none, /Server: not asked \(the run's database could not be read\)/);
    assert.equal(hint(none, 5), "UNKNOWN");
    // The first look is how it was found, not a change in that moment; accepted is another clock.
    assert.match(shown(recordOf(good())), /accepted at 1010\.0 by the computer's wall clock, ended already at the first look \(1445\.0\).*a block stands, already at the first look \(1445\.0\)/);
    const open = shown(recordOf(good(), { blocks: 0 }));
    assert.equal(hint(open, 6), "FAIL");
    const world = good();
    world.phones[1]!.lines = [];
    world.phones[1]!.dumps = [];
    const half = shown(recordOf(world));
    assert.match(row(half, 2, "1 "), /no call was seen connected/);
    assert.equal(hint(half, 4), "UNKNOWN");
  });
});

describe("--show", () => {
  const dir = mkdtempSync(join(tmpdir(), "phone-show-"));
  after(() => rmSync(dir, { recursive: true, force: true }));

  it("prints the table of a file without a lock or a phone, and says so of a file it cannot read", async () => {
    const path = join(dir, "run.json");
    writeFileSync(path, recordOf(good()));
    assert.deepEqual(parseCliArgs(["--show", path]), { mode: "show", file: path });
    assert.ok("error" in parseCliArgs(["--show"]) && "error" in parseCliArgs(["--show", path, "--proof"]));
    const lines: string[] = [];
    const deps = { ...createDefaultDeps(), print: (line: string) => void lines.push(line), execAdb: () => assert.fail("adb"), resolveAdb: () => assert.fail("adb") };
    assert.equal(await runPhoneCallTest({ mode: "show", file: path }, deps), 0);
    assert.match(lines.join("\n"), /only a hint/);
    for (const text of ["not json", "{\"record\":2}"]) {
      writeFileSync(path, text);
      lines.length = 0;
      assert.equal(await runPhoneCallTest({ mode: "show", file: path }, deps), 1);
      assert.deepEqual(lines, ["This file is not a record of a run that this program can read."]);
    }
  });
});
