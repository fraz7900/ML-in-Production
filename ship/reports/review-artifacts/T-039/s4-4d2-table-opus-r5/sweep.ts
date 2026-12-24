/**
 * Round 5, rule 7. Runs in the app's line order (records.ts of round 3) whose looks answer for ONE random moment inside
 * them. Good: up to 3 lines lost in each call, unanswered rings, End and Block on either phone, slow looks: never FAIL.
 * Bad: the same with the microphone on for 4 to 9 s outside every call: never passed or untold.
 * From projects/yaarian: node --import tsx ../../data/s4-4d2-table-opus-r5/sweep.ts
 */
import { evidenceOf, showRecord } from "../../projects/yaarian/scripts/phone-show.js";
import { phoneVerdict } from "../../projects/yaarian/scripts/phone-verdict.js";
import { CLOCK, OFF, ON, drop, find, random, type Line } from "../../projects/yaarian/scripts/phone-world.js";
import { phase, recordOf, run, tap, type Run } from "./records.js";

type Window = [from: number, to: number];
const at = (r: Run, i: number, p: string, c: number) => r.phones[i]!.lines.find((l) => l.p === p && l.c === c)?.t;
const callNumbers = (r: Run) => [r.phones[0].calls.main, r.phones[0].calls.block];

const ring = (r: Run, where: "first" | "between" | "last", next: () => number) => {
  const [c, t] = where === "first" ? [1, 17_000] : where === "between" ? [2, 361_500] : [3, 429_000];
  const why = ["missed", "refused", "remote"][Math.floor(next() * 3)]!;
  for (const [i, p] of r.phones.entries()) {
    p.lines = p.lines.map((l) => (typeof l.c === "number" && l.c >= c ? { ...l, c: l.c + 1 } : l)) as Line[];
    p.lines.push(phase(t + i * 300, i ? "ringing" : "calling", c), phase(t + 5_000 + i * 200, "ended", c, why));
    p.calls = where === "first" ? { main: 2, block: 3 } : where === "between" ? { main: 1, block: 3 } : p.calls;
  }
};
/** Who taps: 0 as made (End on 1, Block on 2), 1 the phones changed, 2 both on phone 1. */
const tappers = (r: Run, how: number) => {
  if (how === 1) r.phones.reverse();
  if (how === 2) {
    const [one, two] = r.phones;
    const c = one.calls.block;
    drop(two, (l) => l.b === "block" || l.p === "blocked");
    find(two, "ended", c).why = "remote";
    one.lines.push(tap(find(one, "ended", c).t - 40, "block", c));
    find(one, "ended", c).why = "local";
  }
};
/** The looks, each true for one moment of it; the microphone 0 to 2 s after "connecting" until 0.1 to 3 s after "ended". */
const look = (r: Run, i: number, next: () => number, ms: Window, extra?: Window) => {
  const p = r.phones[i]!;
  const on: Window[] = callNumbers(r).map((c) => [at(r, i, "connecting", c)! + next() * 2_000, at(r, i, "ended", c)! + 100 + next() * 2_900]);
  p.dumps = [];
  for (let t = 300; t < 445_000;) {
    const to = t + ms[0] + Math.round(next() * (ms[1] - ms[0]));
    const moment = t + next() * (to - t);
    const isOn = [...on, ...(extra ? [extra] : [])].some(([a, b]) => moment >= a && moment < b);
    p.dumps.push({ from: CLOCK + t, to: CLOCK + to, audio: isOn ? ON : OFF });
    t = to + 200;
  }
};
const lose = (next: () => number, many: number, calls: number[], lost: string[]) => (record: any) => {
  for (const [i, p] of record.phones.entries()) for (const c of calls) {
    const own = p.lines.filter((e: any) => e.line.c === c);
    const phases = own.filter((e: any) => e.line.k === "phase" || e.line.b === "accept");
    const from = next() < 0.75 ? phases : own;
    const start = Math.floor(next() * from.length);
    const gone = next() < 0.5 ? from.slice(start, start + many) : [...from].sort(() => next() - 0.5).slice(0, many);
    lost.push(...gone.map((e: any) => `${i + 1}/${e.line.c}:${e.line.p ?? e.line.b ?? "reading"}`));
    p.lines = p.lines.filter((e: any) => !gone.includes(e));
  }
};

const SEEDS = Number(process.argv[2] ?? 600);
const RINGS = [null, "first", "between", "last"] as const;
for (const bad of [false, true]) for (const many of [0, 1, 2, 3]) for (const ms of [[250, 700], [1_000, 1_900], [2_000, 3_500]] as Window[]) {
  const tally: Record<string, number> = {};
  const examples = new Map<string, string>();
  for (let seed = 1; seed <= SEEDS; seed++) {
    const next = random(seed * 613 + many * 17 + ms[0]);
    for (let k = 0; k < 5; k++) next();
    const where = RINGS[seed % 4]!;
    const lost: string[] = [];
    let clear = 1;
    const made = run(seed, (r) => {
      if (where) ring(r, where, next);
      tappers(r, seed % 3);
      const guilty = Math.floor(next() * 2);
      for (const i of [0, 1]) {
        const p = r.phones[i]!;
        const [c1, c2] = callNumbers(r) as [number, number];
        const free: Window[] = [[500, at(r, i, "connecting", c1)! - 300], [at(r, i, "ended", c1)! + 5_400, at(r, i, "connecting", c2)! - 300], [at(r, i, "ended", c2)! + 5_400, 444_000]];
        const [a, b] = free[Math.floor(next() * 3)]!;
        const wide = 4_000 + next() * 5_000;
        const start = a + next() * Math.max(0, b - a - wide);
        const extra: Window | undefined = bad && i === guilty ? [start, Math.min(b, start + wide)] : undefined;
        look(r, i, next, ms, extra);
        if (extra) clear = p.dumps.filter((d) => d.from - CLOCK >= extra[0] && d.to - CLOCK <= extra[1]).length;
      }
    }, ms);
    if (bad && clear === 0) continue;
    const record = JSON.parse(recordOf(made, many ? lose(next, many, callNumbers(made), lost) : undefined));
    const rule = phoneVerdict(evidenceOf(record)).rules[7]!;
    const marked = showRecord(JSON.stringify(record)).some((l) => l.startsWith("!! rule 7"));
    const outside = rule.open.filter((o) => /outside the calls|only during/.test(o)).map((o) => (o.includes("outside") ? "on outside" : "not clear"));
    const key = `${rule.verdict}${marked === (rule.verdict !== "PASS") ? "" : " NOT MARKED"} [${[...new Set(outside)].join("+") || (rule.verdict === "PASS" ? "" : "10 s look only")}]`;
    tally[key] = (tally[key] ?? 0) + 1;
    if (!examples.has(key)) examples.set(key, `seed ${seed}, ring ${where}, lost ${lost.join(" ") || "none"}: ${rule.open.map((o) => o.split("; next")[0]).join(" | ")}`);
  }
  console.log(`${bad ? "BAD " : "GOOD"} lost ${many} in each call, looks ${ms.join("-")} ms: ${Object.entries(tally).map(([k, n]) => `${k} x${n}`).join(", ")}`);
  for (const [key, text] of examples) if (bad ? !key.startsWith("FAIL") : key.startsWith("FAIL") || many === 0 && !key.startsWith("PASS")) console.log(`     ${key}: ${text.slice(0, 330)}`);
}
