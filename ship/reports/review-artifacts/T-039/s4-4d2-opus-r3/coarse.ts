/**
 * Without a cable, exactly one or more set-backs at any moment, and a first line right after one: the shape of 1701, dense.
 * Once with fine clock answers, once with answers in whole seconds, once with settings close together.
 */
import { clockSample, lineSpans, narrowest, type ClockSample, type ReadLine } from "../../projects/yaarian/scripts/phone-record-time.js";

const EPOCH = 1_766_500_000_000;
let state = 77;
const r = () => { // mulberry32; a simple LCG here lost its low digits and went round in a short circle
  state = (state + 0x6D2B79F5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
};

function run(count: number, { coarse, apart, many }: { coarse: boolean; apart: boolean; many: number }) {
  let bad = 0; let worst = 0; let lost = 0; let total = 0; let example = "";
  for (let k = 0; k < count; k++) {
    // `apart`: never two settings between the same two answers.
    const slots = Array.from({ length: many }, () => 1 + Math.floor(r() * 15));
    const sets = (apart ? [...new Set(slots)] : slots).map((slot) => ({ at: slot * 10_000 + 200 + r() * 9_700, by: (r() < 0.75 ? -1 : 1) * r() * (r() < 0.5 ? 4_000 : 100_000) }));
    const off = (c: number) => sets.reduce((sum, set) => sum + (c >= set.at ? set.by : 0), 0);
    const samples: ClockSample[] = [];
    for (let c = 0; c <= 170_000; c += 10_000) {
      const got = [0, 1, 2].map((j) => {
        const at = c + j * 60; const there = 5 + r() * 25; const phone = EPOCH + at + there + off(at + there);
        return clockSample(coarse ? String(Math.floor(phone / 1000)) : (phone / 1000).toFixed(9), at, at + there + 5 + r() * 20)!;
      });
      samples.push(narrowest(got)!);
    }
    // The app starts at one of the settings, or at the beginning; it writes one line or goes on.
    const began = r() < 0.7 ? sets[Math.floor(r() * sets.length)]!.at + r() * 6_000 : 200;
    const lines: ReadLine[] = []; const truths: number[] = [];
    for (let c = began, n = 1; c < 169_000 && n < 60; c += r() * (r() < 0.2 ? 9_000 : 900), n++) {
      const stamped = c + r() * 3;
      truths.push(c);
      lines.push({ stamp: EPOCH + stamped + off(stamped), arrived: stamped + 2 + r() * 40, line: { v: 1, n, t: Math.floor(c - began), k: "tap", c: 1, b: "hear" } });
      if (n === 1 && r() < 0.2) break;
    }
    const spans = lineSpans(lines, samples);
    total += spans.length;
    lost += spans.filter((s) => !s).length;
    const miss = Math.max(0, ...spans.map((s, i) => (s ? Math.max(s.from - truths[i]!, truths[i]! - s.to) : 0)));
    if (miss > 3) {
      bad += 1;
      if (miss > worst) { worst = miss; example = JSON.stringify({ sets, began }); }
    }
  }
  console.log(JSON.stringify({ coarse, apart, many }), `wrong in ${bad} of ${count}, worst ${Math.round(worst)} ms, without a time ${Math.round((100 * lost) / total)} % ${example}`);
}
for (const coarse of [false, true]) for (const many of [1, 3, 5]) run(15_000, { coarse, apart: true, many });
run(15_000, { coarse: false, apart: false, many: 5 });
