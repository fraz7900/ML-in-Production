/** Random clock worlds against lineSpans as it is, and against the same with one small repair (`repaired`). */
import { clockSample, lineSpans, narrowest, type ClockSample, type ReadLine } from "../../projects/yaarian/scripts/phone-record-time.js";

const EPOCH = 1_766_500_000_000;
let state = 20261223;
const rnd = () => { // mulberry32
  state = (state + 0x6D2B79F5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};

const fit = (a: ClockSample, b: ClockSample) =>
  Math.max(a.offset.from, b.offset.from) - Math.min(a.offset.to, b.offset.to) <= Math.abs(b.at - a.at) * 0.0005;

/** The repair: a stamp that can also belong to the time around a set-back may reach up to its arrival. */
function repaired(lines: readonly ReadLine[], samples: readonly ClockSample[]) {
  const twice = samples.slice(1).flatMap((b, i) => {
    const a = samples[i]!;
    const gap = b.at - a.at + 100;
    return !fit(a, b) && b.offset.from < a.offset.from ? [{ from: b.phone - gap, to: a.phone + gap }] : [];
  });
  return lineSpans(lines, samples).map((span, i) => {
    const { stamp, arrived } = lines[i]!;
    return span && twice.some((t) => t.from <= stamp && stamp <= t.to) ? { from: span.from, to: Math.max(span.to, arrived) } : span;
  });
}

const tally = new Map<string, { worlds: number; bad: number; lines: number; worst: number; bad2: number; seenAll: number }>();
const example: string[] = [];
for (let k = 0; k < 30_000; k++) {
  const sets = Array.from({ length: Math.floor(rnd() * 3) }, () => ({ at: rnd() * 120_000, by: (rnd() - 0.5) * 2 * (rnd() < 0.5 ? 5_000 : 40_000) })).toSorted((a, b) => a.at - b.at);
  const off = (c: number) => sets.reduce((sum, set) => sum + (c >= set.at ? set.by : 0), 0);
  const starts = Array.from({ length: Math.floor(rnd() * 2) }, () => rnd() * 119_000);
  const quietFrom = rnd() < 0.5 ? 0 : rnd() * 120_000;
  const quietTo = rnd() < 0.5 ? quietFrom : quietFrom + rnd() * 40_000;
  const samples: ClockSample[] = [];
  for (let c = 0; c <= 120_000; c += 10_000) {
    const got: ClockSample[] = [];
    for (let j = 0, at = c; j < 3; j++) {
      const there = 8 + rnd() * 20;
      const back = at + there + 4 + rnd() * 15;
      got.push(clockSample(((EPOCH + at + there + off(at + there)) / 1000).toFixed(9), at, back)!);
      at = back;
    }
    samples.push(narrowest(got)!);
  }
  const truths: number[] = [];
  const lines: ReadLine[] = [];
  let began = NaN;
  let n = 0;
  for (let c = 500; c < 119_500; c += 700) {
    if (c > quietFrom && c < quietTo) continue;
    const start = starts.find((s) => s <= c) ?? -1_000;
    if (start !== began) { began = start; n = 0; }
    n += 1;
    const stamped = c + rnd() * 4;
    truths.push(c);
    lines.push({ stamp: EPOCH + stamped + off(stamped), arrived: stamped + 25, line: { v: 1, n, t: Math.round(c - start), k: "tap", c: 1, b: "hear" } });
  }
  const misses = (spans: ReturnType<typeof lineSpans>) => spans.flatMap((s, i) => {
    const miss = s ? Math.max(s.from - truths[i]!, truths[i]! - s.to) : 0;
    return miss > 2 ? [miss] : [];
  });
  const [now, then] = [misses(lineSpans(lines, samples)), misses(repaired(lines, samples))];
  const key = `clock set ${sets.length} times, ${starts.length} new start, ${quietTo > quietFrom ? "a quiet time" : "no quiet time"}`;
  const t = tally.get(key) ?? { worlds: 0, bad: 0, lines: 0, worst: 0, bad2: 0, seenAll: 0 };
  tally.set(key, { worlds: t.worlds + 1, bad: t.bad + Number(now.length > 0), lines: t.lines + now.length, worst: Math.max(t.worst, ...now), bad2: t.bad2 + Number(then.length > 0), seenAll: 0 });
  if (then.length && example.length < 3) example.push(JSON.stringify({ sets, starts, quietFrom, quietTo, misses: then.map(Math.round) }));
}
for (const [key, t] of [...tally].toSorted()) console.log(`${key}: wrong in ${t.bad} of ${t.worlds} worlds (${t.lines} lines, worst ${Math.round(t.worst)} ms); with the repair ${t.bad2}`);
console.log("left after the repair:", example.join("\n   "));
