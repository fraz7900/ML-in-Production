/**
 * My own random clock worlds against lineSpans. Differs from round 2: up to four settings of the clock, small ones too,
 * drift, a cable that is out (no clock answers, lines arrive late in a bundle when the reader is back), sparse lines,
 * late stamps, several app starts, a last answer that may be missing.
 * Every wrong span is put in a class, so that the cases the comment names can be told from others.
 */
import { clockSample, lineSpans, narrowest, type ClockSample, type ReadLine } from "../../projects/yaarian/scripts/phone-record-time.js";

const EPOCH = 1_766_500_000_000;
const END = 180_000;
const TOLERANCE_MS = 3;
/** Share of lines that the log stamps late; an app start whose every line is late is an assumption the comment names. */
const SLOW = Number(process.env.SLOW ?? 0);

function random(seed: number) {
  let state = seed;
  return () => { // mulberry32
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

export interface World { sets: Array<{ at: number; by: number }>; ppm: number; starts: number[]; out: [number, number] | null; lastAnswer: boolean; writes: number[]; seed: number }

export function makeWorld(seed: number): World {
  const r = random(seed);
  const sizes = [300, 5_000, 60_000];
  const sets = Array.from({ length: Math.floor(r() * 5) }, () => ({ at: r() * END, by: (r() * 2 - 1) * sizes[Math.floor(r() * 3)]! })).toSorted((a, b) => a.at - b.at);
  const from = 5_000 + r() * 120_000;
  const every = r() < 0.5 ? 1_000 + r() * 4_000 : 0;
  const writes = every
    ? Array.from({ length: Math.floor(END / every) }, (_, i) => 300 + i * every)
    : Array.from({ length: 3 + Math.floor(r() * 12) }, () => r() * END).toSorted((a, b) => a - b);
  return {
    sets, ppm: r() < 0.3 ? (r() * 2 - 1) * 100 : 0, starts: [-1_000, ...Array.from({ length: Math.floor(r() * 3) }, () => r() * END)].toSorted((a, b) => a - b),
    out: r() < 0.4 ? [from, from + 1_000 + r() * 50_000] : null, lastAnswer: r() < 0.8, writes, seed,
  };
}

export function play({ sets, ppm, starts, out, lastAnswer, writes, seed }: World) {
  const r = random(seed ^ 0x5bd1e995);
  const off = (c: number) => sets.reduce((sum, set) => sum + (c >= set.at ? set.by : 0), 0) + c * ppm * 1e-6;
  const gone = (c: number) => out !== null && c >= out[0] && c < out[1];
  const samples: ClockSample[] = [];
  const ask = (c: number) => {
    const got: ClockSample[] = [];
    for (let j = 0, at = c; j < 3; j++) {
      if (gone(at)) break;
      const there = 8 + r() * 30;
      const back = at + there + 4 + r() * 30;
      got.push(clockSample(((EPOCH + at + there + off(at + there)) / 1000).toFixed(9), at, back)!);
      at = back;
    }
    const best = narrowest(got);
    if (best) samples.push(best);
  };
  const phase = r() * 1_000;
  for (let c = phase; c < END; c += 10_100) ask(c);
  if (lastAnswer) ask(END + 50);
  // The reader comes back at most 1 s and its start after the phone.
  const readerBack = out ? out[1] + r() * 1_200 : 0;
  const lines: ReadLine[] = [];
  const truths: number[] = [];
  let began = NaN;
  let n = 0;
  for (const c of writes) {
    const start = starts.findLast((s) => s <= c)!;
    if (start !== began) { began = start; n = 0; }
    n += 1;
    const stamped = c + r() * 4 + (r() < SLOW ? r() * 800 : 0);
    const usual = stamped + 5 + r() * 40;
    const arrived = out && usual >= out[0] && usual < readerBack ? readerBack + r() * 20 : usual;
    truths.push(c);
    lines.push({ stamp: EPOCH + stamped + off(stamped), arrived, line: { v: 1, n, t: Math.floor(c - start), k: "tap", c: 1, b: "hear" } });
  }
  const spans = lineSpans(lines, samples);
  const wrong = spans.flatMap((s, i) => {
    const miss = s ? Math.max(s.from - truths[i]!, truths[i]! - s.to) : 0;
    if (miss <= TOLERANCE_MS) return [];
    const c = truths[i]!;
    const before = samples.findLast((x) => x.at <= c);
    const after = samples.find((x) => x.at > c);
    const inGap = sets.filter((set) => set.at >= (before?.at ?? -Infinity) && set.at <= (after ? after.at + 100 : Infinity)).length;
    const late = lines[i]!.arrived - c > 1_000;
    const kind = !after ? "after the last answer (named)" : !before ? "before the first answer" : inGap >= 2 ? "two or more settings between two answers (named)"
      : late ? "line arrived late (cable), one setting or none in its gap" : `arrived at once, ${inGap} setting(s) in its gap`;
    return [{ kind, miss, width: s!.to - s!.from, tooEarly: s!.to < c, truth: c, at: s!, arrived: lines[i]!.arrived, line: i }];
  });
  return { wrong, spans, samples, lines, truths };
}

if (process.argv[1]?.endsWith("worlds.ts")) {
  const count = Number(process.argv[2] ?? 60_000);
  const kinds = new Map<string, { lines: number; worlds: number; worst: number; example: number }>();
  let clean = 0;
  let healthyNull = 0;
  let healthyWidest = 0;
  for (let k = 1; k <= count; k++) {
    const world = makeWorld(k);
    const { wrong, spans } = play(world);
    if (!wrong.length) clean += 1;
    if (!world.sets.length && !world.out && world.lastAnswer) {
      for (const [i, s] of spans.entries()) {
        if (!s && world.writes[i]! > 1_100) healthyNull += 1;
        if (s) healthyWidest = Math.max(healthyWidest, s.to - s.from);
      }
    }
    for (const kind of new Set(wrong.map((w) => w.kind))) {
      const of = wrong.filter((w) => w.kind === kind);
      const t = kinds.get(kind) ?? { lines: 0, worlds: 0, worst: 0, example: k };
      kinds.set(kind, { lines: t.lines + of.length, worlds: t.worlds + 1, worst: Math.max(t.worst, ...of.map((w) => w.miss)), example: t.example });
    }
  }
  console.log(`${count} worlds, ${clean} without a wrong span; healthy worlds: ${healthyNull} lines without a time, widest ${Math.round(healthyWidest)} ms`);
  for (const [kind, t] of kinds) console.log(`${kind}: ${t.lines} lines in ${t.worlds} worlds, worst ${Math.round(t.worst)} ms, first seed ${t.example}`);
  for (const [kind, t] of kinds) {
    const { wrong } = play(makeWorld(t.example));
    console.log(`\n${kind}\n ${JSON.stringify({ ...makeWorld(t.example), writes: undefined })}\n ${JSON.stringify(wrong.filter((w) => w.kind === kind).slice(0, 2).map((w) => ({ ...w, truth: Math.round(w.truth), arrived: Math.round(w.arrived) })))}`);
  }
}
