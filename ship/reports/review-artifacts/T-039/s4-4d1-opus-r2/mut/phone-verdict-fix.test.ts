import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CLOCK, OFF, ON, drop, dumpsIn, good, judge, phaseOf, readings, type World } from "./phone-verdict-world.js";

type Expected = "PASS" | "FAIL" | "UNKNOWN";
const both = (w: World, change: (p: World["phones"][number]) => void) => w.phones.forEach(change);
const hears = (w: World) => w.phones.flatMap((p) => p.lines.filter((l) => l.b === "hear"));
/** Proof A: the phone alone, and what the tone peer heard from it. */
const peer = (w: World, counting: number | null, silent: number | null) => {
  w.proof = "tone-peer";
  w.phones = [w.phones[0]!];
  w.peer = { counting, silent };
};
/** Call 1 ends after `seconds` on both phones; `tap`: End was tapped a second before. */
const short = (w: World, seconds: number, tap: boolean) =>
  both(w, (p) => {
    const end = 10_000 + seconds * 1000;
    phaseOf(p, "ended", 1).t = end;
    drop(p, (l) => l.k === "reading" && l.t >= end);
    for (const l of p.lines.filter((x) => x.b === "hear" && x.t > 30_000)) l.t = end - 30_000;
    const at = p.lines.find((l) => l.b === "end");
    if (at) at.t = end - 1000;
    if (!tap) drop(p, (l) => l.b === "end");
    dumpsIn(p, end + 100, 318_000, OFF);
  });

// [finding or rule, the rule that must say it, the change, its verdict]
const CASES: Array<[string, number, (w: World) => void, Expected]> = [
  ["1111: Block after the second call was lost", 6, (w) => both(w, (p) => { Object.assign(phaseOf(p, "ended", 2), { t: 410_000, why: "lost" }); dumpsIn(p, 410_000, 431_000, OFF); }), "UNKNOWN"],
  ["1111: End after the call had ended", 5, (w) => both(w, (p) => { phaseOf(p, "ended", 1).t = 312_000; dumpsIn(p, 312_000, 317_000, OFF); }), "UNKNOWN"],
  ["1111: over on the other phone before the tap", 5, (w) => { phaseOf(w.phones[1]!, "ended", 1).t = 313_000; dumpsIn(w.phones[1]!, 313_000, 317_000, OFF); }, "UNKNOWN"],
  ["1111: ended as missed", 5, (w) => { phaseOf(w.phones[1]!, "ended", 1).why = "missed"; }, "UNKNOWN"],
  ["1112: the second phone is missing", 0, (w) => { w.phones = [w.phones[0]!]; }, "UNKNOWN"],
  ["1112: two phones in a tone peer run", 0, (w) => { w.proof = "tone-peer"; w.peer = { counting: 0.2, silent: 0.01 }; }, "UNKNOWN"],
  ["1112: one phone and the tone peer", 3, (w) => peer(w, 0.2, 0.01), "PASS"],
  ["1112: the peer heard nothing said", 3, (w) => { peer(w, 0.2, 0.01); delete w.peer; }, "UNKNOWN"],
  ["1112: the peer has no silent level", 3, (w) => peer(w, 0.2, null), "UNKNOWN"],
  ["1112: counting not clearly louder", 3, (w) => peer(w, 0.19, 0.1), "FAIL"],
  ["1112: a silent phone fails proof A", 3, (w) => peer(w, 0, 0), "FAIL"],
  ["1113: connected a second time", 1, (w) => { w.phones[0]!.lines.push({ t: 100_100, k: "phase", p: "connecting", c: 1, why: null }, { t: 130_100, k: "phase", p: "connected", c: 1, why: null }); }, "FAIL"],
  ["1113: a second ended line says lost", 1, (w) => { w.phones[0]!.lines.push({ t: 321_000, k: "phase", p: "ended", c: 1, why: "lost" }); }, "FAIL"],
  ["1113: ended twice", 1, (w) => { w.phones[0]!.lines.push({ t: 321_000, k: "phase", p: "ended", c: 1, why: "remote" }); }, "UNKNOWN"],
  ["1113: ringing after connected, second call", 6, (w) => { w.phones[0]!.lines.push({ t: 410_000, k: "phase", p: "ringing", c: 2, why: null }); }, "UNKNOWN"],
  ["1114: the last 'I hear' after the call", 3, (w) => hears(w).filter((l) => l.t > 100_000).forEach((l) => { l.t = 321_000; }), "UNKNOWN"],
  ["1114: the last 'I hear' long before the end", 3, (w) => hears(w).filter((l) => l.t > 100_000).forEach((l) => { l.t = 250_000; }), "UNKNOWN"],
  ["1114: the first 'I hear' after a minute", 3, (w) => hears(w).filter((l) => l.t < 100_000).forEach((l) => { l.t = 75_000; }), "UNKNOWN"],
  ["1115: on again after off, then a hole", 5, (w) => both(w, (p) => { dumpsIn(p, 316_500, 319_400, ON); dumpsIn(p, 319_400, 325_100, null); }), "FAIL"],
  ["1115: off, then no dump", 5, (w) => dumpsIn(w.phones[1]!, 316_500, 320_000, null), "UNKNOWN"],
  ["1115: not understood after the release", 5, (w) => dumpsIn(w.phones[0]!, 317_000, 318_000, { recording: "unknown" }), "UNKNOWN"],
  ["1111: the call ended as refused", 1, (w) => { phaseOf(w.phones[0]!, "ended", 1).why = "refused"; }, "FAIL"],
  ["1111: the tap came just after the call was over", 5, (w) => { phaseOf(w.phones[0]!, "ended", 1).t = 314_800; dumpsIn(w.phones[0]!, 314_800, 317_000, OFF); }, "UNKNOWN"],
  ["1111: an early Block tap does not count, the later one does", 6, (w) => { w.phones[0]!.lines.push({ t: 390_000, k: "tap", b: "block", c: 2 }); }, "PASS"],
  ["1119: no recording but another mode is not released", 5, (w) => dumpsIn(w.phones[0]!, 316_000, 321_000, { recording: "no", mode: "other" }), "UNKNOWN"],
  ["1119: a next call soon after is not the microphone left on", 7, (w) => both(w, (p) => { phaseOf(p, "connected", 2).t = 327_000; dumpsIn(p, 327_000, 400_000, ON); }), "PASS"],
  ["1116: End a second early for the later phone", 1, (w) => short(w, 298.5, true), "PASS"],
  ["1116: End tapped much too early", 1, (w) => short(w, 250, true), "UNKNOWN"],
  ["1119: a call of 250 s with no End", 1, (w) => short(w, 250, false), "FAIL"],
  ["1117: one slow dump around the limit", 5, (w) => {
    const p = w.phones[1]!;
    dumpsIn(p, 316_000, 320_000, null);
    p.dumps = [...p.dumps, { start: CLOCK + 315_900, end: CLOCK + 320_000, audio: ON }].sort((a, b) => a.start - b.start);
  }, "UNKNOWN"],
  ["1118: bytes arrive but no sound", 3, (w) => readings(w.phones[0]!).forEach((r) => { r.energy = 3; }), "FAIL"],
  ["1118: no sound at all by the first tap", 3, (w) => readings(w.phones[0]!).slice(0, 4).forEach((r) => { r.energy = 0; }), "FAIL"],
  ["1118: energy not known", 3, (w) => readings(w.phones[0]!).forEach((r) => { r.energy = null; }), "UNKNOWN"],
  ["1118: energy stops being known", 3, (w) => readings(w.phones[0]!).slice(30).forEach((r) => { r.energy = null; }), "UNKNOWN"],
  ["1118: energy falls", 3, (w) => { readings(w.phones[0]!)[30]!.energy = 1; }, "UNKNOWN"],
  ["1118: microphone off says the app", 3, (w) => { readings(w.phones[0]!)[30]!.mic = false; }, "FAIL"],
  ["1118: microphone not known", 3, (w) => { readings(w.phones[0]!)[30]!.mic = null; }, "UNKNOWN"],
  ["1119: another port", 2, (w) => { readings(w.phones[0]!)[7]!.up = { proto: "tcp", port: 443 }; }, "FAIL"],
  ["1119: one reading twice counts once", 2, (w) => readings(w.phones[0]!).slice(0, 13).forEach((r) => { r.s = 100; }), "UNKNOWN"],
  ["1119: no recording during the call", 4, (w) => dumpsIn(w.phones[0]!, 100_000, 101_000, { recording: "no" }), "FAIL"],
  ["1119: another mode during the call", 4, (w) => dumpsIn(w.phones[0]!, 100_000, 101_000, { mode: "other" }), "FAIL"],
  ["1119: a hole in the readings", 3, (w) => drop(w.phones[0]!, (l) => l.k === "reading" && l.t > 100_000 && l.t < 120_000), "UNKNOWN"],
  ["1119: readings stop early", 3, (w) => drop(w.phones[0]!, (l) => l.k === "reading" && l.t > 290_000), "UNKNOWN"],
  ["1119: call mode still on after End", 5, (w) => dumpsIn(w.phones[0]!, 316_000, 326_000, { recording: "no", mode: "communication" }), "FAIL"],
  ["1119: a dump 10 s after not understood", 7, (w) => dumpsIn(w.phones[0]!, 325_000, 330_000, { recording: "unknown" }), "UNKNOWN"],
  ["1119: lines of the second call lost", 0, (w) => { const l = w.phones[0]!.lines.sort((a, b) => a.t - b.t); const at = l.findIndex((x) => x.c === 2) + 1; l.forEach((x, i) => { x.n = i < at ? i + 1 : i + 5; }); }, "UNKNOWN"],
  ["1119: a later second tap changes nothing", 5, (w) => { w.phones[1]!.lines.push({ t: 315_900, k: "tap", b: "end", c: 1 }); dumpsIn(w.phones[0]!, 316_000, 320_000, ON); }, "FAIL"],
];

describe("the verdict after review (F-T-039-1111 to 1120)", () => {
  for (const [name, rule, change, expected] of CASES) {
    it(`${name}: rule ${rule} is ${expected}`, () => {
      const world = good();
      change(world);
      const { verdict, rules } = judge(world);
      assert.equal(rules[rule]!.verdict, expected, rules[rule]!.sentence);
      if (expected !== "PASS") assert.notEqual(verdict, "PASS");
    });
  }

  it("1112: a good tone peer run is PASS with one phone", () => {
    const world = good();
    peer(world, 0.2, 0.1);
    assert.deepEqual(judge(world).rules.filter((r) => r.verdict !== "PASS"), []);
    assert.equal(judge(world).verdict, "PASS");
  });

  it("with no phone, no rule about phones passes", () => {
    const { rules } = judge({ ...good(), phones: [] });
    for (const rule of [1, 2, 3, 4, 7]) assert.equal(rules[rule]!.verdict, "UNKNOWN", `${rule}`);
  });

  it("1104, 1120: the sentences say what was judged, and what to do after a FAIL", () => {
    const world = good();
    assert.match(judge(world).rules[4]!.sentence, /mode and speaker are the whole phone's/);
    world.server.newCallRefused = false;
    assert.match(judge(world).rules[6]!.sentence, /after Block the server still allowed a new call\. Send this result; do not repeat yet$/);
  });
});
