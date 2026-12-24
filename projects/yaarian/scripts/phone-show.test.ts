import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

import { createDefaultDeps, parseCliArgs, runPhoneCallTest } from "./phone-call-test.js";
import { newTrack, recordText, takeDump, takeServerRead, type Server } from "./phone-record.js";
import { showRecord } from "./phone-show.js";
import { CLOCK, OFF, ON, drop, dumpsIn, find, good, readings, type World } from "./phone-world.js";

/** The record file of a run of the hint's test world, as the recorder would have written it. */
function recordOf(world: World, over: { asked?: number | null; blocks?: number; api?: string; disturbed?: string } = {}): string {
  const tracks = world.phones.map((phone, i) => {
    const apiLevel = over.api ?? "34";
    const track = newTrack({ index: (i + 1) as 1 | 2, serial: "SERIAL", androidVersion: apiLevel === "34" ? "14" : "11", apiLevel, abi: "arm64-v8a" });
    track.uid = 10_234;
    // Answers of one clock every 30 s, from before the first line to after the last.
    for (let at = 0; at <= CLOCK * 2; at += 30_000) track.samples.push({ at, phone: at, offset: { from: 0, to: 0 } });
    for (const [n, line] of [...phone.lines].sort((a, b) => a.t - b.t).entries()) {
      const why = line.why ?? null;
      track.lines.push({ stamp: CLOCK + line.t, arrived: CLOCK + line.t, line: { v: 1, n: n + 1, ...line, ...(line.k === "phase" ? { why } : {}) } as never });
    }
    for (const { from, to, audio } of phone.dumps) takeDump(track, { from, to }, audio);
    track.readers.push({ from: CLOCK, to: CLOCK + 450_000, lines: phone.lines.length, end: "ended by us" });
    return track;
  });
  const server: Server = { reason: "the run's database could not be read", lastRead: null, changes: [] };
  const call = (at: number) => ({ state: "ended", created_at: new Date(CLOCK + at), accepted_at: new Date(CLOCK + at + 1_000) });
  const asked = over.asked === undefined ? 445_000 : over.asked;
  if (asked !== null) takeServerRead(server, { from: CLOCK + asked, to: CLOCK + asked + 10 }, [call(9_000), call(399_000)], over.blocks ?? 1);
  const disturbed = over.disturbed ? { reason: over.disturbed, between: { from: CLOCK, to: CLOCK + 10_000 } } : undefined;
  return recordText({ startWall: 0, start: 0, commit: "abc1234", proof: "b", tracks, server, disturbed, now: CLOCK * 2, nowWall: CLOCK * 2 }, "ended by hand");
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
    assert.match(row(out, 1, "3 "), /largest gap between readings 5\.000 s \(at most 15\.5 s: kept\); bytes without growth at most 5\.000 s [^)]*\) up, 5\.000 s [^)]*\) down/);
    assert.match(row(out, 2, "4 "), /dumps, at most \d\.\d s without a look; recording no: 0; not communication mode: 0; speaker on: 0; not understood: 0/);
    assert.match(row(out, 1, "5 "), /End tapped at 1315\.0 on phone 1; this phone ended 1\.000 s \(at most 5 s: kept\) after it; last dumps before: yes yes yes; first off 1\.\d+ s \(at most 5 s: kept\) after/);
    assert.match(row(out, 1, "6 "), /Block tapped at 1430\.0 on phone 1/);
    assert.match(row(out, 1, "7 "), /call 1: \d+ dumps, microphone on in 0.*call 2: \d+ dumps, microphone on in 0/);
    assert.match(out, /Server: call 1 ended.*call 2 ended.*a block stands/);
    assert.doesNotMatch(out, /SERIAL/);
  });

  it("keeps a line whose time is not known, and places nothing by it", () => {
    const record = JSON.parse(recordOf(good()));
    for (const entry of record.phones[1].lines) entry.at = null;
    const out = shown(JSON.stringify(record));
    assert.match(row(out, 2, "clock"), /lines without a known time [1-9]\d*/);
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
    Object.assign(record.phones[1].log, { readers: [], notRead: "the app's user id on the phone is not known" });
    record.phones[0].clock.drifted = true;
    const out = shown(JSON.stringify(record));
    assert.match(row(out, 1, "reading"), /from 0\.4 to 100\.0 \(2000 log lines, then: cable\), from 120\.0 to 450\.0 \(0 log lines, then: ended by us\); lines of the app between \d+\.\d and \d+\.\d/);
    assert.match(row(out, 2, "reading"), /the log was not read at any time \(the app's user id on the phone is not known\)/);
    assert.match(row(out, 1, "clock"), /drifted: YES/);
    assert.doesNotMatch(row(out, 2, "0 "), /log read/);
  });

  it("shows what the hint cannot see: a connection dead before the tap, a microphone off just before it", () => {
    const world = good();
    const [one] = world.phones;
    for (const reading of readings(one!)) if (reading.t > 295_000) Object.assign(reading, { bytesUp: 29_000, bytesDown: 29_000, energy: 290 });
    dumpsIn(one!, 312_500, 315_000, { recording: "no" });
    const out = shown(recordOf(world));
    assert.match(row(out, 1, "last readings"), /before the End tap: sent bytes did not rise, 29000 to 29000; received bytes did not rise, 29000 to 29000; sound energy did not rise, 290 to 290/);
    assert.match(row(out, 2, "last readings"), /sent bytes rose, \d+ to \d+/);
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
    assert.match(row(out, 2, "3 "), /bytes without growth at most 5\.0\d0 s [^)]*\) up, 35\.000 s \(at most 15\.5 s: NOT KEPT\) down/);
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

/** The reader review's records (F-T-039-1661 to 1674): a world, and the "!!" line that shows its fault. */
const changed = (change: (world: World) => void, seed: number | "without jitter" = 7) => {
  const world = good(seed === "without jitter" ? undefined : seed);
  change(world);
  return world;
};
/** Both phones' long call with its one End tap at `at`, without jitter, so both were connected equally long. */
const endTapAt = (at: number) => changed(({ phones }) => {
  for (const p of phones) {
    drop(p, (l) => l.k === "reading" && l.c === 1 && l.t > at);
    // "ended" 40 ms after its 5 s: a limit just missed, which no rounding may hide.
    find(p, "ended").t = at + 5_040;
    dumpsIn(p, at + 4_000, 330_000, OFF);
  }
  find(phones[0]!, "end").t = at;
}, "without jitter");
const CASES: Array<[string, () => string, RegExp | null]> = [
  ["a good run", () => recordOf(good(7)), null],
  ["a good run with small energies", () => recordOf(changed(({ phones }) => {
    for (const p of phones) for (const c of [1, 2]) for (const r of readings(p, c)) r.energy = Number(((r.s as number) * 0.00264).toFixed(4));
  })), null],
  ["a good run on Android 11", () => recordOf(changed(({ phones }) => {
    for (const p of phones) dumpsIn(p, 0, 450_000, { mode: "unknown", speakerOff: "unknown" });
  }), { api: "30" }), null],
  // A gap just before a call's first line may hold lines of the call, as the hint also counts it.
  ["four lines lost just before the first call", () => {
    const record = JSON.parse(recordOf(good(7)));
    for (const entry of record.phones[0].lines) entry.line.n += 5;
    record.phones[0].lines.unshift({ at: { from: 1005, to: 1005 }, line: { v: 1, n: 1, t: 5_000, k: "phase", p: "start", c: null, why: null } });
    return JSON.stringify(record);
  }, /4 lines of call 1 were lost/],
  ["the sound stands for the last 40 s", () => recordOf(changed(({ phones }) => {
    for (const r of readings(phones[1]!)) if (r.t > 275_000) r.energy = 265;
  })), /sound energy last rose (39|4\d)\.\d s before/],
  ["a cable out for 20 s", () => recordOf(changed(({ phones }) => {
    for (const p of phones) for (const r of readings(p)) if (r.t > 150_000 && r.t < 172_000) Object.assign(r, { bytesUp: 14_000, bytesDown: 14_000 });
    dumpsIn(phones[0]!, 150_000, 170_000, null);
  })), /did not grow for 2\d\.\d+ s/],
  ["no reading in the last 55 s", () => recordOf(changed(({ phones }) => {
    drop(phones[1]!, (l) => l.k === "reading" && l.c === 1 && l.t > 265_000);
  })), /call 1, before the End tap: no reading for 5\d\.\d+ s/],
  ["the microphone on again within 5 s", () => recordOf(changed(({ phones }) => dumpsIn(phones[0]!, 317_400, 319_400, ON), "without jitter")),
    /ON AGAIN 2\.\d s after the End tap/],
  ["the microphone off in the call with Block", () => recordOf(changed(({ phones }) => {
    for (const r of readings(phones[0]!, 2)) r.mic = false;
  })), /microphone was OFF: in 0 readings of call 1, 5 of call 2/],
  ["296.5 s to the End tap", () => recordOf(changed(({ phones }) => {
    for (const p of phones) {
      drop(p, (l) => l.k === "reading" && l.c === 1 && l.t > 306_500);
      for (const l of p.lines) if (l.c === 1 && l.b === "end") l.t = 306_500; else if (l.c === 1 && l.p === "ended") l.t = 310_500;
      dumpsIn(p, 310_400, 330_000, OFF);
    }
  }, "without jitter")), /connected only 296\.500 s \(at least 298 s: NOT KEPT, close to the limit\)/],
  ["no dump for 20 s before Block", () => recordOf(changed(({ phones }) => dumpsIn(phones[0]!, 409_000, 430_000, null))),
    /call 2, before the Block tap: no dump for 2\d\.\d+ s/],
  ["the database last read before Block", () => recordOf(good(7), { asked: 405_000 }), /database was not read after the Block tap/],
  ["40 ms short of 298 s", () => recordOf(endTapAt(307_960)), /connected only 297\.960 s \(at least 298 s: NOT KEPT, close/],
  ["299 s on both phones: neither reached 300", () => recordOf(endTapAt(309_000)), /neither phone .* 299\.000 s \(at least 300 s: NOT KEPT, close/],
  // As the server closes the room: within 5 s of the tap, with bytes that rose until then.
  ["a good run whose other phone says lost just after End", () => recordOf(changed(({ phones }) => {
    find(phones[1]!, "ended").why = "lost";
  })), null],
  ["lost just after End, the bytes long stopped", () => recordOf(changed(({ phones }) => {
    find(phones[1]!, "ended").why = "lost";
    for (const r of readings(phones[1]!)) if (r.t > 295_000) Object.assign(r, { bytesUp: 28_000, bytesDown: 28_000 });
  })), /call 1 ended as "lost"/],
  ["counts that fell", () => recordOf(changed(({ phones }) => {
    for (const r of readings(phones[1]!)) if ((r.s as number) >= 150) Object.assign(r, { bytesDown: (r.s as number) * 100 - 14_900, energy: (r.s as number) - 149 });
  })), /a count fell \(received bytes 1 time, sound energy 1 time\)/],
  ["one phone without the second call", () => recordOf(changed(({ phones }) => drop(phones[1]!, (l) => l.c === 2))),
    /call 2 \(the one with Block\) is not in this phone's record/],
  ["the microphone on 10 s after the call", () => recordOf(changed(({ phones }) => dumpsIn(phones[0]!, 320_000, 345_000, { recording: "yes" }))),
    /microphone was ON in [1-9]\d* dumps 10 to 15 s after/],
  ["the app started anew", () => {
    const record = JSON.parse(recordOf(good(7)));
    record.phones[0].lines[40].line.n = 1;
    return JSON.stringify(record);
  }, /THE APP WAS STARTED ANEW/],
  ["a phone clock that was set", () => recordOf(good(7), { disturbed: "Phone 1's clock was changed" }), /DOES NOT COUNT: Phone 1.s clock was changed/],
];

describe("a bad call cannot look good", () => {
  for (const [name, make, fault] of CASES) {
    it(name, () => {
      const marked = shown(make()).split("\n").filter((line) => line.trimStart().startsWith("!!"));
      if (!fault) return assert.deepEqual(marked, []);
      assert.ok(marked.some((line) => fault.test(line)), marked.join("\n") || "no line marked");
    });
  }

  it("gives of a disturbed run no number and no hint but that it does not count", () => {
    assert.deepEqual(showRecord(recordOf(good(), { disturbed: "The computer's clock was changed" })),
      ["!! DOES NOT COUNT: The computer's clock was changed", "The program gives no hint: not known. Repeat the run."]);
    // A mark that is not understood is no reason to judge the run.
    assert.throws(() => showRecord(JSON.stringify({ ...JSON.parse(recordOf(good())), disturbed: true })));
  });

  it("shows small energies as they are, and a limit just missed as missed", () => {
    const made = (name: string) => shown(CASES.find(([of]) => of === name)![1]());
    assert.match(row(made("a good run with small energies"), 1, "last readings"), /sound energy rose, 0\.\d+ to 0\.\d+/);
    assert.match(made("40 ms short of 298 s"), /call 1 ended 5\.040 s \(at most 5 s: NOT KEPT, close to the limit\) after the End tap/);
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
