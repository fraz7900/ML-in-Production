/** Probe 1: does each line's span hold its true moment? Truth is known here, the code sees only stamps and answers. */
import { clockJumped, clockSample, lineSpans, narrowest, type ClockSample, type ReadLine } from "../../projects/yaarian/scripts/phone-record-time.js";

const EPOCH = 1_766_500_000_000;
let seed = 7;
const rnd = () => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed / 2_147_483_648; };

interface World {
  name: string;
  /** Phone minus computer at computer time c, ms, without EPOCH. */
  off: (c: number) => number;
  late?: (i: number) => number;
  sampleAt?: (c: number) => boolean;
  until?: number;
}

function run({ name, off, late = () => rnd() * 5, sampleAt = () => true, until = 420_000 }: World) {
  const samples: ClockSample[] = [];
  for (let c = 60_000; c < until; c += 10_000) {
    if (!sampleAt(c)) continue;
    const got: ClockSample[] = [];
    for (let k = 0, at = c; k < 3; k++) {
      const there = 10 + rnd() * 40;
      const back = at + there + 5 + rnd() * 30;
      got.push(clockSample(((EPOCH + at + there + off(at + there)) / 1000).toFixed(9), at, back)!);
      at = back;
    }
    samples.push(narrowest(got)!);
  }
  const truth: number[] = [];
  const lines: ReadLine[] = [];
  let n = 0;
  for (let c = 1_000; c < until; c += 5_000) {
    n += 1;
    const stamped = c + late(n);
    truth.push(c);
    lines.push({ stamp: EPOCH + stamped + off(stamped), line: { v: 1, n, t: Math.round(c), k: "tap", c: 1, b: "hear" } });
  }
  const spans = lineSpans(lines, samples);
  const wrong = spans.flatMap((s, i) => {
    const miss = s!.from > truth[i]! ? s!.from - truth[i]! : s!.to < truth[i]! ? truth[i]! - s!.to : 0;
    return miss > 1 ? [{ line: i + 1, truth: truth[i]!, miss: Math.round(miss), width: Math.round(s!.to - s!.from) }] : [];
  });
  const right = spans.filter((_, i) => !wrong.some((w) => w.line === i + 1)).map((s) => s!.to - s!.from);
  console.log(`${name}\n   jumped=${clockJumped(samples)} lines=${lines.length} wrong=${wrong.length} widest right one=${Math.round(Math.max(...right))} narrowest=${Math.round(Math.min(...right))}`);
  for (const w of wrong.slice(0, 4)) console.log(`   WRONG line ${w.line} truth ${w.truth} off by ${w.miss} ms, span only ${w.width} ms wide`);
}

const step = (at: number, before: number, after: number) => (c: number) => (c < at ? before : after);
run({ name: "steady, 3 s ahead", off: () => 3_000 });
run({ name: "drift 40 ppm (healthy phone)", off: (c) => 3_000 + c * 40e-6 });
run({ name: "drift 200 ppm", off: (c) => 3_000 + c * 200e-6 });
run({ name: "set back 3 s in the call, samples on both sides", off: step(200_500, 3_000, 0) });
run({ name: "set forward 3 s in the call, samples on both sides", off: step(200_500, 0, 3_000) });
run({ name: "summer time back 1 h (epoch does not change)", off: () => 0 });
run({ name: "back 3 s and forth again between two answers", off: (c) => (c > 200_500 && c < 208_000 ? -3_000 : 0) });
run({ name: "forth 3 s and back again between two answers", off: (c) => (c > 200_500 && c < 208_000 ? 3_000 : 0) });
run({ name: "set back 3 s after the last answer (last 9 s)", off: step(411_500, 0, -3_000) });
run({ name: "set forward 3 s before the first answer (app launch to step 7)", off: step(30_000, -3_000, 0) });
run({ name: "set back 3 s while no answers came for the rest of the run", off: step(300_500, 0, -3_000), sampleAt: (c) => c < 300_000 });
run({ name: "every line stamped at least 40 ms late", off: () => 0, late: () => 40 + rnd() * 5 });
run({ name: "every line stamped at least 300 ms late", off: () => 0, late: () => 300 + rnd() * 5 });
run({ name: "one line 4 s late", off: () => 0, late: (i) => (i === 30 ? 4_000 : 2) });
run({ name: "computer sleeps 60 s", off: step(200_500, 0, 60_000) });
