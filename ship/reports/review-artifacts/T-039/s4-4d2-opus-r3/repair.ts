/** What two small rules on top of lineSpans would still leave, over the same worlds. Tried here only. */
import { clockJumps, type ClockSample, type ReadLine } from "../../projects/yaarian/scripts/phone-record-time.js";
import { makeWorld, play } from "./worlds.js";

type At = { from: number; to: number } | null;
const TOO_LATE_MS = 1_500;

/** A: the early end of a stamp that was passed twice reaches down to what the answer before the set-back says. */
function early(spans: At[], lines: readonly ReadLine[], samples: readonly ClockSample[]): At[] {
  const back = samples.slice(1).flatMap((after, i) => {
    const before = samples[i]!;
    if (!clockJumps([before, after]).length || after.offset.from >= before.offset.from) return [];
    const gap = after.at - before.at + 100;
    return [{ from: after.phone - gap, to: before.phone + gap, offset: before.offset.to }];
  });
  return spans.map((s, i) => {
    const { stamp } = lines[i]!;
    return s && { from: Math.min(s.from, ...back.filter((t) => t.from <= stamp && stamp <= t.to).map((t) => stamp - t.offset)), to: s.to };
  });
}
/** B: a line that arrives more than 1.5 s after its late end reaches up to its arrival. */
const arrival = (spans: At[], lines: readonly ReadLine[]): At[] =>
  spans.map((s, i) => (s && lines[i]!.arrived - s.to > TOO_LATE_MS ? { from: s.from, to: lines[i]!.arrived } : s));

const count = Number(process.argv[2] ?? 150_000);
const over = (spans: At[], truths: number[]) => spans.flatMap((s, i) => {
  const miss = s ? Math.max(s.from - truths[i]!, truths[i]! - s.to) : 0;
  return miss > 3 ? [miss] : [];
});
const tally = { now: [0, 0, 0], A: [0, 0, 0], B: [0, 0, 0], AB: [0, 0, 0] } as Record<string, number[]>;
let widened = 0;
let quiet = 0;
for (let k = 1; k <= count; k++) {
  const world = makeWorld(k);
  const { spans, lines, samples, truths } = play(world);
  const a = early(spans, lines, samples);
  const all: Record<string, At[]> = { now: spans, A: a, B: arrival(spans, lines), AB: arrival(a, lines) };
  for (const [name, of] of Object.entries(all)) {
    const miss = over(of, truths);
    const t = tally[name]!;
    if (miss.length) tally[name] = [t[0]! + 1, t[1]! + miss.filter((m) => m > 100).length, Math.max(t[2]!, ...miss)];
  }
  if (!world.sets.length && !world.out) {
    quiet += 1;
    widened += all.AB!.filter((s, i) => JSON.stringify(s) !== JSON.stringify(spans[i])).length;
  }
}
for (const [name, [worlds, lines, worst]] of Object.entries(tally)) console.log(`${name}: wrong in ${worlds} of ${count} worlds, ${lines} lines by more than 0.1 s, worst ${Math.round(worst!)} ms`);
console.log(`healthy worlds ${quiet}: ${widened} lines changed by the rules`);
