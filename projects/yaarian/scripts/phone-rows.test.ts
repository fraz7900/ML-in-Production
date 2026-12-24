/** One table of cases for the verdict: the review findings and the older tests, each a change of a good run. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Verdict } from "./phone-fact.js";
import { phoneVerdict } from "./phone-verdict.js";
import { CLOCK, OFF, ON,drop, dumpsIn, evidence, find, good, readings, type Line, type Phone, type World } from "./phone-world.js";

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
  p.lines.filter((l) => l.b === "hear" && l.t > 100_000).forEach((l) => (l.t = at - 10_000));
  dumpsIn(p, at + 1000, 320_000, OFF);
});
/** A phase or tap line added to one phone. */
const add = (t: number, more: object, c = 1) => (_: World, one: Phone) => void one.lines.push({ t, k: "phase", c, why: null, ...more });
const dumps = (phone: 0 | 1, from: number, to: number, audio: Parameters<typeof dumpsIn>[3]) => (w: World) => dumpsIn(w.phones[phone]!, from, to, audio);
/** The second call rings and is accepted at `at` instead, so its microphone is on from then. */
const callAgain = (at: number) => (p: Phone) => {
  for (const l of p.lines) if (l.c === 2 && (l.p === "calling" || l.p === "ringing" || l.p === "connecting")) l.t = at;
  dumpsIn(p, at, 400_000, ON);
};
const ended = (phone: 0 | 1, over: object, c = 1) => (w: World) => void Object.assign(find(w.phones[phone]!, "ended", c), over);

const ROWS: Row[] = [
  { what: "a good run", expect: {} },
  { what: "250 s and the End line lost", change: (w, one) => { endAt(250)(w); one.lines.sort((a, b) => a.t - b.t).forEach((l, i) => (l.n = i + 1)); drop(one, (l) => l.b === "end"); }, expect: { 1: "UNKNOWN", 5: "UNKNOWN" } },
  { what: "250 s and no record of the phone that tapped", change: (w, one) => { endAt(250)(w); one.lines = []; one.dumps = []; }, expect: { 0: "UNKNOWN", 1: "UNKNOWN", 2: "UNKNOWN", 3: "UNKNOWN", 4: "UNKNOWN", 5: "UNKNOWN", 6: "UNKNOWN", 7: "UNKNOWN" } },
  { what: "the speaker on just before End", change: dumps(0, 314_000, 315_000, { speakerOff: "no" }), expect: { 4: "FAIL" } },
  { what: "no dump just before End", change: dumps(0, 309_400, 314_400, null), expect: { 4: "UNKNOWN" } },
  { what: "call mode again 9 s after End", change: dumps(0, 324_000, 325_000, { mode: "communication" }), expect: { 5: "FAIL" } },
  { what: "the microphone off just before the other phone's End", change: (_, __, two) => void two.lines.push({ ...readings(two).at(-1)!, t: 314_500, mic: false }), expect: { 3: "FAIL" } },
  { what: "47 readings and one after End", change: (_, __, two) => { readings(two).slice(0, 13).forEach((l) => (l.up = null)); two.lines.push({ ...readings(two).at(-1)!, t: 315_600 }); }, expect: { 2: "UNKNOWN" } },
  { what: "the energy unknown before the first tap", change: (_, one) => set(5, 20, () => ({ energy: null }))(one), expect: { 3: "UNKNOWN" } },
  { what: "the sound stops, one reading unknown", change: (_, one) => { set(228, 300, () => ({ energy: 227 }))(one); set(230, 230, () => ({ energy: null }))(one); }, expect: { 3: "UNKNOWN" } },
  { what: "the energy known at the start and the end only", change: (_, one) => set(15, 295, () => ({ energy: null }))(one), expect: { 3: "UNKNOWN" } },
  { what: "the sound stops 64 s before the last tap", change: (_, one) => { one.lines.filter((l) => l.b === "hear").at(-1)!.t = 299_000; set(227, 300, () => ({ energy: 226 }))(one); }, expect: { 3: "UNKNOWN" } },
  { what: "the other phone's connection lost just after End", change: ended(1, { why: "lost", t: 317_000 }), expect: {} },
  { what: "the other phone's connection lost long after End", change: ended(1, { why: "lost", t: 325_000 }), expect: { 1: "FAIL", 5: "FAIL" } },
  { what: "I hear after the last reading, the closing one has no energy (1561)", change: (_, one) => { one.lines.filter((l) => l.b === "hear").at(-1)!.t = 312_000; one.lines.push({ ...readings(one).at(-1)!, t: 316_500, energy: null }); }, expect: {} },
  { what: "another transport in the reading after the end", change: (_, one) => void one.lines.push({ ...readings(one).at(-1)!, t: 316_500, up: { proto: "udp", port: 1 }, energy: 0 }), expect: {} },
  { what: "a second End tap ends nothing", change: (_, one, two) => { find(one, "end").t = 308_600; two.lines.push({ t: 310_500, k: "tap", b: "end", c: 1 }); }, expect: { 1: "UNKNOWN", 5: "FAIL" } },
  { what: "one phone only (1112, 1310)", change: (w) => w.phones.pop(), expect: { 0: "UNKNOWN", 1: "UNKNOWN", 2: "UNKNOWN", 3: "UNKNOWN", 4: "UNKNOWN", 5: "UNKNOWN", 6: "UNKNOWN", 7: "UNKNOWN" } },
  { what: "the same record twice (1285)", change: (w, one) => (w.phones[1] = one), expect: { 0: "UNKNOWN", 5: "UNKNOWN", 6: "UNKNOWN" } },
  { what: "each phone has its own call numbers (1284)", change: (_, __, two) => { two.lines.forEach((l) => (l.c += 1)); two.calls = { main: 2, block: 3 }; }, expect: {} },
  { what: "no second call (1306)", change: both((p) => drop(p, (l) => l.c === 2)), expect: { 0: "UNKNOWN", 6: "UNKNOWN", 7: "UNKNOWN" } },
  { what: "the app started anew", change: (_, one) => one.lines.push({ t: 440_000, k: "phase", p: "ready", c: 3, why: null, n: 1 }), expect: { 0: "UNKNOWN" } },
  { what: "the screen stopped in the call (1290)", change: (_, one) => one.lines.push({ t: 100_100, k: "phase", p: "stopped", c: 1, why: "no_connection" }), expect: { 0: "UNKNOWN" } },
  { what: "connected twice", change: (_, one) => one.lines.push({ ...find(one, "connected"), t: 100_100 }), expect: { 1: "FAIL", 5: "UNKNOWN" } },
  { what: "the connection lost", change: (_, one) => (find(one, "ended").why = "lost"), expect: { 1: "FAIL", 5: "UNKNOWN" } },
  { what: "no end of the call", change: (_, one) => drop(one, (l) => l.p === "ended" && l.c === 1), expect: { 0: "UNKNOWN", 1: "UNKNOWN", 3: "UNKNOWN", 4: "UNKNOWN", 5: "UNKNOWN", 7: "UNKNOWN" } },
  { what: "End tapped at 200 s", change: endAt(200), expect: { 1: "UNKNOWN", 2: "UNKNOWN" } },
  { what: "299 s on both phones: nobody reached 300 (1287)", change: endAt(299), expect: { 1: "UNKNOWN" } },
  { what: "the time to end the call does not count (1312)", change: (w, one, two) => { endAt(296)(w); [one, two].forEach((p) => (find(p, "ended").t = 312_000)); }, expect: { 1: "UNKNOWN", 5: "FAIL" } },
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
  { what: "four lines lost", change: (_, one) => one.lines.sort((a, b) => a.t - b.t).forEach((l, i) => (l.n = i < 30 ? i + 1 : i + 5)), expect: { 0: "UNKNOWN" } },
  { what: "lines of the second call lost", change: (_, one) => { const at = one.lines.sort((a, b) => a.t - b.t).findIndex((l) => l.c === 2) + 1; one.lines.forEach((l, i) => (l.n = i < at ? i + 1 : i + 5)); }, expect: { 0: "UNKNOWN" } },
  { what: "a second ended line says lost", change: add(321_000, { p: "ended", why: "lost" }), expect: { 1: "FAIL", 5: "UNKNOWN" } },
  { what: "ended twice", change: add(321_000, { p: "ended", why: "remote" }), expect: { 1: "UNKNOWN", 5: "UNKNOWN" } },
  { what: "the call ended as refused", change: ended(0, { why: "refused" }), expect: { 1: "FAIL", 5: "UNKNOWN" } },
  { what: "the call ended as missed", change: ended(1, { why: "missed" }), expect: { 1: "FAIL", 5: "UNKNOWN" } },
  { what: "250 s and nobody tapped End", change: (w) => { endAt(250)(w); w.phones.forEach((p) => drop(p, (l) => l.b === "end")); }, expect: { 1: "FAIL", 5: "UNKNOWN" } },
  { what: "the last I hear after the call", change: (_, one) => (one.lines.find((l) => l.b === "hear" && l.t > 100_000)!.t = 321_000), expect: { 3: "UNKNOWN" } },
  { what: "the last I hear long before the end", change: (_, one) => (one.lines.find((l) => l.b === "hear" && l.t > 100_000)!.t = 250_000), expect: { 3: "UNKNOWN" } },
  { what: "the first I hear after a minute", change: (_, one) => (find(one, "hear").t = 75_000), expect: { 3: "UNKNOWN" } },
  { what: "no sound yet at the first tap", change: (_, one) => set(5, 20, () => ({ energy: 0 }))(one), expect: { 3: "UNKNOWN" } },
  { what: "the energy never changes", change: (_, one) => set(5, 300, () => ({ energy: 3 }))(one), expect: { 3: "FAIL" } },
  { what: "the energy not known", change: (_, one) => set(5, 300, () => ({ energy: null }))(one), expect: { 3: "UNKNOWN" } },
  { what: "the energy stops being known", change: (_, one) => set(155, 300, () => ({ energy: null }))(one), expect: { 3: "UNKNOWN" } },
  { what: "the energy falls", change: (_, one) => set(150, 150, () => ({ energy: 1 }))(one), expect: { 3: "UNKNOWN" } },
  { what: "another port", change: (_, one) => set(40, 40, () => ({ up: { proto: "tcp", port: 443 } }))(one), expect: { 2: "FAIL" } },
  { what: "a hole in the readings", change: (_, one) => drop(one, (l) => l.k === "reading" && l.t > 100_000 && l.t < 120_000), expect: { 3: "UNKNOWN" } },
  { what: "the readings stop early", change: (_, one) => drop(one, (l) => l.k === "reading" && l.c === 1 && l.t > 290_000), expect: { 3: "UNKNOWN" } },
  { what: "one null and a late timer: the half second of slack", change: (_, one) => { set(100, 100, () => ({ bytesUp: null }))(one); readings(one)[20]!.t += 300; }, expect: {} },
  // Rules 4 to 7.
  { what: "off just after the tap says nothing about the call", change: dumps(1, 315_500, 316_000, OFF), expect: {} },
  { what: "End tapped before any dump of the call", change: (_, one) => (find(one, "end").t = 12_000), expect: { 1: "UNKNOWN", 2: "UNKNOWN", 3: "UNKNOWN", 4: "UNKNOWN", 5: "FAIL" } },
  { what: "End tapped after both calls were over (1111)", change: (w) => w.phones.forEach((p) => { find(p, "ended").t = 312_000; dumpsIn(p, 312_000, 317_000, OFF); }), expect: { 5: "UNKNOWN" } },
  { what: "End tapped just after the call was over (1111)", change: (w) => { ended(0, { t: 314_800 })(w); dumpsIn(w.phones[0]!, 314_800, 317_000, OFF); }, expect: { 5: "UNKNOWN" } },
  { what: "one slow dump around the limit (1117)", change: (_, __, two) => { dumpsIn(two, 316_000, 320_000, null); two.dumps = [...two.dumps, { from: CLOCK + 315_900, to: CLOCK + 320_100, audio: ON }].sort((a, b) => a.from - b.from); }, expect: { 5: "UNKNOWN" } },
  { what: "a second End tap does not move the release limit (1119)", change: (w, _, two) => { two.lines.push({ t: 315_900, k: "tap", b: "end", c: 1 }); dumpsIn(w.phones[0]!, 316_000, 321_500, ON); }, expect: { 5: "FAIL", 7: "FAIL" } },
  { what: "no dump in the 10 s before Block", change: dumps(0, 420_000, 430_000, null), expect: { 6: "UNKNOWN" } },
  { what: "the speaker on", change: dumps(0, 100_000, 101_000, { speakerOff: "no" }), expect: { 4: "FAIL" } },
  { what: "no recording during the call", change: dumps(0, 100_000, 101_000, { recording: "no" }), expect: { 4: "FAIL" } },
  { what: "another mode during the call", change: dumps(0, 100_000, 101_000, { mode: "other" }), expect: { 4: "FAIL" } },
  { what: "a dump not understood", change: dumps(0, 100_000, 101_500, { mode: "unknown" }), expect: { 4: "UNKNOWN" } },
  { what: "no dumps for 6 s", change: dumps(0, 100_000, 106_000, null), expect: { 4: "UNKNOWN" } },
  // On past 5 s after the call is also on outside the calls (D-460).
  { what: "released too late", change: dumps(1, 316_000, 321_500, ON), expect: { 5: "FAIL", 7: "FAIL" } },
  { what: "call mode still on after End", change: dumps(0, 316_000, 326_000, { recording: "no", mode: "communication" }), expect: { 5: "FAIL", 7: "PASS" } },
  { what: "on again after the release", change: dumps(1, 322_000, 323_000, ON), expect: { 5: "FAIL", 7: "FAIL" } },
  { what: "on again, then a hole (1115)", change: (w) => w.phones.forEach((p) => { dumpsIn(p, 317_500, 319_500, ON); dumpsIn(p, 319_500, 325_000, null); }), expect: { 5: "FAIL" } },
  { what: "off, then no dump", change: dumps(1, 317_500, 321_000, null), expect: { 5: "UNKNOWN" } },
  { what: "not understood after the release", change: dumps(0, 318_000, 319_000, { recording: "unknown" }), expect: { 5: "UNKNOWN" } },
  { what: "no recording but another mode is not released", change: dumps(0, 316_000, 321_000, { recording: "no", mode: "other" }), expect: { 5: "UNKNOWN" } },
  { what: "ended 6 s after the tap", change: ended(1, { t: 321_500 }), expect: { 5: "FAIL" } },
  { what: "a slow delivery of the lines (1308)", change: (w) => (w.error = 3000), expect: { 3: "UNKNOWN", 4: "UNKNOWN", 5: "UNKNOWN", 6: "UNKNOWN", 7: "UNKNOWN" } },
  { what: "a late release behind missing dumps before the tap (1313)", change: (w) => { dumpsIn(w.phones[0]!, 420_000, 430_000, null); dumpsIn(w.phones[0]!, 431_000, 438_000, ON); }, expect: { 6: "FAIL", 7: "FAIL" } },
  { what: "no End tap", change: both((p) => drop(p, (l) => l.b === "end")), expect: { 5: "UNKNOWN" } },
  { what: "an End tap after ended, same millisecond (1307)", change: (_, one) => { drop(one, (l) => l.b === "end"); one.lines.push({ t: 316_000, k: "tap", b: "end", c: 1 }); }, expect: { 5: "UNKNOWN" } },
  { what: "both phones tap End (1286)", change: (_, __, two) => two.lines.push({ t: 315_100, k: "tap", b: "end", c: 1 }), expect: { 5: "UNKNOWN" } },
  { what: "the one that tapped says remote (1286)", change: ended(0, { why: "remote" }), expect: { 5: "UNKNOWN" } },
  { what: "over on the other phone before the tap", change: (w) => { ended(1, { t: 308_000 })(w); dumpsIn(w.phones[1]!, 308_000, 320_000, OFF); }, expect: { 5: "FAIL" } }, // F-T-039-1824
  { what: "Block on a microphone long off (1281)", change: both((p) => dumpsIn(p, 404_000, 440_000, OFF)), expect: { 6: "UNKNOWN" } },
  { what: "the second call lost before Block", change: both((p) => { Object.assign(find(p, "ended", 2), { t: 410_000, why: "lost" }); dumpsIn(p, 410_000, 431_000, OFF); }), expect: { 6: "UNKNOWN" } },
  { what: "ringing after connected in the second call", change: add(410_000, { p: "ringing" }, 2), expect: { 6: "UNKNOWN" } },
  { what: "an early Block tap, before the call, is ignored", change: add(390_000, { k: "tap", b: "block", why: undefined }, 2), expect: {} },
  { what: "the second call never connected", change: (_, __, two) => drop(two, (l) => l.p === "connected" && l.c === 2), expect: { 0: "UNKNOWN", 6: "UNKNOWN" } },
  { what: "call again 9 s after End (1289)", change: both(callAgain(324_000)), expect: { 0: "PASS", 5: "UNKNOWN", 7: "UNKNOWN" } },
  { what: "the next call 12 s after End is not the microphone left on", change: both(callAgain(328_000)), expect: {} },
  { what: "the microphone on 10 s after", change: dumps(1, 326_500, 329_000, { recording: "yes" }), expect: { 5: "PASS", 7: "FAIL" } },
  { what: "no dump 10 s after Block", change: dumps(0, 440_000, 450_000, null), expect: { 7: "UNKNOWN" } },
  { what: "a dump 10 s after not understood", change: dumps(0, 325_000, 333_000, { recording: "unknown" }), expect: { 7: "UNKNOWN" } },
  { what: "ten seconds count from ended, not from the tap (1309)", change: (w) => { ended(0, { t: 319_000 })(w); dumpsIn(w.phones[0]!, 327_000, 335_000, null); }, expect: { 7: "UNKNOWN" } },
  { what: "the server still had the call", change: (w) => (w.server.mainEnded = false), expect: { 5: "FAIL" } },
  { what: "a new call allowed after Block", change: (w) => (w.server.newCallRefused = false), expect: { 6: "FAIL" } },
  { what: "the server not asked after Block", change: (w) => delete w.server.newCallRefused, expect: { 6: "UNKNOWN" } },
  { what: "FAIL beats UNKNOWN", change: (w) => { delete w.server.mainEnded; w.server.newCallRefused = false; }, expect: { 5: "UNKNOWN", 6: "FAIL" } },
  { what: "no phone at all", change: (w) => (w.phones = []), expect: { 0: "UNKNOWN", 1: "UNKNOWN", 2: "UNKNOWN", 3: "UNKNOWN", 4: "UNKNOWN", 5: "UNKNOWN", 6: "UNKNOWN", 7: "UNKNOWN" } },
];

const verdicts = (world: World) => phoneVerdict(evidence(world)).rules;
const notPass = (world: World) => Object.fromEntries(verdicts(world).filter((r) => r.verdict !== "PASS").map((r) => [r.rule, r.verdict]));

describe("the table of cases", () => {
  for (const { what, change, expect } of ROWS) {
    it(what, () => {
      const world = good();
      change?.(world, world.phones[0]!, world.phones[1]!);
      const wanted = Object.fromEntries(Object.entries(expect).filter(([, verdict]) => verdict !== "PASS"));
      assert.deepEqual(notPass(world), wanted,verdicts(world).filter((r) => r.verdict !== "PASS").map((r) => r.sentence).join("\n"));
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
  lessKnown("wider spans never help", (world, seed) => {
    world.error += seed * 700;
    world.phones.forEach((p) => (p.dumps = p.dumps.map((d) => ({ ...d, from: d.from - seed * 300, to: d.to + seed * 300 }))));
  });
  lessKnown("a value that is not known never helps", (world, seed) => world.phones.forEach((p, i) => {
    const field = ["bytesUp", "bytesDown", "energy", "mic", "up"][seed - 1]!;
    readings(p).filter((_, k) => (k + i) % (seed + 1) === 0).forEach((l) => (l[field] = null));
    const key = (["recording", "mode", "speakerOff"] as const)[seed % 3]!;
    p.dumps = p.dumps.map((d, k) => (k % (seed * 7) === i ? { ...d, audio: { ...d.audio, [key]: "unknown" } } : d));
  }));

  it("the sentences say in how many dumps, and what to do after a FAIL", () => {
    const world = good();
    assert.match(verdicts(world)[4]!.sentence, /in \d+ dumps, at most [\d.]+ s apart.*whole phone's/);
    assert.match(verdicts(world)[2]!.sentence, /60 readings up.*60 readings up/);
    world.server.newCallRefused = false;
    assert.match(verdicts(world)[6]!.sentence, /after Block the server still allowed a new call\. Send this result; do not repeat yet$/);
  });
});
