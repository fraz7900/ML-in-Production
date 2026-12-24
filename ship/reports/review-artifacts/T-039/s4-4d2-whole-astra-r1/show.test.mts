import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

import { createDefaultDeps, parseCliArgs, runPhoneCallTest } from "../../projects/yaarian/scripts/phone-call-test.ts";
import { newTrack, recordText, takeDump, takeServerRead, type Server } from "../../projects/yaarian/scripts/phone-record.ts";
import { evidenceOf, showRecord } from "./show.mts";
import { phoneVerdict } from "../../projects/yaarian/scripts/phone-verdict.ts";
import { CLOCK, OFF, ON, drop, dumpsIn, find, good, readings, type World } from "../../projects/yaarian/scripts/phone-world.ts";

/** The record file of a run of the hint's test world, as the recorder would have written it. */
/** What the server is asked at `at`, and what it then has: `created_at` and the state of each call. */
type Read = [at: number, calls: Array<[created: number, state: string]>];
function recordOf(world: World, over: { asked?: number | null; blocks?: number; api?: string; disturbed?: string; firstClock?: number; serverCalls?: 1; reads?: Read[] } = {}): string {
  const tracks = world.phones.map((phone, i) => {
    const apiLevel = over.api ?? "34";
    const track = newTrack({ index: (i + 1) as 1 | 2, serial: "SERIAL", androidVersion: apiLevel === "34" ? "14" : "11", apiLevel, abi: "arm64-v8a" });
    track.uid = 10_234;
    // Answers of one clock every 30 s, from before the first line to after the last.
    for (let at = over.firstClock ?? 0; at <= CLOCK * 2; at += 30_000)track.samples.push({ at, phone: at, offset: { from: 0, to: 0 } });
    for (const [n, line] of [...phone.lines].sort((a, b) => a.t - b.t).entries()) {
      const why = line.why ?? null;
      track.lines.push({ stamp: CLOCK + line.t, arrived: CLOCK + line.t, line: { v: 1, n: n + 1, ...line, ...(line.k === "phase" ? { why } : {}) } as never });
    }
    for (const { from, to, audio } of phone.dumps) takeDump(track, { from, to }, audio);
    track.readers.push({ from: CLOCK, to: CLOCK + 450_000, lines: phone.lines.length, end: "ended by us" });
    return track;
  });
  const server: Server = { reason: "the run's database could not be read", lastRead: null, changes: [] };
  const call = ([at, state]: [number, string]) => ({ state, created_at: new Date(CLOCK + at), accepted_at: new Date(CLOCK + at + 1_000) });
  const asked = over.asked === undefined ? 445_000 : over.asked;
  const usual: Read[] = asked === null ? [] : [[asked, [[9_000, "ended"], [399_000, "ended"]]]];
  for (const [at, calls] of over.reads ?? usual) {
    takeServerRead(server, { from: CLOCK + at, to: CLOCK + at + 10 }, calls.slice(0, over.serverCalls).map(call), over.blocks ?? 1);
  }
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
    assert.match(row(out, 1, "3 "), /largest gap between readings 5\.000 s \(at most 15\.5 s: kept\); bytes without growth at most 10\.000 s [^)]*\) up, 10\.000 s [^)]*\) down/);
    // Beside each "I hear" tap the energy of the first reading at or after it (F-T-039-1821).
    assert.match(row(out, 1, "energy"), /last rose between \d+\.\d and \d+\.\d s before the end.*"I hear" taps: \+10\.0 s \(energy then 10\), \+290\.0 s \(energy then 290\)/);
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
    assert.match(out, /^!! no rule is judged: the time of [1-9]\d* lines of a call/m);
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
    assert.match(row(out, 2, "3 "), /bytes without growth at most 1\d\.\d+ s [^)]*\) up, 40\.\d+ s \(at most 15\.5 s: NOT KEPT\) down/);
    assert.match(row(out, 2, "1 "), /"connected" to "ended", "lost"/);
  });

  it("says what was not seen, and gives the server no answer it did not give", () => {
    const early = shown(recordOf(good(), { reads: [[200_000, [[9_000, "accepted"]]]] }));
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
/** A healthy run's record, changed as no world can be. */
type Editable = { widestLine: number; portsLost: number[]; log: { readers: unknown[] }; lines: Array<{ line: { c: number; p?: string } }> };
const edited = (change: (record: { phones: Editable[] }) => void, world = good(7)) => {
  const record = JSON.parse(recordOf(world));
  change(record);
  return JSON.stringify(record);
};
/** Phone 2 loses its connection: no reading after `from`, and its call ends as "lost". */
const deadThenLost = (from: number) => changed(({ phones }) => {
  drop(phones[1]!, (l) => l.k === "reading" && l.c === 1 && l.t > from);
  find(phones[1]!, "ended").why = "lost";
}, 16);
/** A ring at `at` that nobody answers takes the number `c`; phone 2's microphone is on in `micOn`. */
const missedRing = (at: number, c: 1 | 2, micOn?: [number, number]) => changed(({ phones }) => {
  for (const [i, p] of phones.entries()) {
    for (const l of p.lines) if (l.c >= c) l.c += 1;
    p.lines.push({ t: at, k: "phase", p: i ? "ringing" : "calling", c, why: null }, { t: at + 2_000, k: "phase", p: "ended", c, why: "missed" });
    p.calls = c === 1 ? { main: 2, block: 3 } : { main: 1, block: 3 };
  }
  if (micOn) dumpsIn(phones[1]!, ...micOn, { recording: "yes" });
});
/** The call with Block lasts 8 s, so it has one reading. */
const shortBlock = () => changed(({ phones }) => {
  for (const p of phones) {
    drop(p, (l) => l.k === "reading" && l.c === 2 && l.t > 408_000);
    for (const l of p.lines) if (l.c === 2 && l.t >= 430_000) l.t -= 22_000;
    dumpsIn(p, 409_000, 450_000, OFF);
  }
});
/** The server accepted the long call this long before "connected", which is at 10 s without jitter. */
const acceptedBefore = (ms: number) => recordOf(good(), { reads: [[445_000, [[9_000 - ms, "ended"], [399_000, "ended"]]]] });
const CASES: Array<[string, () => string, RegExp | null]> = [
  // The fourth reader's records, a to o (F-T-039-1901 to 1906); a is "a good run", m the call lost before the long one.
  ["b: on after an unanswered first ring", () => recordOf(missedRing(2_000, 1, [4_500, 8_500])), /rule 7 .*phone 2: microphone on outside/],
  ["c: on after an unanswered ring between the calls", () => recordOf(missedRing(350_000, 2, [354_000, 390_000])), /rule 7 .*phone 2: microphone on outside/],
  ["d: on while the long call rings", () => recordOf(changed(({ phones }) => {
    find(phones[1]!, "ringing").t = 2_000;
    dumpsIn(phones[1]!, 2_500, 8_000, { recording: "yes" });
  })), /rule 7 .*phone 2: microphone on outside/],
  ["e: an unanswered ring between the calls, microphone off", () => recordOf(missedRing(350_000, 2)), null],
  ["f: the lines before \"connected\" lost", () => edited((r) => {
    r.phones[1]!.lines = r.phones[1]!.lines.filter(({ line }) => !(line.c === 1 && (line.p === "ringing" || line.p === "connecting")));
  }, good()), /rule 7 .*phone 2: it is not clear that the microphone was on only during the calls/],
  ["f: \"connecting\" and \"connected\" both lost", () => edited((r) => {
    r.phones[1]!.lines = r.phones[1]!.lines.filter(({ line }) => !(line.c === 1 && (line.p === "connecting" || line.p === "connected")));
  }, good()), /rule 7 .*phone 2: it is not clear that the microphone was on only during the calls/],
  ["g: Block after 8 s",() => recordOf(shortBlock()), null],
  ["h: the last reading before End without values", () => recordOf(changed(({ phones }) => {
    Object.assign(readings(phones[0]!).at(-1)!, { bytesUp: null, bytesDown: null, energy: null, up: null, down: null });
  })), null],
  ["i: dumps outside the calls not understood", () => recordOf(changed(({ phones }) => dumpsIn(phones[0]!, 332_000, 390_000, { recording: "unknown" }))), null],
  ["j: nobody looked outside the calls", () => recordOf(changed(({ phones }) => dumpsIn(phones[0]!, 332_000, 390_000, null))), null],
  ["k: accepted 31 s before \"connected\"", () => acceptedBefore(31_000), /the server does not know the long call/],
  ["k: accepted 29 s before \"connected\"", () => acceptedBefore(29_000), null],
  ["l: the server's clock 20 s ahead", () => recordOf(good(7), { reads: [[445_000, [[29_000, "ended"], [419_000, "ended"]]]] }), null],
  ["n: an unanswered ring 17 s after End, microphone off", () => recordOf(missedRing(333_000, 2)), null],
  ["o: on after an unanswered ring 17 s after End", () => recordOf(missedRing(333_000, 2, [336_000, 390_000])), /rule 7 .*phone 2: microphone on outside/],
  ["a good run", () => recordOf(good(7)), null],
  ["a good run with small energies", () => recordOf(changed(({ phones }) => {
    for (const p of phones) for (const c of [1, 2]) for (const r of readings(p, c)) r.energy = Number(((r.s as number) * 0.00264).toFixed(4));
  })), null],
  // Android 10 and 11 name no sound mode, so the hint cannot pass rules 4 to 6 there.
  ["a good run on Android 11", () => recordOf(changed(({ phones }) => {
    for (const p of phones) dumpsIn(p, 0, 450_000, { mode: "unknown", speakerOff: "unknown" });
  }), { api: "30" }), /rule 5 \(End\): phone 1: this Android does not name the sound mode/],
  // A gap just before a call's first line may hold lines of the call, as the hint also counts it.
  ["four lines lost just before the first call", () => {
    const record = JSON.parse(recordOf(good(7)));
    for (const entry of record.phones[0].lines) entry.line.n += 5;
    record.phones[0].lines.unshift({ at: { from: 1005, to: 1005 }, line: { v: 1, n: 1, t: 5_000, k: "phase", p: "start", c: null, why: null } });
    return JSON.stringify(record);
  }, /4 lines of call 1 were lost \(at most 3\)/],
  ["the sound stands for the last 40 s", () => recordOf(changed(({ phones }) => {
    for (const r of readings(phones[1]!)) if (r.t > 275_000) r.energy = 265;
  })), /sound energy last rose between (39|4\d)\.\d and /],
  ["a cable out for 20 s", () => recordOf(changed(({ phones }) => {
    for (const p of phones) for (const r of readings(p)) if (r.t > 150_000 && r.t < 172_000) Object.assign(r, { bytesUp: 14_000, bytesDown: 14_000 });
    dumpsIn(phones[0]!, 150_000, 170_000, null);
  })), /rule 3 \(sound\): phone 1: the sent bytes did not grow from second 1\d\d/],
  ["no reading in the last 55 s", () => recordOf(changed(({ phones }) => {
    drop(phones[1]!, (l) => l.k === "reading" && l.c === 1 && l.t > 265_000);
  })), /call 1, before the End tap: no reading for 5\d\.\d+ s/],
  ["the microphone on again within 5 s", () => recordOf(changed(({ phones }) => dumpsIn(phones[0]!, 317_400, 319_400, ON), "without jitter")),
    /rule 5 \(End\): phone 1: microphone or call mode on 2\.\d s after the End tap/],
  ["the microphone off in the call with Block", () => recordOf(changed(({ phones }) => {
    for (const r of readings(phones[0]!, 2)) r.mic = false;
  })), /rule 3 \(sound\): phone 1: the app said its microphone was off/],
  ["296.5 s to the End tap", () => recordOf(changed(({ phones }) => {
    for (const p of phones) {
      drop(p, (l) => l.k === "reading" && l.c === 1 && l.t > 306_500);
      for (const l of p.lines) if (l.c === 1 && l.b === "end") l.t = 306_500; else if (l.c === 1 && l.p === "ended") l.t = 310_500;
      dumpsIn(p, 310_400, 330_000, OFF);
    }
  }, "without jitter")), /rule 1 .* connected for 296 s of 300/],
  ["no dump for 20 s before Block", () => recordOf(changed(({ phones }) => dumpsIn(phones[0]!, 409_000, 430_000, null))),
    /call 2, before the Block tap: no dump for 2\d\.\d+ s/],
  ["the database last read before Block", () => recordOf(good(7), { asked: 405_000 }), /rule 6 \(Block\): the server was not heard/],
  ["40 ms short of 298 s", () => recordOf(endTapAt(307_960)), /rule 1 .* connected for 297 s of 300/],
  ["299 s on both phones: neither reached 300", () => recordOf(endTapAt(309_000)), /neither phone was surely connected for 300 s/],
  // As the server closes the room: within 5 s of the tap, with bytes that rose until then.
  ["a good run whose other phone says lost just after End", () => recordOf(changed(({ phones }) => {
    find(phones[1]!, "ended").why = "lost";
  })), null],
  ["lost just after End, the bytes long stopped", () => recordOf(changed(({ phones }) => {
    find(phones[1]!, "ended").why = "lost";
    for (const r of readings(phones[1]!)) if (r.t > 295_000) Object.assign(r, { bytesUp: 28_000, bytesDown: 28_000 });
  })), /call 1: the bytes did not rise .* End tap \(the call ended as "lost"\)/],
  ["counts that fell", () => recordOf(changed(({ phones }) => {
    for (const r of readings(phones[1]!)) if ((r.s as number) >= 150) Object.assign(r, { bytesDown: (r.s as number) * 100 - 14_900, energy: (r.s as number) - 149 });
  })), /rule 3 \(sound\): phone 2: the count of received bytes fell/],
  ["one phone without the second call", () => recordOf(changed(({ phones }) => drop(phones[1]!, (l) => l.c === 2))),
    /rule 0 \(record\): phone 2: there are not two calls/],
  ["the microphone on 10 s after the call", () => recordOf(changed(({ phones }) => dumpsIn(phones[0]!, 320_000, 345_000, { recording: "yes" }))),
    /rule 7 \(after\): phone 1: microphone on 10 s after call 1/],
  ["the app started anew", () => {
    const record = JSON.parse(recordOf(good(7)));
    record.phones[0].lines[40].line.n = 1;
    return JSON.stringify(record);
  }, /rule 0 \(record\): phone 1: the app was started anew/],
  ["a phone clock that was set", () => recordOf(good(7), { disturbed: "Phone 1's clock was changed" }), /DOES NOT COUNT: Phone 1.s clock was changed/],
  // What the table marks of its own, one record each (F-T-039-1674).
  ["the received bytes of the call with Block fell", () => recordOf(changed(({ phones }) => {
    readings(phones[1]!, 2).at(-1)!.bytesDown = 100;
  })), /call 2: a count fell/],
  ["nobody looked for 5 s just after End", () => recordOf(changed(({ phones }) => dumpsIn(phones[0]!, 318_000, 323_000, null))),
    /call 1: nobody looked for \d\.\d+ s .* in the 10 s after the End tap/],
  ["lines placed only to 2 s", () => edited((r) => { r.phones[0]!.widestLine = 2; }), /lines are placed only to 2 s/],
  ["a log that was never read", () => edited((r) => { r.phones[0]!.log.readers = []; }), /the log was not read at any time/],
  ["port mappings that were lost", () => edited((r) => { r.phones[0]!.portsLost = [200]; }), /port mappings were lost/],
  // The third reader's points (F-T-039-1881 to 1886).
  ["the microphone on by itself, 18 s after End", () => recordOf(changed(({ phones }) => dumpsIn(phones[1]!, 333_000, 390_000, { recording: "yes" }))),
    /rule 7 \(after\): phone 2: microphone on outside the calls/],
  ["the microphone on before the first call", () => recordOf(changed(({ phones }) => dumpsIn(phones[0]!, 0, 8_000, { recording: "yes" }))),
    /rule 7 \(after\): phone 1: microphone on outside the calls/],
  ["the microphone on long after Block", () => recordOf(changed(({ phones }) => dumpsIn(phones[0]!, 447_000, 450_000, { recording: "yes" }))),
    /rule 7 \(after\): phone 1: microphone on outside the calls/],
  ["the server had ended the long call before End", () => recordOf(good(7), { reads: [[200_000, [[9_000, "ended"]]], [445_000, [[9_000, "ended"], [399_000, "ended"]]]] }),
    /rule 5 \(End\): the server had ended the call before the tap/],
  ["the server had ended the second call before Block", () => recordOf(good(7), { reads: [[410_000, [[9_000, "ended"], [399_000, "ended"]]], [445_000, [[9_000, "ended"], [399_000, "ended"]]]] }),
    /rule 6 \(Block\): the server had ended the call before the tap/],
  ["the bytes stopped 14 s before End, then local and remote", () => recordOf(changed(({ phones }) => {
    for (const p of phones) for (const r of readings(p)) if (r.t > 301_000) Object.assign(r, { bytesUp: 29_000, bytesDown: 29_000 });
  }, "without jitter")), /call 1: the bytes did not rise .* End tap \(the call ended as "local"\)/],
  ["a call accepted and lost before the long one, which the server never ended", () => recordOf(changed(({ phones }) => {
    for (const p of phones) {
      for (const l of p.lines) l.c = l.c === 2 ? 3 : 2;
      p.lines.push({ t: 4_000, k: "phase", p: "connecting", c: 1, why: null }, { t: 6_000, k: "phase", p: "ended", c: 1, why: "lost" });
      p.calls = { main: 2, block: 3 };
    }
  }), { reads: [[445_000, [[-20_000, "ended"], [9_000, "accepted"], [399_000, "ended"]]]] }), /rule 5 \(End\): the server still had the call after End/],
  ["a lost call between the two that never connected", () => recordOf(changed(({ phones }) => {
    for (const p of phones) {
      for (const l of p.lines) if (l.c === 2) l.c = 3;
      p.lines.push({ t: 350_000, k: "phase", p: "connecting", c: 2, why: null }, { t: 352_000, k: "phase", p: "ended", c: 2, why: "lost" });
      p.calls.block = 3;
    }
  })), /rule 0 .*a call between the two was lost/],
  ["Android 11, and the next call too early", () => recordOf(changed(({ phones }) => {
    phones[0]!.lines.push({ t: 322_000, k: "phase", p: "calling", c: 2, why: null });
    for (const p of phones) dumpsIn(p, 0, 450_000, { mode: "unknown", speakerOff: "unknown" });
  }), { api: "30" }), /rule 5 .*phone 1: the next call began before 10 s were over/],
  ["an end that may lie on either side of the tap", () => recordOf(changed(({ phones }) => { find(phones[1]!, "ended").t = 315_020; }, "without jitter")),
    /rule 5 .*it is not clear that call 1 ended after the End tap/],
  ["lost with a last reading 8.5 s old", () => recordOf(changed(({ phones }) => {
    drop(phones[1]!, (l) => l.k === "reading" && l.c === 1 && l.t > 306_500);
    readings(phones[1]!).at(-1)!.t = 306_500;
    find(phones[1]!, "ended").why = "lost";
  }, "without jitter")), /the last reading was 8\.\d s before it/],
  // The second reader's records (F-T-039-1821 to 1829), by their letters.
  ["C: no I hear tap on phone 2", () => recordOf(changed(({ phones }) => drop(phones[1]!, (l) => l.b === "hear"), 13)), /rule 3 .*hear/],
  ["D: a tap without sound", () => recordOf(changed(({ phones }) => {
    for (const r of readings(phones[0]!)) r.energy = Math.max(0, (r.s as number) - 200);
  }, 14)), /rule 3 /],
  ["E: bytes that stand over three readings", () => recordOf(changed(({ phones }) => {
    for (const r of readings(phones[1]!)) if (r.s === 155 || r.s === 160) r.bytesDown = 15_000;
  }, 15)), /rule 3 .*phone 2: the received bytes are not known for every 15 s/],
  ["F: dead 14 s before End, then lost", () => recordOf(deadThenLost(302_000)), /"lost" after the tap, and the last reading was 1\d\.\d s before it/],
  ["G: call 2 over before the Block tap", () => recordOf(changed(({ phones }) => { find(phones[1]!, "ended", 2).t = 428_000; }, 17)),
    /rule 6 .*call 2 had ended \d\.\d s BEFORE the Block tap/],
  ["H: three calls, the middle one lost", () => recordOf(changed(({ phones }) => {
    for (const p of phones) {
      for (const l of p.lines) if (l.c === 2) l.c = 3;
      p.lines.push({ t: 350_000, k: "phase", p: "connected", c: 2, why: null }, { t: 362_000, k: "phase", p: "ended", c: 2, why: "lost" });
      p.calls.block = 3;
    }
  }, 18)), /rule 0 .*not two/],
  ["I: energy not known for 90 s", () => recordOf(changed(({ phones }) => {
    for (const r of readings(phones[0]!)) if ((r.s as number) > 200) r.energy = (r.s as number) >= 300 ? 201 : null;
  }, 19)), /sound energy last rose between/],
  ["J: the server never had call 2", () => recordOf(good(20), { serverCalls: 1 }), /the server does not know the call with Block/],
  ["K: another sound mode after End", () => recordOf(changed(({ phones }) => dumpsIn(phones[0]!, 319_000, 324_900, { recording: "no", mode: "other" }), 21)),
    /another sound mode was seen after the End tap/],
  ["L: connected a second time", () => recordOf(changed(({ phones }) => {
    phones[0]!.lines.push({ t: 150_100, k: "phase", p: "connecting", c: 1, why: null }, { t: 152_000, k: "phase", p: "connected", c: 1, why: null });
  }, 22)), /rule 1 /],
  // Lines before the first look at the phone's clock belong to no call: nothing to mark.
  ["O: good, with Start tapped early", () => recordOf(changed(({ phones }) => {
    phones[0]!.lines.push({ t: 500, k: "tap", b: "start", c: null as never }, { t: 600, k: "phase", p: "start", c: null as never, why: null });
  }, 25), { firstClock: CLOCK + 3_000 }), null],
  ["Q: End tapped on both phones", () => recordOf(changed(({ phones }) => { phones[1]!.lines.push({ t: 315_400, k: "tap", b: "end", c: 1 }); }, 27)), /rule 5 .*2 phones tapped/],
  ["S: the last I hear tap too early", () => recordOf(changed(({ phones }) => {
    phones[0]!.lines.filter((l) => l.b === "hear").at(-1)!.t = 240_000;
  }, 29)), /rule 3 /],
  ["U: the screen stopped in the call", () => recordOf(changed(({ phones }) => {
    phones[0]!.lines.push({ t: 200_100, k: "phase", p: "stopped", c: 1, why: "timeout" });
  }, 31)), /rule \d .*stopped/],
  ["V: call 1 over before the End tap", () => recordOf(changed(({ phones }) => { find(phones[1]!, "ended").t = 313_000; }, 32)),
    /rule 5 .*call 1 had ended \d\.\d s BEFORE the End tap/],
  ["W: phone 2 tapped End first", () => recordOf(changed(({ phones }) => {
    phones[1]!.lines.push({ t: 314_300, k: "tap", b: "end", c: 1 });
    find(phones[1]!, "ended").why = "local";
    find(phones[0]!, "ended").why = "remote";
  }, 33)), /rule 5 .*2 phones tapped/],
  ["X: dead 9 s before End, then lost", () => recordOf(deadThenLost(307_000)), /"lost" after the tap, and the last reading was \d\.\d s before it/],
];

describe("a bad call cannot look good", () => {
  for (const [name, make, fault] of CASES) {
    it(name, () => {
      const out = shown(make());
      const marked = out.split("\n").filter((line) => line.trimStart().startsWith("!!"));
      // Every reason the hint has against a rule is a marked line, and no other line names a rule (F-T-039-1885).
      const reasons = hint(out, 0) === undefined ? [] : phoneVerdict(evidenceOf(JSON.parse(make())))
        .rules.flatMap(({ rule, open }) => open.map((says) => `${rule}: ${says.split("; next time ")[0]}`));
      assert.deepEqual(marked.flatMap((line) => {
        const [, rule, says] = /^!! rule (\d) \([^)]*\): (.*)$/.exec(line) ?? [];
        return rule ? [`${rule}: ${says}`] : [];
      }), reasons);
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
    assert.match(made("40 ms short of 298 s"), /this phone ended 5\.040 s \(at most 5 s: NOT KEPT, close to the limit\) after it/);
  });

  it("says in the rows how old the last looks were, how the lost call ended and where the microphone was on", () => {
    const made = (name: string) => shown(CASES.find(([of]) => of === name)![1]());
    assert.match(row(made("no reading in the last 55 s"), 2, "looked until"), /last reading 5\d\.\d s before it/);
    assert.match(row(made("no dump for 20 s before Block"), 1, "looked until  call 2"), /last dump 2\d\.\d s before it/);
    const lost = made("a call accepted and lost before the long one, which the server never ended");
    assert.match(row(lost, 1, "1 "), /call 1: never "connected", "ended" as "lost"/);
    assert.match(row(made("the microphone on by itself, 18 s after End"), 2, "outside calls"), /\d+ looks, microphone on in [1-9]/);
    // What was not understood, and how long nobody looked (F-T-039-1905).
    assert.match(row(made("i: dumps outside the calls not understood"), 1, "outside calls"), /not understood [1-9]\d*, longest without a look \d\.\d s/);
    assert.match(row(made("j: nobody looked outside the calls"), 1, "outside calls"), /not understood 0, longest without a look 5\d\.\d s/);
    for (const name of ["g: Block after 8 s", "h: the last reading before End without values"]) assert.doesNotMatch(made(name), /!! .*did not rise/);
  });

  it("writes an end before the tap as before it, and names the phone that tapped first", () => {
    const made = (letter: string) => shown(CASES.find(([of]) => of.startsWith(`${letter}: `))![1]());
    assert.match(row(made("G"), 2, "6 "), /this phone ended \d\.\d s BEFORE it;/);
    assert.match(row(made("V"), 2, "5 "), /this phone ended \d\.\d s BEFORE it;/);
    assert.match(row(made("W"), 1, "5 "), /End tapped at 1314\.3 on phone 2;/);
    // A time without growth, measured as the hint measures it (F-T-039-1822).
    assert.match(row(made("E"), 2, "3 "), /19\.\d+ s \(at most 15\.5 s: NOT KEPT\) down/);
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
