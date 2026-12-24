/**
 * Round 4: records of my own around rule 7 (D-460), the matching of the server's calls and the "did not rise" mark.
 * records.ts beside this file is the world of round 3, unchanged. Run from projects/yaarian:
 * node --import tsx ../../data/s4-4d2-table-opus-r4/mine.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { showRecord } from "../../projects/yaarian/scripts/phone-show.js";
import { drop, dumpsIn, find, readings, type Line } from "../../projects/yaarian/scripts/phone-world.js";
import { phase, recordOf, run, type Run } from "./records.js";

const END = 345_000;
const BLOCK = 412_000;
const UP2 = 380_000;
const serverRow = (created: number, state = "ended", accepted: number | null = created + 5_000) => ({ state, created, accepted });

/** One more call before call `from`: the numbers from there on go up by one. */
const extraCall = (r: Run, from: 1 | 2, lines: (i: number) => Line[]) => {
  for (const [i, p] of r.phones.entries()) {
    p.lines = p.lines.map((l) => (typeof l.c === "number" && l.c >= from ? { ...l, c: l.c + 1 } : l));
    p.lines.push(...lines(i));
    p.calls = from === 1 ? { main: 2, block: 3 } : { main: 1, block: 3 };
  }
};
const missedFirst = (r: Run) => {
  extraCall(r, 1, (i) => [phase(16_000, i ? "ringing" : "calling", 1), phase(20_000, "ended", 1, "missed")]);
  r.server = r.server.map((f) => ({ ...f, rows: f.t < 16_000 ? [] : [serverRow(16_000, "expired", null), ...f.rows] }));
};
const missedBetween = (r: Run) => {
  extraCall(r, 2, (i) => [phase(356_000, i ? "ringing" : "calling", 2), phase(359_000, "ended", 2, "missed")]);
};
/** The call with Block lasts only `ms`. */
const shortBlock = (ms: number) => (r: Run) => {
  const at = UP2 + ms;
  for (const p of r.phones) {
    drop(p, (l) => l.k === "reading" && l.c === 2 && l.t > at && l.t < BLOCK);
    for (const l of p.lines) if (l.c === 2 && l.t >= BLOCK) l.t -= BLOCK - at;
    dumpsIn(p, at + 900, 445_000, { recording: "no", mode: "normal", speakerOff: "unknown" });
  }
  r.server.at(-1)!.t = at + 300;
};
/** Lines of the log that did not reach the record. */
const lose = (phone: number, match: (l: { k: string; p?: string; b?: string; c: number | null }) => boolean) => (record: any) => {
  record.phones[phone].lines = record.phones[phone].lines.filter((entry: any) => !match(entry.line));
};

export const mine: Record<string, [builtIn: string, make: (seed: number) => string]> = {
  "a-good": ["nothing", (s) => recordOf(run(s))],
  "b-mic-on-after-an-unanswered-first-ring": ["phone 2 records from the end of a missed ring to the long call",
    (s) => recordOf(run(s, (r) => { missedFirst(r); dumpsIn(r.phones[1], 20_500, 30_000, { recording: "yes" }); }))],
  "c-mic-on-after-an-unanswered-ring-between": ["phone 2 records from 14 s after End, after a missed ring, to the call with Block",
    (s) => recordOf(run(s, (r) => { missedBetween(r); dumpsIn(r.phones[1], 359_500, 372_000, { recording: "yes" }); }))],
  "d-mic-on-while-it-rings": ["phone 2 records while the long call rings, before Accept",
    (s) => recordOf(run(s, (r) => dumpsIn(r.phones[1], 30_700, 34_500, { recording: "yes" })))],
  "e-good-unanswered-ring-between": ["nothing", (s) => recordOf(run(s, missedBetween))],
  "f-good-3-lines-lost-before-connected": ["ringing, Accept and connecting of the long call lost on phone 2 (3 are allowed)",
    (s) => recordOf(run(s), lose(1, (l) => l.c === 1 && (l.p === "ringing" || l.b === "accept" || l.p === "connecting")))],
  "g-good-Block-after-8s": ["nothing; the call with Block lasted 8 s", (s) => recordOf(run(s, shortBlock(8_000)))],
  "h-good-last-reading-not-known": ["one reading before End without values (the app writes null when a read fails)",
    (s) => recordOf(run(s, ({ phones: [one] }) => Object.assign(readings(one).filter((l) => l.t < END).at(-1)!, { bytesUp: null, bytesDown: null, energy: null, up: null, down: null })))],
  "i-outside-dumps-not-understood": ["phone 1: no dump understood between 10 s after End and the next call",
    (s) => recordOf(run(s, ({ phones: [one] }) => dumpsIn(one, END + 16_000, 372_000, { recording: "unknown" })))],
  "j-outside-nobody-looked": ["phone 1: no dump at all between 16 s after End and the next call",
    (s) => recordOf(run(s, ({ phones: [one] }) => dumpsIn(one, END + 16_000, 372_000, null)))],
  "k-good-accepted-33s-before-connected": ["nothing; a very slow start", (s) => recordOf(run(s, (r) => {
    for (const f of r.server) for (const x of f.rows) if (x.created === 30_300 && x.accepted !== null) x.accepted = 7_000;
  }))],
  "l-good-server-clock-20s-off": ["nothing; the server's clock is 20 s ahead", (s) => recordOf(run(s, (r) => {
    r.server = r.server.map((f) => ({ ...f, rows: f.rows.map((x) => ({ ...x, accepted: x.accepted === null ? null : x.accepted + 20_000 })) }));
  }))],
  "m-call-lost-8s-before-the-long-one-server-never-ended-it": ["a call accepted at 23 s and lost; the server never ended the LONG call", (s) => recordOf(run(s, (r) => {
    extraCall(r, 1, (i) => [phase(18_000, i ? "ringing" : "calling", 1), phase(23_000, "connecting", 1), phase(27_000, "ended", 1, "lost")]);
    r.server = r.server.map((f) => ({ ...f, rows: f.t < 23_000 ? [] : [serverRow(18_000), ...f.rows.map((x) => (x.created === 30_300 && f.t > END ? { ...x, state: "accepted" } : x))] }));
  }))],
};

const out = join(dirname(fileURLToPath(import.meta.url)), "out");
mkdirSync(out, { recursive: true });
const SEEDS = 60;
if (process.argv[1]?.endsWith("mine.ts")) for (const [name, [builtIn, make]] of Object.entries(mine)) {
  const text = make(1);
  writeFileSync(join(out, `${name}.json`), text);
  const lines = showRecord(text);
  const kept = lines.slice(0, lines.indexOf("")).filter((l) => /!!|7 after|outside calls|0 record|1 calls|last readings|^Server/.test(l));
  let clean = 0;
  const seen = new Map<string, number>();
  for (let seed = 1; seed <= SEEDS; seed++) {
    const marks = showRecord(make(seed)).filter((l) => /^\s*!!/.test(l));
    if (marks.length === 0) clean += 1;
    for (const kind of new Set(marks.map((m) => m.trim().replace(/\d+(\.\d+)?/g, "#")))) seen.set(kind, (seen.get(kind) ?? 0) + 1);
  }
  console.log(`##### ${name}\nBUILT IN: ${builtIn}\n${kept.join("\n")}\n   ${lines.at(-1)}\n   ${SEEDS} seeds: ${clean} without any "!!"`);
  for (const [kind, n] of seen) console.log(`     ${n} x ${kind}`);
  console.log("");
}
void find;
