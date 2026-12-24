/** Does each line's span hold its true moment? Named worlds first, then random ones. Truth is known only here. */
import { clockDrifted, clockJumps, clockSample, lineSpans, narrowest, type ClockSample, type ReadLine } from "../../projects/yaarian/scripts/phone-record-time.js";

const EPOCH = 1_766_500_000_000;
let seed = 11;
const rnd = () => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed / 2_147_483_648; };

interface World {
  name: string;
  /** Phone minus computer at computer time c. */
  off: (c: number) => number;
  /** When lines are written, and when the app starts anew (line 1 again). */
  lines: number[];
  starts?: number[];
  until?: number;
  answers?: (c: number) => boolean;
  late?: () => number;
}

function run({ off, lines, starts = [], until = 120_000, answers = () => true, late = () => rnd() * 4 }: World) {
  const samples: ClockSample[] = [];
  const ask = (c: number) => {
    const got: ClockSample[] = [];
    for (let k = 0, at = c; k < 3; k++) {
      const there = 8 + rnd() * 20;
      const back = at + there + 4 + rnd() * 15;
      got.push(clockSample(((EPOCH + at + there + off(at + there)) / 1000).toFixed(9), at, back)!);
      at = back;
    }
    samples.push(narrowest(got)!);
  };
  for (let c = 0; c <= until; c += 10_000) if (answers(c)) ask(c);
  let n = 0;
  let began = -1_000;
  const read: ReadLine[] = lines.map((c) => {
    const start = starts.findLast((s) => s <= c) ?? -1_000;
    if (start !== began) { began = start; n = 0; }
    n += 1;
    const stamped = c + late();
    return { stamp: EPOCH + stamped + off(stamped), arrived: stamped + 25, line: { v: 1, n, t: Math.round(c - start), k: "tap", c: 1, b: "hear" } };
  });
  const spans = lineSpans(read, samples);
  const wrong = spans.flatMap((s, i) => {
    if (!s) return [];
    const miss = Math.max(s.from - lines[i]!, lines[i]! - s.to);
    return miss > 2 ? [{ truth: lines[i]!, from: Math.round(s.from), to: Math.round(s.to), miss: Math.round(miss), arrived: Math.round(read[i]!.arrived) }] : [];
  });
  const known = spans.filter((s) => s !== null);
  return { samples, spans, wrong, known: known.length, all: lines.length, widest: Math.round(Math.max(0, ...known.map((s) => s.to - s.from))), jumps: clockJumps(samples), drifted: clockDrifted(samples) };
}

const every = (from: number, to: number, step: number) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
const step = (at: number, before: number, after: number) => (c: number) => (c < at ? before : after);

const named: World[] = [
  { name: "healthy, 3 s ahead", off: () => 3_000, lines: every(1_000, 119_000, 1_000) },
  { name: "healthy, 100 ppm", off: (c) => c * 100e-6, lines: every(1_000, 119_000, 1_000) },
  { name: "slewed 500 ppm", off: (c) => c * 500e-6, lines: every(1_000, 119_000, 1_000) },
  { name: "slewed 5000 ppm (a time service that pulls hard)", off: (c) => c * 5000e-6, lines: every(1_000, 119_000, 1_000) },
  { name: "A: set back 3 s at 21 s, the app started anew at 21.5 s and running on", off: step(21_000, 0, -3_000), starts: [21_500], lines: [...every(1_000, 20_000, 1_000), ...every(21_600, 119_000, 700)] },
  { name: "B: set back 3 s at 21 s, the FIRST line of the run comes at 21.5 s", off: step(21_000, 0, -3_000), lines: every(21_500, 119_000, 700) },
  { name: "C: set back 60 s at 71 s, app started anew at 72 s", off: step(71_000, 0, -60_000), starts: [72_000], lines: [...every(1_000, 70_000, 1_000), ...every(72_100, 119_000, 700)], until: 150_000 },
  { name: "D: forward 10 s at 45 s, back at 65 s, no line in between", off: (c) => (c >= 45_000 && c < 65_000 ? 10_000 : 0), lines: [...every(1_000, 44_000, 1_000), ...every(65_500, 119_000, 700)] },
  { name: "E: the same, but lines in between", off: (c) => (c >= 45_000 && c < 65_000 ? 10_000 : 0), lines: every(1_000, 119_000, 700) },
  { name: "F: set back 3 s at 21 s, one app start", off: step(21_000, 0, -3_000), lines: every(1_000, 119_000, 700) },
  { name: "G: set forward 3 s at 21 s, one app start", off: step(21_000, 0, 3_000), lines: every(1_000, 119_000, 700) },
  { name: "H: computer sleeps 60 s at 55 s", off: step(55_000, 0, 60_000), lines: every(1_000, 119_000, 700) },
  { name: "I: set back 3 s at 119 s, no last answer", off: step(119_000, 0, -3_000), lines: every(1_000, 119_900, 300), answers: (c) => c < 120_000 },
  { name: "J: no answer from 30 to 90 s, set back 3 s at 60 s", off: step(60_000, 0, -3_000), lines: every(1_000, 119_000, 700), answers: (c) => c <= 30_000 || c >= 90_000 },
];
for (const world of named) {
  const r = run(world);
  console.log(`${world.name}\n   known ${r.known}/${r.all}, widest ${r.widest} ms, wrong ${r.wrong.length}, jumps ${JSON.stringify(r.jumps)}, drifted ${r.drifted}`);
  for (const w of [...r.wrong.slice(0, 2), ...r.wrong.slice(2).slice(-1)]) console.log(`   WRONG ${JSON.stringify(w)}`);
}

// Random worlds: one to three settings of the clock, zero to two new starts, pauses without lines.
const tally = new Map<string, { worlds: number; bad: number; lines: number; worst: number }>();
let explained = 0;
let unexplained = 0;
for (let k = 0; k < 20_000; k++) {
  const sets = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => ({ at: rnd() * 120_000, by: (rnd() - 0.5) * 2 * (rnd() < 0.5 ? 5_000 : 40_000) })).toSorted((a, b) => a.at - b.at);
  const off = (c: number) => sets.reduce((sum, set) => sum + (c >= set.at ? set.by : 0), 0);
  const starts = Array.from({ length: Math.floor(rnd() * 3) }, () => rnd() * 119_000).toSorted((a, b) => a - b);
  const quietFrom = rnd() * 120_000;
  const quietTo = quietFrom + rnd() * 40_000;
  const lines = every(500, 119_500, 700).filter((c) => c < quietFrom || c > quietTo);
  const r = run({ name: "", off, starts, lines });
  const key = `${sets.length} settings, ${starts.length} new starts`;
  const t = tally.get(key) ?? { worlds: 0, bad: 0, lines: 0, worst: 0 };
  tally.set(key, { worlds: t.worlds + 1, bad: t.bad + (r.wrong.length ? 1 : 0), lines: t.lines + r.wrong.length, worst: Math.max(t.worst, ...r.wrong.map((w) => w.miss)) });
  for (const w of r.wrong) {
    // My explanation: every line of that app start was written at a lower offset than the answers used for it.
    const start = starts.findLast((s) => s <= w.truth) ?? -1_000;
    const next = starts.find((s) => s > w.truth) ?? Infinity;
    const highest = Math.max(...lines.filter((c) => c >= start && c < next).map(off));
    const used = EPOCH + w.truth + off(w.truth) - w.to;
    if (used - EPOCH > highest - 60) explained += 1; else unexplained += 1;
  }
}
for (const [key, t] of [...tally].toSorted()) console.log(`${key}: ${t.bad} of ${t.worlds} worlds with a wrong span, ${t.lines} lines, worst ${t.worst} ms`);
console.log(`wrong lines explained ${explained}, not explained ${unexplained}`);
