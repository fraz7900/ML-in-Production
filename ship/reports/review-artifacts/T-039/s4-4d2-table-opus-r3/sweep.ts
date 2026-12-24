/**
 * Round 3: one fault at a random place, each breaking the page's rule by its letter, 60 seeds for each kind. Printed:
 * how many of them have no "!!" line. Then good runs with slower and slower dumps: how many have one.
 * Run from projects/yaarian: node --import tsx ../../data/s4-4d2-table-opus-r3/sweep.ts
 */
import { showRecord } from "../../projects/yaarian/scripts/phone-show.js";
import { OFF, ON, drop, dumpsIn, find, random, readings, type Line, type Phone } from "../../projects/yaarian/scripts/phone-world.js";
import { recordOf, run, tap, phase, type Run } from "./records.js";

const CONNECTED = 41_200;
const END = 345_000;
const CONNECTED2 = 381_200;
const BLOCK = 412_000;
const SEEDS = 60;

type Dice = { p: Phone; other: Phone; i: number; next: () => number; at: (from: number, to: number) => number; r: Run };
type Fault = (dice: Dice) => void | ((record: any) => void);
const nearest = (p: Phone, t: number) => p.dumps.find((d) => d.from - 1_000_000_000_000 >= t);
const base = (p: Phone) => p.dumps[0]!.from - 300;
const inDumps = (p: Phone, from: number, to: number) => p.dumps.filter((d) => d.from - base(p) >= from && d.to - base(p) <= to);
const oneDump = (p: Phone, t: number, patch: object) => {
  const d = p.dumps.find((x) => x.from - base(p) >= t)!;
  d.audio = { ...d.audio, ...patch } as never;
};
const cutDumps = (p: Phone, from: number, to: number) => { p.dumps = p.dumps.filter((d) => d.to - base(p) < from || d.from - base(p) > to); };
void nearest; void dumpsIn; void OFF;

const faults: Record<string, Fault> = {
  "1 End tapped after 296 s": ({ r }) => {
    for (const p of r.phones) { const c = find(p, "connected"); c.t += 9_000; }
  },
  "0 four lines lost in one place, long call": ({ i, at }) => {
    const k = at(12, 60);
    return (rec) => { for (const [n, e] of rec.phones[i].lines.entries()) if (n >= k) e.line.n += 4; };
  },
  "0 four lines lost, one at a time": ({ i, at }) => {
    const ks = [at(14, 24), at(25, 35), at(36, 46), at(47, 60)];
    return (rec) => { for (const [n, e] of rec.phones[i].lines.entries()) e.line.n += ks.filter((k) => n >= k).length; };
  },
  "2 one reading udp, up": ({ p, at }) => { readings(p)[at(0, 58)]!.up = { proto: "udp", port: 17_882 }; },
  "2 one reading tcp other port, down": ({ p, at }) => { readings(p)[at(0, 58)]!.down = { proto: "tcp", port: 443 }; },
  "2 only 46 known": ({ p, at }) => { const k = at(0, 40); for (const l of readings(p).slice(k, k + 14)) l.down = null; },
  "3 sent bytes stand 20 s and more": ({ p, at }) => { const k = at(0, 54); const all = readings(p); for (const l of all.slice(k, k + 5)) l.bytesUp = all[k]!.bytesUp; },
  "3 received bytes stand 20 s and more": ({ p, at }) => { const k = at(0, 54); const all = readings(p); for (const l of all.slice(k, k + 5)) l.bytesDown = all[k]!.bytesDown; },
  "3 no reading for 20 s": ({ p, at }) => { const t = at(CONNECTED, END - 20_000); drop(p, (l) => l.k === "reading" && l.c === 1 && l.t > t && l.t < t + 20_000); },
  "3 first hear tap missing": ({ p }) => { const first = p.lines.find((l) => l.b === "hear")!; drop(p, (l) => l === first); },
  "3 last hear tap missing": ({ p }) => { const last = p.lines.filter((l) => l.b === "hear").at(-1)!; drop(p, (l) => l === last); },
  "3 no energy at the first hear tap": ({ p }) => { for (const l of readings(p)) if (l.t < CONNECTED + 70_000) l.energy = 0; },
  "3 energy stands for the last 70 s": ({ p }) => { const held = readings(p).filter((l) => l.t < END - 70_000).at(-1)!.energy; for (const l of readings(p)) if (l.t >= END - 70_000) l.energy = held; },
  "3 microphone off in one reading, call 1": ({ p, at }) => { readings(p)[at(0, 58)]!.mic = false; },
  "3 microphone off in one reading, call 2": ({ p, at }) => { readings(p, 2)[at(0, 4)]!.mic = false; },
  "4 one dump without recording": ({ p, at }) => oneDump(p, at(CONNECTED + 3_000, END - 1_500), { recording: "no" }),
  "4 one dump with the speaker on": ({ p, at }) => oneDump(p, at(CONNECTED + 3_000, END - 1_500), { speakerOff: "no" }),
  "4 one dump in another mode": ({ p, at }) => oneDump(p, at(CONNECTED + 3_000, END - 1_500), { mode: "other" }),
  "4 one dump not understood": ({ p, at }) => oneDump(p, at(CONNECTED + 3_000, END - 1_500), { recording: "unknown" }),
  "4 no dump for 7 s": ({ p, at }) => { const t = at(CONNECTED + 3_000, END - 7_000); cutDumps(p, t, t + 7_000); },
  "5 other phone ends 5.5 to 8 s after": ({ r, at }) => {
    const two = r.phones[1]; const t = END + at(5_500, 8_000);
    find(two, "ended").t = t; readings(two).at(-1)!.t = t + 20;
  },
  "5 not recording in the last 5 s before End": ({ p }) => { for (const d of inDumps(p, END - 6_500, END)) d.audio = OFF; },
  "5 on again 5 to 9 s after End, one dump": ({ p, at }) => oneDump(p, END + at(5_000, 8_500), ON),
  "5 on again 2.5 to 9 s after End, one dump": ({ p, at }) => oneDump(p, END + at(2_500, 8_500), { recording: "yes" }),
  "5 call mode on again, one dump": ({ p, at }) => oneDump(p, END + at(2_500, 8_500), { mode: "communication" }),
  "5 released 5.5 to 7 s after End": ({ p, at }) => { const t = END + at(6_200, 7_500); for (const d of inDumps(p, END - 500, t)) d.audio = ON; },
  "5 no dump for 5.5 s after End": ({ p, at }) => { const t = END + at(0, 4_500); cutDumps(p, t, t + 5_500); },
  "5 End on both phones, both local": ({ r }) => {
    const two = r.phones[1]; two.lines.push(tap(END + 100, "end", 1)); Object.assign(find(two, "ended"), { why: "local" });
  },
  "5 both say remote": ({ r }) => { find(r.phones[0], "ended").why = "remote"; },
  "5 other phone says refused": ({ r }) => { find(r.phones[1], "ended").why = "refused"; },
  "5 other phone ended 1 to 9 s before the tap": ({ r, at }) => {
    const two = r.phones[1]; const t = END - at(1_000, 9_000);
    find(two, "ended").t = t; drop(two, (l) => l.k === "reading" && l.c === 1 && l.t > t && l.t < END); readings(two).at(-1)!.t = t + 20;
  },
  "5 the SERVER ended the call 5 to 60 s before the tap": ({ r, at }) => { r.server.find((f) => f.t === 345_300)!.t = END - at(5_000, 60_000); },
  "5 the server never ended the long call": ({ r }) => { for (const f of r.server) for (const row of f.rows) if (row.created === 30_300 && f.t > END) Object.assign(row, { state: "accepted" }); },
  "6 the SERVER ended the call 5 to 25 s before the Block tap": ({ r, at }) => {
    const last = r.server.at(-1)!; r.server.splice(-1, 0, { ...last, t: BLOCK - at(5_000, 25_000), blocks: 0 });
  },
  "6 no block stands": ({ r }) => { for (const f of r.server) f.blocks = 0; },
  "6 the server still has the second call": ({ r }) => { Object.assign(r.server.at(-1)!.rows.at(-1)!, { state: "accepted" }); },
  "6 not recording in the last 5 s before Block": ({ p }) => { for (const d of inDumps(p, BLOCK - 6_500, BLOCK)) d.audio = OFF; },
  "6 on again after Block, one dump": ({ p, at }) => oneDump(p, BLOCK + at(2_500, 8_500), { recording: "yes" }),
  "6 no dump for 5.5 s after Block": ({ p, at }) => { const t = BLOCK + at(0, 4_500); cutDumps(p, t, t + 5_500); },
  "7 on 10 to 14 s after End, one dump": ({ p, at }) => oneDump(p, END + 2_000 + at(10_000, 11_500), { recording: "yes" }),
  "7 on 10 to 14 s after Block, one dump": ({ p, at }) => oneDump(p, BLOCK + 2_000 + at(10_000, 11_500), { recording: "yes" }),
  "3 a count fell once": ({ p, at }) => { const k = at(5, 58); for (const l of readings(p).slice(k)) l.bytesDown = (l.bytesDown as number) - 9_000; },
  "0 a third connected call before the long one": ({ r }) => {
    for (const p of r.phones) {
      p.lines = p.lines.map((l) => (typeof l.c === "number" ? { ...l, c: l.c + 1 } : l));
      p.lines.push(phase(16_000, "calling", 1), phase(20_000, "connected", 1), phase(26_000, "ended", 1, "remote"));
    }
  },
  // Not in any rule by its letter; to be seen in the same way.
  "- microphone on 16 to 22 s after End": ({ p }) => { for (const d of inDumps(p, END + 17_000, END + 23_000)) d.audio = { ...d.audio, recording: "yes" }; },
  "- bytes and sound of both phones stand for the last 9 to 11 s, remote": ({ r }) => {
    for (const p of r.phones) {
      const held = readings(p).filter((l) => l.t < END - 9_500).at(-1)!;
      for (const l of readings(p)) if (l.t >= held.t) Object.assign(l, { bytesUp: held.bytesUp, bytesDown: held.bytesDown, energy: held.energy });
    }
  },
  "- no reading of the other phone for the last 9 to 11 s, remote": ({ r }) => drop(r.phones[1], (l: Line) => l.k === "reading" && l.c === 1 && l.t > END - 9_500 && l.t < END),
};

const marks = (text: string) => { const lines = showRecord(text); return lines.slice(0, lines.indexOf("")).filter((l) => l.trim().startsWith("!!")); };

for (const [name, fault] of Object.entries(faults)) {
  let unmarked = 0;
  let which = "";
  for (let seed = 100; seed < 100 + SEEDS; seed++) {
    const next = random(seed * 31 + 7);
    const i = next() < 0.5 ? 0 : 1;
    let edit: ((record: any) => void) | undefined;
    const made = run(seed, (r) => {
      const at = (from: number, to: number) => Math.round(from + next() * (to - from));
      edit = fault({ p: r.phones[i]!, other: r.phones[1 - i]!, i, next, at, r }) ?? undefined;
    });
    if (marks(recordOf(made, edit)).length === 0) { unmarked += 1; which ||= ` (first: seed ${seed}, phone ${i + 1})`; }
  }
  console.log(`${String(unmarked).padStart(3)} of ${SEEDS} without a mark: ${name}${which}`);
}

console.log("\nGood runs, by how long a dump takes (ms):");
for (const [from, to] of [[250, 700], [600, 1_200], [1_000, 1_500], [1_300, 1_900], [1_500, 2_500], [2_000, 3_000], [2_500, 3_500]] as const) {
  let marked = 0;
  const why = new Map<string, number>();
  for (let seed = 1; seed <= 200; seed++) {
    const found = marks(recordOf(run(seed, () => {}, [from, to])));
    if (found.length) marked += 1;
    for (const line of new Set(found.map((f) => f.replace(/[\d.]+/g, "#").trim()))) why.set(line, (why.get(line) ?? 0) + 1);
  }
  console.log(`${from}-${to}: ${marked} of 200 have a "!!"`, [...why].slice(0, 6));
}
