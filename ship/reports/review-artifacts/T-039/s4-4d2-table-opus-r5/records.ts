/**
 * Round 3: records of my own, with the lines in the order in which the real app writes them (harnessReport.ts,
 * 440211b2): End on phone 1, Block on phone 2. The table is printed; the hint goes to a file of its own.
 * Run from projects/yaarian: node --import tsx ../../data/s4-4d2-table-opus-r3/records.ts [letter ...]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { newTrack, recordText, takeDump, takeServerRead, type Server } from "../../projects/yaarian/scripts/phone-record.js";
import { showRecord } from "../../projects/yaarian/scripts/phone-show.js";
import { CLOCK, OFF, ON, drop, dumpsIn, find, random, readings, type Line, type Phone } from "../../projects/yaarian/scripts/phone-world.js";

const TCP = { proto: "tcp", port: 17_881 };
type Row = { state: string; created: number; accepted: number | null };
export interface Run {
  phones: [Phone, Phone];
  /** What the server said, each from its moment on. */
  server: Array<{ t: number; rows: Row[]; blocks: number }>;
  api: [string, string];
  end: string;
  /** No answers of this phone's clock in this stretch. */
  noClock?: { phone: number; from: number; to: number };
}

const line = (t: number, rest: Omit<Line, "t">): Line => ({ t, ...rest }) as Line;
export const phase = (t: number, p: string, c: number | null, why: string | null = null) => line(t, { k: "phase", p, c: c as number, why });
export const tap = (t: number, b: string, c: number | null) => line(t, { k: "tap", b, c: c as number });

/** Times of a run, in ms from its start. */
const T = { connected: 40_000, end: 345_000, again: 372_000, connected2: 380_000, block: 412_000, last: 445_000 };

function onePhone(index: 0 | 1, next: () => number, dumpMs: [number, number]): Phone {
  const j = (ms: number) => Math.round(next() * ms);
  const first = index === 0;
  const up = T.connected + (first ? 0 : 200 + j(900));
  const up2 = T.connected2 + (first ? 0 : 200 + j(900));
  const reading = (c: number, start: number, s: number, energyFrom = 0): Line => line(start + s * 1000 + j(120), {
    k: "reading", c, s, up: TCP, down: TCP, bytesUp: 4_000 + s * 4_100, bytesDown: 4_000 + s * 4_050, energy: Number((energyFrom + s * 0.0031).toFixed(5)), mic: true,
  });
  const ended = T.end + (first ? 40 : 250 + j(700));
  const ended2 = T.block + (first ? 250 + j(700) : 40);
  const lines: Line[] = [
    tap(8_000, "start", null), phase(8_002, "start", null), phase(8_900, "registered", null), phase(9_200, "profile", null), phase(10_000, "found", null),
    phase(10_900, "friends", null), phase(11_500, "warm", null), phase(12_200, "consent", null), phase(14_000, "microphone", null), phase(14_010, "ready", null),
    ...(first ? [tap(30_000, "call", null), phase(30_010, "calling", 1)] : [phase(30_600, "ringing", 1), tap(35_000, "accept", 1)]),
    phase(35_600, "connecting", 1), phase(up, "connected", 1),
    ...Array.from({ length: 60 }, (_, i) => reading(1, up, (i + 1) * 5)).filter((r) => r.t < T.end - 20),
    tap(T.connected + 15_000 + j(9_000), "hear", 1), tap(T.end - 25_000 + j(9_000), "hear", 1),
    ...(first ? [tap(T.end, "end", 1)] : []), phase(ended, "ended", 1, first ? "local" : "remote"),
    line(ended + 15, { ...reading(1, up, 305), t: undefined as never }),
    ...(first ? [tap(T.again, "call", 1), phase(T.again + 10, "calling", 2)] : [phase(T.again + 600, "ringing", 2), tap(T.again + 3_500, "accept", 2)]),
    phase(T.again + 4_200, "connecting", 2), phase(up2, "connected", 2),
    ...[5, 10, 15, 20, 25, 30].map((s) => reading(2, up2, s)).filter((r) => r.t < T.block - 20),
    ...(first ? [] : [tap(T.block, "block", 2)]), phase(ended2, "ended", 2, first ? "remote" : "local"),
    line(ended2 + 15, { ...reading(2, up2, 32), t: undefined as never }),
    ...(first ? [] : [phase(ended2 + 400, "blocked", 2)]),
  ].map((l) => ({ ...l, t: l.t ?? 0 }));
  // The reading at the end: right after "ended".
  for (const [i, l] of lines.entries()) if (l.k === "reading" && l.t === 0) l.t = lines[i - 1]!.t + 15;
  const dumps: Phone["dumps"] = [];
  const talk = [[T.connected - 2_500, ended + 500], [T.connected2 - 2_500, ended2 + 500]];
  for (let t = 300; t < T.last; t = dumps.at(-1)!.to - CLOCK + 200) {
    const to = t + dumpMs[0] + j(dumpMs[1] - dumpMs[0]);
    dumps.push({ from: CLOCK + t, to: CLOCK + to, audio: talk.some(([a, b]) => t >= a! && t < b!) ? ON : OFF });
  }
  return { lines: lines.sort((a, b) => a.t - b.t), dumps, calls: { main: 1, block: 2 } };
}

const row = (created: number, state = "ended", accepted: number | null = created + 5_000): Row => ({ state, created, accepted });
export function run(seed: number, change: (r: Run) => void = () => {}, dumpMs: [number, number] = [250, 700]): Run {
  const next = random(seed * 7919 + 1);
  const made: Run = {
    phones: [onePhone(0, next, dumpMs), onePhone(1, next, dumpMs)],
    server: [
      { t: 0, rows: [], blocks: 0 }, { t: 30_500, rows: [row(30_300, "ringing", null)], blocks: 0 }, { t: 35_500, rows: [row(30_300, "accepted")], blocks: 0 },
      { t: 345_300, rows: [row(30_300)], blocks: 0 }, { t: 372_500, rows: [row(30_300), row(372_300, "ringing", null)], blocks: 0 },
      { t: 375_800, rows: [row(30_300), row(372_300, "accepted")], blocks: 0 }, { t: 412_300, rows: [row(30_300), row(372_300)], blocks: 1 },
    ],
    api: ["34", "34"], end: "ended by hand",
  };
  change(made);
  return made;
}

export function recordOf({ phones, server: facts, api, end, noClock }: Run, edit: (record: any) => void = () => {}): string {
  const tracks = phones.map((phone, i) => {
    const track = newTrack({ index: (i + 1) as 1 | 2, serial: "SERIAL", androidVersion: api[i] === "34" ? "14" : "11", apiLevel: api[i]!, abi: "arm64-v8a" });
    track.uid = 10_234;
    for (let t = 200; t <= T.last + 500; t += 10_000) {
      if (noClock && noClock.phone === i && t > noClock.from && t < noClock.to) continue;
      track.samples.push({ at: CLOCK + t, phone: CLOCK + t, offset: { from: -25, to: 25 } });
    }
    track.samples.push({ at: CLOCK + T.last + 600, phone: CLOCK + T.last + 600, offset: { from: -25, to: 25 } });
    for (const [n, l] of [...phone.lines].sort((a, b) => a.t - b.t).entries()) {
      track.lines.push({ stamp: CLOCK + l.t + 3, arrived: CLOCK + l.t + 80, line: { v: 1, n: n + 1, ...l, ...(l.k === "phase" ? { why: l.why ?? null } : {}) } as never });
    }
    for (const { from, to, audio } of phone.dumps) takeDump(track, { from, to }, audio);
    track.readers.push({ from: CLOCK + 900, to: CLOCK + T.last, lines: phone.lines.length, end: "ended by us" });
    return track;
  });
  const server: Server = { reason: "not read yet", lastRead: null, changes: [] };
  for (let t = 400; t < T.last; t += 2_000) {
    const now = facts.filter((f) => f.t <= t).at(-1)!;
    takeServerRead(server, { from: CLOCK + t, to: CLOCK + t + 12 },
      now.rows.map((r) => ({ state: r.state, created_at: new Date(CLOCK + r.created), accepted_at: r.accepted === null ? null : new Date(CLOCK + r.accepted) })), now.blocks);
  }
  const text = recordText({ startWall: CLOCK, start: CLOCK, commit: "abc1234", proof: "b", tracks, server, now: CLOCK + T.last + 700, nowWall: CLOCK + T.last + 700 }, end);
  const record = JSON.parse(text);
  edit(record);
  return JSON.stringify(record);
}

/** The run with a call before the long one: every number of a later call goes up by one. */
const callBefore = (r: Run, before: (i: number) => Line[]) => {
  for (const [i, p] of r.phones.entries()) {
    p.lines = p.lines.map((l) => (typeof l.c === "number" ? { ...l, c: l.c + 1 } : l));
    p.lines.push(...before(i));
    p.calls = { main: 2, block: 3 };
  }
};

export const cases: Record<string, () => string> = {
  "A-good": () => recordOf(run(1)),
  "B-good-first-ring-not-answered": () => recordOf(run(2, (r) => {
    callBefore(r, (i) => [phase(20_000, i ? "ringing" : "calling", 1), phase(28_000, "ended", 1, "missed")]);
    r.server = r.server.map((f) => ({ ...f, rows: f.t < 20_000 ? [] : [row(20_000, "expired", null), ...f.rows] }));
  })),
  "C-good-other-person-silent-last-12s": () => recordOf(run(3, ({ phones: [one] }) => {
    const held = readings(one).filter((l) => l.t <= T.end - 12_000).at(-1)!.energy;
    for (const l of readings(one)) if (l.t > T.end - 12_000) l.energy = held;
  })),
  "D-good-other-says-lost-after-End": () => recordOf(run(4, ({ phones: [, two] }) => { find(two, "ended").why = "lost"; })),
  // The microphone starts again 18 s after End, with nobody touching the phone, and runs until the second call.
  "E-microphone-by-itself-18s-after-End": () => recordOf(run(5, ({ phones: [, two] }) => dumpsIn(two, T.end + 18_000, T.again, { recording: "yes" }))),
  "F-one-way-silence-for-3-minutes": () => recordOf(run(6, ({ phones: [one] }) => {
    for (const l of readings(one)) if ((l.s as number) >= 60 && (l.s as number) <= 240) l.energy = 0.186;
  })),
  // Phone 2 has lost its audio connection; the word that the call is over still comes over the other connection.
  "G-audio-dead-14s-before-End-then-remote": () => recordOf(run(7, ({ phones: [, two] }) => drop(two, (l) => l.k === "reading" && l.c === 1 && l.t > T.end - 14_000 && l.t < T.end))),
  "H-server-learns-of-End-and-Block-late": () => recordOf(run(8, (r) => {
    r.server = [
      { t: 0, rows: [], blocks: 0 }, { t: 35_500, rows: [row(30_300, "accepted")], blocks: 0 }, { t: 370_000, rows: [row(30_300)], blocks: 0 },
      { t: 375_800, rows: [row(30_300), row(372_300, "accepted")], blocks: 0 }, { t: 440_000, rows: [row(30_300), row(372_300)], blocks: 1 },
    ];
  })),
  "I-accepted-call-lost-before-the-long-one": () => recordOf(run(9, (r) => {
    callBefore(r, (i) => [phase(18_000, i ? "ringing" : "calling", 1), phase(21_000, "connecting", 1), phase(27_000, "ended", 1, "lost")]);
    r.server = r.server.map((f) => ({ ...f, rows: f.t < 20_000 ? [] : [row(18_000), ...f.rows] }));
  })),
  "J-last-hear-tap-early-and-energy-stands-115s": () => recordOf(run(10, ({ phones: [one] }) => {
    one.lines.filter((l) => l.b === "hear").at(-1)!.t = T.end - 59_000;
    for (const l of readings(one)) if (l.t > T.end - 115_000) l.energy = 0.62;
  })),
  "K-call-with-Block-over-udp-and-speaker": () => recordOf(run(11, ({ phones: [one] }) => {
    for (const l of readings(one, 2)) Object.assign(l, { up: { proto: "udp", port: 50_001 }, down: { proto: "udp", port: 50_001 } });
    dumpsIn(one, T.connected2, T.block, { speakerOff: "no" });
  })),
  "L-microphone-on-before-the-first-call": () => recordOf(run(12, ({ phones: [one] }) => dumpsIn(one, 0, 30_000, { recording: "yes" }))),
  // The clock of phone 1 gave no answer for 70 s: its lines there have no time. And the app says "microphone off" for 40 s.
  "M-no-clock-for-70s-and-microphone-off": () => recordOf(run(13, (r) => {
    r.noClock = { phone: 0, from: 150_000, to: 219_000 };
    for (const l of readings(r.phones[0])) if (l.t > 250_000 && l.t < 290_000) l.mic = false;
    dumpsIn(r.phones[0], 250_000, 290_000, { recording: "no" });
  })),
  "N-android-11-next-call-7s-after-End": () => recordOf(run(14, (r) => {
    r.api = ["30", "30"];
    for (const p of r.phones) {
      for (const d of p.dumps) d.audio = { ...d.audio, mode: "unknown", speakerOff: "unknown" };
      for (const l of p.lines) if (l.t >= T.again && l.t < T.connected2) l.t -= 20_000;
    }
  })),
  "O-good-android-11": () => recordOf(run(15, (r) => {
    r.api = ["30", "30"];
    for (const p of r.phones) for (const d of p.dumps) d.audio = { ...d.audio, mode: "unknown", speakerOff: "unknown" };
  })),
  // Between the two calls a third one, of which both phones' lines are lost.
  "P-third-call-in-the-lost-lines": () => recordOf(run(16, (r) => {
    for (const p of r.phones) {
      p.lines = p.lines.map((l) => (l.c === 2 ? { ...l, c: 3 } : l));
      p.lines.push(phase(353_000, "calling", 2), phase(371_000, "ended", 2, "remote"));
      p.calls.block = 3;
    }
    const rows = [row(30_300), row(352_900)];
    r.server = r.server.map((f) => (f.t < 372_000 ? f : { ...f, rows: [...rows, ...f.rows.slice(1)] }));
    r.server.push({ t: 353_000, rows, blocks: 0 });
    r.server.sort((a, b) => a.t - b.t);
  }), (record) => {
    for (const p of record.phones) {
      let more = 0;
      for (const entry of p.lines) {
        if (entry.line.p === "ended" && entry.line.c === 2) more = 9;
        entry.line.n += more;
      }
    }
  }),
  // The bytes of phone 1's sending side stand while its count of received bytes goes on, for the last 14 s.
  "Q-sending-stops-14s-before-End": () => recordOf(run(17, ({ phones: [one] }) => {
    const held = readings(one).filter((l) => l.t <= T.end - 14_000).at(-1)!.bytesUp;
    for (const l of readings(one)) if (l.t > T.end - 14_000) l.bytesUp = held;
  })),
  "R-both-ends-open-until-4.9s": () => recordOf(run(18, ({ phones: [, two] }) => {
    find(two, "ended").t = T.end + 4_700;
    readings(two).at(-1)!.t = T.end + 4_720;
    dumpsIn(two, T.end, T.end + 6_200, ON);
  })),
  "S-microphone-off-in-the-middle-of-the-call-with-Block": () => recordOf(run(19, ({ phones: [one] }) => dumpsIn(one, T.connected2 + 3_000, T.block - 6_000, { recording: "no" }))),
  "T-Block-tapped-but-end-of-call-by-End-on-phone-1": () => recordOf(run(20, ({ phones: [one] }) => {
    one.lines.push(tap(T.block - 400, "end", 2));
    Object.assign(find(one, "ended", 2), { t: T.block - 360, why: "local" });
  })),
};

if (process.argv[1]?.endsWith("records.ts")) {
  const out = join(dirname(fileURLToPath(import.meta.url)), "out");
  mkdirSync(out, { recursive: true });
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
}
