// T-039 S4.4d1, round 2. Each test says what should be true; all but the controls are red on 44544cf3.
// Run: projects/yaarian/node_modules/.bin/tsx --test data/s4-4d1-opus-r2/repro.test.ts
import assert from "node:assert/strict";
import { it } from "node:test";

import { at, build, judge, OFF, paint, plain, show, sort, type P, type Plan, type W } from "./world.js";

const make = (plan: Partial<Plan> = {}, change: (w: W) => void = () => {}) => { const w = build({ ...plain(), ...plan }); change(w); return judge(w); };
const is = (r: ReturnType<typeof judge>, v: string) => assert.equal(r.verdict, v, show(r));
const not = (r: ReturnType<typeof judge>, v: string) => assert.notEqual(r.verdict, v, r.verdict === "PASS" ? r.rules.map((x) => `[${x.rule} ${x.sentence}]`).join(" ") : show(r));
const rd = (p: P, c: number) => p.lines.filter((l) => l.k === "reading" && l.c === c);
const one = (w: W, counting: number, silent: number) => { w.proof = "tone-peer"; w.phones = [w.phones[0]!]; w.peer = { counting, silent }; };

it("control: two phones", () => is(make(), "PASS"));
it("control: one phone and the tone peer", () => is(make({}, (w) => one(w, 0.2, 0.01)), "PASS"));

it("1281: the microphone was off for 26 s before Block, so Block released nothing", () =>
  not(make({}, (w) => w.phones.forEach((p) => paint(p, 404_000, 430_000, OFF))), "PASS"));
it("1281b: the app itself says mic:false in every reading of the second call", () =>
  not(make({}, (w) => w.phones.forEach((p) => rd(p, 2).forEach((r) => { r.mic = false; }))), "PASS"));

it("1282: 'I hear' 3 s after connected is in the first minute", () => is(make({ hearFirst: [13_000, 30_000] }), "PASS"));
it("1282b: sound from second 6 on, 'I hear' at 7.5 s, the reading at 10 s shows it: not a FAIL", () =>
  not(make({ hearFirst: [17_500, 30_000] }, (w) => { rd(w.phones[0]!, 1)[0]!.energy = 0; }), "FAIL"));

it("1283: one reading with null among 62", () =>
  is(make({}, (w) => { Object.assign(rd(w.phones[0]!, 1)[20]!, { up: null, down: null, bytesUp: null, bytesDown: null, energy: null }); }), "PASS"));
it("1283b: the last reading, written after the end, is null", () => is(make({ lastNull: true }), "PASS"));

it("1285: the record of phone 1 given for both phones", () => not(make({}, (w) => { w.phones = [w.phones[0]!, w.phones[0]!]; }), "PASS"));
it("1286: End on the other phone ended call 2 just before the Block tap here", () =>
  not(make({ ended: [[20, 300], [300, -200]], release: [[200, 500], [600, 100]] }, (w) => {
    const [a, b] = w.phones as [P, P];
    a.lines.find((l) => l.p === "ended" && l.c === 2)!.why = "remote";
    b.lines.find((l) => l.p === "ended" && l.c === 2)!.why = "local";
    b.lines.push({ t: at(b, 429_800), k: "tap", b: "end", c: 2 }); sort(b);
  }), "PASS"));
it("1287: 298.1 s on the only phone, nobody joined later", () =>
  not(make({ con1: [10_000, 10_000], end: 308_100, hearLast: [290_000, 290_000] }, (w) => one(w, 0.2, 0.01)), "PASS"));
it("1288: the peer heard next to nothing", () => not(make({}, (w) => one(w, 0.000001, 0)), "PASS"));
it("1289: Call again tapped at once, microphone on for the NEXT call 8 s after End: not a FAIL of End", () =>
  not(make({ con2: [329_000, 329_200], block: 360_000 }), "FAIL"));
it("1290: the phone says 'stopped' in the middle of the 5 minutes", () =>
  not(make({}, (w) => { const p = w.phones[0]!; p.lines.push({ t: at(p, 100_000), k: "phase", p: "stopped", c: 1, why: "no_connection" }); sort(p); }), "PASS"));
