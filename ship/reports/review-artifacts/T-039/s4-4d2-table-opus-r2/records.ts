/**
 * Records of my own, made with the program's own test world. The table is printed; the hint goes to a file of its own.
 * Run from projects/yaarian: node --import tsx ../../data/s4-4d2-table-opus-r2/records.ts [letter ...]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { newTrack, recordText, takeDump, takeServerRead, type Server } from "../../projects/yaarian/scripts/phone-record.js";
import { showRecord } from "../../projects/yaarian/scripts/phone-show.js";
import { CLOCK, drop, dumpsIn, find, good, readings, type Line, type World } from "../../projects/yaarian/scripts/phone-world.js";

const out = join(dirname(fileURLToPath(import.meta.url)), "out");
mkdirSync(out, { recursive: true });

interface Over { firstClock?: number; serverCalls?: 1 | 2 }
function recordOf(world: World, { firstClock = 0, serverCalls = 2 }: Over = {}): string {
  const tracks = world.phones.map((phone, i) => {
    const track = newTrack({ index: (i + 1) as 1 | 2, serial: "SERIAL", androidVersion: "14", apiLevel: "34", abi: "arm64-v8a" });
    track.uid = 10_234;
    for (let at = CLOCK + firstClock; at <= CLOCK + 480_000; at += 10_000) track.samples.push({ at, phone: at, offset: { from: -5, to: 5 } });
    for (const [n, line] of [...phone.lines].sort((a, b) => a.t - b.t).entries()) {
      track.lines.push({ stamp: CLOCK + line.t, arrived: CLOCK + line.t + 60, line: { v: 1, n: n + 1, ...line, ...(line.k === "phase" ? { why: line.why ?? null } : {}) } as never });
    }
    for (const { from, to, audio } of phone.dumps) takeDump(track, { from, to }, audio);
    track.readers.push({ from: CLOCK, to: CLOCK + 450_000, lines: phone.lines.length, end: "ended by us" });
    return track;
  });
  const server: Server = { reason: "not read yet", lastRead: null, changes: [] };
  const call = (at: number, state = "ended") => ({ state, created_at: new Date(CLOCK + at), accepted_at: new Date(CLOCK + at + 1_000) });
  const read = (t: number, rows: object[], blocks: number) => takeServerRead(server, { from: CLOCK + t, to: CLOCK + t + 10 }, rows as never, blocks);
  read(5_000, [], 0);
  read(12_000, [call(9_000, "accepted")], 0);
  read(317_000, [call(9_000)], 0);
  if (serverCalls === 2) read(402_000, [call(9_000), call(399_000, "accepted")], 0);
  const last = serverCalls === 2 ? [call(9_000), call(399_000)] : [call(9_000)];
  read(432_000, last, 1);
  read(446_000, last, 1);
  return recordText({ startWall: CLOCK, start: CLOCK, commit: "abc1234", proof: "b", tracks, server, now: CLOCK + 480_000, nowWall: CLOCK + 480_000 }, "ended by hand");
}

const world = (seed: number, change: (w: World["phones"]) => void) => {
  const made = good(seed);
  change(made.phones);
  return made;
};
const phase = (t: number, p: string, c: number, why: string | null = null): Line => ({ t, k: "phase", p, c, why });

const cases: Record<string, () => string> = {
  "A-good": () => recordOf(good(11)),
  "B-good-closed-room-says-lost": () => recordOf(world(12, ([, two]) => { find(two!, "ended").why = "lost"; })),
  "C-no-hear-tap-on-phone-2": () => recordOf(world(13, ([, two]) => drop(two!, (l) => l.b === "hear"))),
  // The person taps "I hear" at once, but the sound energy of phone 1 is nothing until second 200.
  "D-hear-tap-without-sound": () => recordOf(world(14, ([one]) => {
    for (const r of readings(one!)) r.energy = Math.max(0, (r.s as number) - 200);
  })),
  // Two readings with the same received bytes as the one before: standing for 10 to 20 s.
  "E-bytes-stand-over-three-readings": () => recordOf(world(15, ([, two]) => {
    for (const r of readings(two!)) if (r.s === 155 || r.s === 160) r.bytesDown = 15_000;
  })),
  // Phone 2 loses its connection 14 s before End: the app writes no reading while it is not connected, then "lost".
  "F-dead-14s-then-lost": () => recordOf(world(16, ([, two]) => {
    drop(two!, (l) => l.k === "reading" && l.c === 1 && l.t > 302_000);
    find(two!, "ended").why = "lost";
  })),
  // The server ended the second call by itself; Block was tapped 2 s later on a phone that had not heard of it.
  "G-call-2-ended-before-the-block-tap": () => recordOf(world(17, ([, two]) => { find(two!, "ended", 2).t = 428_000; })),
  "H-three-calls-the-middle-one-lost": () => recordOf(world(18, (phones) => {
    for (const p of phones) {
      for (const l of p.lines) if (l.c === 2) l.c = 3;
      p.lines.push(phase(350_000, "connected", 2), phase(362_000, "ended", 2, "lost"));
      p.calls.block = 3;
    }
  })),
  // The energy is not known from second 205 on, but for the last reading, a little above the last known one.
  "I-energy-not-known-for-90s": () => recordOf(world(19, ([one]) => {
    for (const r of readings(one!)) if ((r.s as number) > 200) r.energy = (r.s as number) >= 300 ? 201 : null;
  })),
  "J-server-never-had-call-2": () => recordOf(good(20), { serverCalls: 1 }),
  "K-other-sound-mode-after-End": () => recordOf(world(21, ([one]) => dumpsIn(one!, 319_000, 324_900, { recording: "no", mode: "other" }))),
  "L-connected-a-second-time": () => recordOf(world(22, ([one]) => {
    one!.lines.push(phase(150_100, "connecting", 1), phase(152_000, "connected", 1));
  })),
  "M-speaker-on-near-the-end": () => recordOf(world(23, ([, two]) => dumpsIn(two!, 311_000, 313_000, { speakerOff: "no" }))),
  "N-good-one-person-silent-20s": () => recordOf(world(24, ([one]) => {
    for (const r of readings(one!)) if (r.t > 293_000) r.energy = 280;
  })),
  // Start was tapped on phone 1 while the program still prepared phone 2: before the first look at its clock.
  "O-good-Start-tapped-early": () => recordOf(world(25, ([one]) => {
    one!.lines.push({ t: 500, k: "tap", b: "start", c: null as never }, phase(600, "start", null as never), phase(1_500, "registered", null as never));
  }), { firstClock: 3_000 }),
  "P-microphone-on-again-after-Block": () => recordOf(world(26, ([, two]) => dumpsIn(two!, 436_000, 437_500, { recording: "yes", mode: "communication" }))),
  "Q-both-tap-End": () => recordOf(world(27, ([, two]) => { two!.lines.push({ t: 315_400, k: "tap", b: "end", c: 1 }); })),
  "R-second-call-carried-nothing": () => recordOf(world(28, ([, two]) => {
    for (const r of readings(two!, 2)) Object.assign(r, { bytesUp: 900, bytesDown: 900, energy: 0 });
  })),
  "S-last-hear-tap-too-early": () => recordOf(world(29, ([one]) => { one!.lines.filter((l) => l.b === "hear").at(-1)!.t = 240_000; })),
  "T-one-udp-reading-near-the-end": () => recordOf(world(30, ([, two]) => { readings(two!).at(-1)!.down = { proto: "udp", port: 50_001 }; })),
  // As G, in the long call: phone 2's call was over 1.9 s before anybody tapped End.
  "V-call-1-ended-before-the-End-tap": () => recordOf(world(32, ([, two]) => { find(two!, "ended").t = 313_000; })),
  // Phone 2 taps End first, phone 1 a moment later.
  "W-phone-2-tapped-End-first": () => recordOf(world(33, ([one, two]) => {
    two!.lines.push({ t: 314_300, k: "tap", b: "end", c: 1 });
    find(two!, "ended").why = "local";
    find(one!, "ended").why = "remote";
  })),
  // As F, but only 9 s without the connection.
  "X-dead-9s-then-lost": () => recordOf(world(16, ([, two]) => {
    drop(two!, (l) => l.k === "reading" && l.c === 1 && l.t > 307_000);
    find(two!, "ended").why = "lost";
  })),
  "U-screen-stopped-in-call":() => recordOf(world(31, ([one]) => { one!.lines.push(phase(200_100, "stopped", 1, "timeout")); })),
};

const only = process.argv.slice(2);
for (const [name, make] of Object.entries(cases)) {
  if (only.length > 0 && !only.some((letter) => name.startsWith(`${letter}-`))) continue;
  const text = make();
  writeFileSync(join(out, `${name}.json`), text);
  const lines = showRecord(text);
  const cut = lines.indexOf("");
  writeFileSync(join(out, `${name}.hint.txt`), `${lines.slice(cut + 1).join("\n")}\n`);
  console.log(`##### ${name}\n${lines.slice(0, cut).join("\n")}\n`);
}
