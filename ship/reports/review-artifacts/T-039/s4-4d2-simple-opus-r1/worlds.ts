/**
 * My own random clock worlds against lineSpans and `fit`, asked in the way the recorder asks them (5, then 3 tries each
 * 10 s, the best kept, each answer held against the last kept and the last answer).
 * Mode "calm": no set clock; the phone's oscillator wanders within 500 millionths; answers quick, slow or very uneven;
 * cable gaps; new starts of the app; lines late. Mode "set": one set of the clock of a given size.
 */
import { clockSample, fit, lineSpans, narrowest, type ClockSample, type ReadLine } from "../../projects/yaarian/scripts/phone-record-time.js";

const EPOCH = 1_766_500_000_000;
const END = 330_000;
const TOLERANCE_MS = 1.5;

function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** The offset of the phone's oscillator: a rate within the limit that changes at random moments. */
function wander(r: () => number, limit: number) {
  const knots: Array<{ at: number; off: number; rate: number }> = [];
  let [at, off] = [-20_000, 0];
  while (at < END + 60_000) {
    const rate = (r() < 0.5 ? Math.sign(r() - 0.5) : r() * 2 - 1) * limit;
    knots.push({ at, off, rate });
    const lasts = 2_000 + r() * 60_000;
    off += rate * lasts;
    at += lasts;
  }
  return (c: number) => {
    const k = knots.findLast((knot) => knot.at <= c) ?? knots[0]!;
    return k.off + (c - k.at) * k.rate;
  };
}

export function play(seed: number, opts: { set?: number; coarse?: boolean; slow?: number; tOwnClock?: boolean } = {}) {
  const r = random(seed);
  const drift = wander(r, 0.0005);
  const setAt = opts.set ? 5_000 + r() * (END - 10_000) : Infinity;
  const base = (r() - 0.5) * 120_000;
  const off = (c: number) => base + drift(c) + (c >= setAt ? opts.set! : 0);
  const slow = opts.slow ?? [30, 300, 2_400][Math.floor(r() * 3)]!;
  const outs = r() < 0.5 ? [] : [0, 1].map(() => { const from = r() * END; return [from, from + 1_000 + r() * 70_000] as const; });
  const out = (c: number) => outs.find(([from, to]) => c >= from && c < to);

  const samples: ClockSample[] = [];
  let answered: ClockSample | undefined;
  let alarm = false;
  const ask = (at: number, tries: number) => {
    const got: ClockSample[] = [];
    let c = at;
    for (let i = 0; i < tries; i++) {
      if (out(c)) { c += 20; continue; }
      const there = 2 + r() ** 3 * slow;
      const back = 2 + r() ** 3 * slow;
      const phone = EPOCH + c + there + off(c + there);
      const s = clockSample(opts.coarse ? String(Math.floor(phone / 1000)) : (phone / 1000).toFixed(9), c, c + there + back)!;
      if ([samples.at(-1), answered].some((b) => b && !fit(b, s))) alarm = true;
      answered = s;
      got.push(s);
      c += there + back;
    }
    const best = narrowest(got);
    if (best) samples.push(best);
    return c;
  };
  let c = ask(0, 5);
  while (c < END) { c += samples.length ? 10_000 : 1_000; if (c < END) c = ask(c, 3); }
  ask(END + r() * 5_000, 3);

  const starts = [-1_000, ...Array.from({ length: Math.floor(r() * 3) }, () => r() * END)].toSorted((a, b) => a - b);
  const writes = Array.from({ length: 5 + Math.floor(r() * 80) }, () => r() * END).toSorted((a, b) => a - b);
  let [began, n, lost] = [NaN, 0, false];
  const truths: number[] = [];
  const lines: ReadLine[] = [];
  let arrivedLast = 0;
  // `t` counts the phone's own steady clock: the same oscillator, or (tOwnClock) one that is right.
  const t = (from: number, to: number) => to - from + (opts.tOwnClock ? 0 : drift(to) - drift(from));
  const late: number[] = [];
  for (const w of writes) {
    const start = starts.findLast((s) => s <= w)!;
    if (start !== began) { began = start; n = 0; lost = r() < 0.2; }
    n += 1;
    const lateBy = n === 1 ? r() * 3 : r() < 0.1 ? r() * 2_500 : r() * 5;
    const stamped = Math.max(w + lateBy, lines.length ? 0 : 0);
    let arrived = stamped + 3 + r() * 40 + (r() < 0.05 ? r() * 3_000 : 0);
    const gone = out(arrived);
    if (gone) arrived = gone[1] + 1_000 * r();
    arrivedLast = arrived = Math.max(arrived, arrivedLast);
    // Line 1 is lost (never read) in some starts.
    if (n === 1 && lost && r() < 0.5) continue;
    truths.push(w);
    late.push(lateBy);
    lines.push({ stamp: Number(((EPOCH + stamped + off(stamped)) / 1000).toFixed(6)) * 1000, arrived, line: { v: 1, n, t: Math.floor(t(start, w)), k: "tap", c: 1, b: "hear" } });
  }
  const spans = lineSpans(lines, samples);
  const wrong = spans.flatMap((s, i) => {
    const miss = s ? Math.max(s.from - truths[i]!, truths[i]! - s.to) : 0;
    return miss > TOLERANCE_MS ? [{ miss, width: s!.to - s!.from, truth: truths[i]!, at: s!, arrived: lines[i]!.arrived, setAt, firstLate: Math.min(...late) }] : [];
  });
  return { alarm, wrong, spans, samples, lines, truths, late, setAt };
}

if (process.argv[1]?.endsWith("worlds.ts")) {
  const count = Number(process.argv[2] ?? 20_000);
  const report = (name: string, opts: Parameters<typeof play>[1], judge = (seed: number) => play(seed, opts)) => {
    let [alarms, badWorlds, wrongLines, worst, timed, lines, widest, bigMiss] = [0, 0, 0, 0, 0, 0, 0, 0];
    let example: unknown;
    for (let k = 1; k <= count; k++) {
      const w = judge(k);
      if (w.alarm) { alarms += 1; if (opts?.set) continue; }
      lines += w.lines.length;
      timed += w.spans.filter(Boolean).length;
      widest = Math.max(widest, ...w.spans.map((s) => (s ? s.to - s.from : 0)));
      if (!w.wrong.length) continue;
      badWorlds += 1;
      wrongLines += w.wrong.length;
      const top = w.wrong.toSorted((a, b) => b.miss - a.miss)[0]!;
      if (top.miss > 500) bigMiss += 1;
      if (top.miss > worst) { worst = top.miss; example = { seed: k, ...top }; }
    }
    console.log(`${name}: ${count} worlds, ${alarms} "disturbed"; of the others ${badWorlds} with a wrong time (${wrongLines} of ${lines} lines, ${timed} timed), worst ${worst.toFixed(1)} ms, more than 0.5 s wrong in ${bigMiss}, widest span ${Math.round(widest)} ms`);
    if (example) console.log("   ", JSON.stringify(example));
  };
  report("calm", {});
  report("calm, answers in whole seconds", { coarse: true });
  report("calm, `t` by a clock that does not wander", { tOwnClock: true });
  if (process.argv[3] === "calm") process.exit(0);
  for (const by of [0.1, 0.2, 0.5, 1, 3]) for (const sign of [-1, 1]) {
    report(`set ${sign * by} s`, { set: sign * by * 1000 });
    report(`set ${sign * by} s, every answer quick`, { set: sign * by * 1000, slow: 60 });
  }
  report("set -1 s, whole seconds", { set: -1_000, coarse: true, slow: 60 });
  report("set -3 s, whole seconds", { set: -3_000, coarse: true, slow: 60 });
}
