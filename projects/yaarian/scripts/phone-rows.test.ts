/** One table of cases for the verdict: the review findings and the older tests, each a change of a good run. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Verdict } from "./phone-fact.js";
import { callRules } from "./phone-rules-call.js";
import { drop, evidence, find, good, readings, type Line, type Phone, type World } from "./phone-world.js";

interface Row {
  what: string;
  change?: (world: World, one: Phone, two: Phone) => void;
  /** Only the rules that are not PASS. */
  expect: Partial<Record<number, Verdict>>;
}

const both = (change: (phone: Phone) => void) => (world: World) => world.phones.forEach(change);
const set = (from: number, to: number, value: (l: Line) => object) => (phone: Phone) =>
  readings(phone).filter((l) => (l.s as number) >= from && (l.s as number) <= to).forEach((l) => Object.assign(l, value(l)));
/** Call 1 with End tapped at second `s` of it, everything after it moved along. */
const endAt = (s: number) => both((p) => {
  const at = 10_000 + s * 1000;
  drop(p, (l) => l.c === 1 && l.k === "reading" && l.t > at);
  if (p.calls.main === 1 && find(p, "end")) find(p, "end").t = at;
  find(p, "ended").t = at + 1000;
  find(p, "hear").t = 20_000;
  p.lines.filter((l) => l.b === "hear" && l.t > 100_000).forEach((l) => (l.t = at - 10_000));
});

const ROWS: Row[] = [
  { what: "a good run", expect: {} },
  { what: "one phone only (1112, 1310)", change: (w) => w.phones.pop(), expect: { 0: "UNKNOWN", 1: "UNKNOWN", 2: "UNKNOWN", 3: "UNKNOWN" } },
  { what: "the same record twice (1285)", change: (w, one) => (w.phones[1] = one), expect: { 0: "UNKNOWN" } },
  { what: "each phone has its own call numbers (1284)", change: (_, __, two) => { two.lines.forEach((l) => (l.c += 1)); two.calls = { main: 2, block: 3 }; }, expect: {} },
  { what: "no second call (1306)", change: both((p) => drop(p, (l) => l.c === 2)), expect: { 0: "UNKNOWN" } },
  { what: "the app started anew", change: (_, one) => one.lines.push({ t: 440_000, k: "phase", p: "ready", c: 3, why: null, n: 1 }), expect: { 0: "UNKNOWN" } },
  { what: "the screen stopped in the call (1290)", change: (_, one) => one.lines.push({ t: 100_100, k: "phase", p: "stopped", c: 1, why: "no_connection" }), expect: { 0: "UNKNOWN" } },
  { what: "connected twice", change: (_, one) => one.lines.push({ ...find(one, "connected"), t: 100_100 }), expect: { 1: "FAIL" } },
  { what: "the connection lost", change: (_, one) => (find(one, "ended").why = "lost"), expect: { 1: "FAIL" } },
  { what: "no end of the call", change: (_, one) => drop(one, (l) => l.p === "ended" && l.c === 1), expect: { 0: "UNKNOWN", 1: "UNKNOWN", 3: "UNKNOWN" } },
  { what: "End tapped at 200 s", change: endAt(200), expect: { 1: "UNKNOWN", 2: "UNKNOWN" } },
  { what: "299 s on both phones: nobody reached 300 (1287)", change: endAt(299), expect: { 1: "UNKNOWN" } },
  { what: "the time to end the call does not count (1312)", change: (w, one, two) => { endAt(296)(w); [one, two].forEach((p) => (find(p, "ended").t = 312_000)); }, expect: { 1: "UNKNOWN" } },
  { what: "one udp reading", change: (_, one) => set(100, 100, () => ({ up: { proto: "udp", port: 17_881 } }))(one), expect: { 2: "FAIL" } },
  { what: "47 known readings", change: (_, one) => set(5, 65, () => ({ down: null }))(one), expect: { 2: "UNKNOWN" } },
  { what: "48 known readings", change: (_, one) => set(10, 65, () => ({ down: null }))(one), expect: {} },
  { what: "one timer late does not lose a reading (1311)", change: (_, one) => { set(10, 65, () => ({ up: null }))(one); readings(one)[20]!.t += 3000; }, expect: {} },
  { what: "no bytes in the first 15 s (1304)", change: (_, one) => set(5, 15, () => ({ bytesUp: 0 }))(one), expect: { 3: "UNKNOWN" } },
  { what: "equal counts 15 s apart", change: (_, one) => set(100, 115, () => ({ bytesDown: 10_000 }))(one), expect: { 3: "FAIL" } },
  { what: "a count falls just before End (1305)", change: (_, one) => set(300, 300, () => ({ bytesDown: 1 }))(one), expect: { 3: "UNKNOWN" } },
  { what: "a stall of 14.1 s is not called one (1315)", change: (_, one) => { set(105, 115, () => ({ bytesDown: 10_500 }))(one); readings(one)[22]!.t -= 900; }, expect: { 3: "UNKNOWN" } },
  { what: "one null reading is bridged (1283)", change: (_, one) => set(100, 100, () => ({ bytesUp: null, bytesDown: null, up: null, down: null }))(one), expect: {} },
  { what: "a reading written after the end does not count (1283)", change: (_, one) => one.lines.push({ ...readings(one).at(-1)!, t: 316_500, bytesUp: null, mic: false }), expect: {} },
  { what: "an I hear tap in the first seconds (1282)", change: both((p) => (find(p, "hear").t = find(p, "connected").t + 100)), expect: {} },
  { what: "further taps without sound spoil nothing (1282)", change: (_, one) => { set(5, 5, () => ({ energy: 0 }))(one); one.lines.push({ t: 12_000, k: "tap", b: "hear", c: 1 }); }, expect: {} },
  { what: "no I hear tap in the last minute", change: (_, one) => drop(one, (l) => l.b === "hear" && l.t > 100_000), expect: { 3: "UNKNOWN" } },
  { what: "the sound stands still for the last minutes (1292)", change: (_, one) => set(10, 300, () => ({ energy: 10 }))(one), expect: { 3: "UNKNOWN" } },
  { what: "bytes arrive, but silence", change: (_, one) => set(5, 300, () => ({ energy: 0 }))(one), expect: { 3: "FAIL" } },
  { what: "the app says its microphone is off", change: (_, one) => set(100, 100, () => ({ mic: false }))(one), expect: { 3: "FAIL" } },
  { what: "the same in the second call (1281)", change: (_, one) => readings(one, 2).forEach((l) => (l.mic = false)), expect: { 3: "FAIL" } },
  { what: "the microphone not known", change: (_, one) => set(100, 100, () => ({ mic: null }))(one), expect: { 3: "UNKNOWN" } },
];

const verdicts = (world: World) => callRules(evidence(world));
const notPass = (world: World) => Object.fromEntries(verdicts(world).filter((r) => r.verdict !== "PASS").map((r) => [r.rule, r.verdict]));

describe("the table of cases", () => {
  for (const { what, change, expect } of ROWS) {
    it(what, () => {
      const world = good();
      change?.(world, world.phones[0]!, world.phones[1]!);
      assert.deepEqual(notPass(world), expect, verdicts(world).filter((r) => r.verdict !== "PASS").map((r) => r.sentence).join("\n"));
    });
  }
});

describe("the three properties", () => {
  it("a healthy run with real jitter is PASS", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const world = good(seed);
      assert.deepEqual(notPass(world), {}, `seed ${seed}: ${verdicts(world).map((r) => r.sentence).join("\n")}`);
    }
  });

  /** Never towards PASS, and never from UNKNOWN to FAIL, when less is known about the same run. */
  const lessKnown = (name: string, blur: (world: World, seed: number) => void) => it(name, () => {
    for (const { what, change } of ROWS) {
      for (let seed = 1; seed <= 5; seed++) {
        const build = () => { const world = good(); change?.(world, world.phones[0]!, world.phones[1]!); return world; };
        const [before, after] = [build(), build()];
        blur(after, seed);
        const was = verdicts(before);
        verdicts(after).forEach((rule, i) => {
          if (rule.verdict !== "UNKNOWN") assert.equal(rule.verdict, was[i]!.verdict, `${what}, seed ${seed}, rule ${i}: ${rule.sentence}`);
        });
      }
    }
  });
  lessKnown("wider spans never help", (world, seed) => (world.error = seed * 700));
  lessKnown("a value that is not known never helps", (world, seed) => world.phones.forEach((p, i) => {
    const field = ["bytesUp", "bytesDown", "energy", "mic", "up"][seed - 1]!;
    readings(p).filter((_, k) => (k + i) % (seed + 1) === 0).forEach((l) => (l[field] = null));
  }));
});
