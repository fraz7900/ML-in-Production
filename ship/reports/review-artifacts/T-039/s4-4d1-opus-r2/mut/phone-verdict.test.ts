import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { OFF, ON, drop, dumpsIn, good, judge, readings, type World } from "./phone-verdict-world.js";

// [name, the rule that must say it, the change, its verdict]
const CASES: Array<[string, number, (w: World) => void, "FAIL" | "UNKNOWN"]> = [
  ["restart in the middle", 0, (w) => { w.phones[1]!.lines.splice(30, 0, { t: 20_000, k: "tap", b: "start", c: 1, n: 1 }); }, "UNKNOWN"],
  ["four lines lost", 0, (w) => { const l = w.phones[0]!.lines; l.forEach((x, i) => { x.n = i < 30 ? i + 1 : i + 5; }); }, "UNKNOWN"],
  ["call lost", 1, (w) => { const end = w.phones[0]!.lines.find((l) => l.p === "ended")!; end.t = 200_000; end.why = "lost"; }, "FAIL"],
  ["no end line", 1, (w) => drop(w.phones[0]!, (l) => l.p === "ended" && l.c === 1), "UNKNOWN"],
  ["one udp reading", 2, (w) => { readings(w.phones[1]!)[7]!.down = { proto: "udp", port: 17_881 }; }, "FAIL"],
  ["47 known readings", 2, (w) => readings(w.phones[0]!).slice(0, 13).forEach((r) => { r.up = null; }), "UNKNOWN"],
  ["silence for 15 s", 3, (w) => readings(w.phones[0]!).slice(20, 24).forEach((r) => { r.bytesDown = 10_500; }), "FAIL"],
  ["a sum that falls", 3, (w) => { readings(w.phones[0]!)[20]!.bytesUp = 1; }, "UNKNOWN"],
  ["an 'I hear' tap missing", 3, (w) => drop(w.phones[1]!, (l) => l.t === 300_000 && l.b === "hear"), "UNKNOWN"],
  ["speaker on", 4, (w) => dumpsIn(w.phones[0]!, 100_000, 101_000, { speakerOff: "no" }), "FAIL"],
  ["a dump not understood", 4, (w) => dumpsIn(w.phones[0]!, 100_000, 100_500, { mode: "unknown" }), "UNKNOWN"],
  ["no dumps for 6 s", 4, (w) => dumpsIn(w.phones[0]!, 100_000, 106_000, null), "UNKNOWN"],
  ["lost after 300 s", 1, (w) => { w.phones[0]!.lines.find((l) => l.p === "ended")!.why = "lost"; }, "FAIL"],
  ["on again after the release", 5, (w) => dumpsIn(w.phones[1]!, 322_000, 323_000, ON), "FAIL"],
  ["the second call never connected", 6, (w) => drop(w.phones[1]!, (l) => l.p === "connected" && l.c === 2), "UNKNOWN"],
  ["the microphone never on in the second call", 6, (w) => dumpsIn(w.phones[0]!, 400_000, 431_000, { recording: "no" }), "UNKNOWN"],
  ["released after 5 s", 5, (w) => dumpsIn(w.phones[1]!, 316_000, 320_000, ON), "FAIL"],
  ["ended 6 s after the tap", 5, (w) => { w.phones[1]!.lines.find((l) => l.p === "ended")!.t = 321_000; }, "FAIL"],
  ["server did not end the call", 5, (w) => { w.server.mainEnded = false; }, "FAIL"],
  ["no End tap", 5, (w) => w.phones.forEach((p) => drop(p, (l) => l.b === "end")), "UNKNOWN"],
  ["a new call after Block", 6, (w) => { w.server.newCallRefused = false; }, "FAIL"],
  ["server not asked after Block", 6, (w) => { delete w.server.newCallRefused; }, "UNKNOWN"],
  ["microphone on 10 s after", 7, (w) => dumpsIn(w.phones[1]!, 325_000, 327_000, { recording: "yes" }), "FAIL"],
  ["no dump 10 s after", 7, (w) => dumpsIn(w.phones[0]!, 440_000, 450_000, null), "UNKNOWN"],
];

describe("phone verdict", () => {
  it("passes a good run, with a sentence for each rule and both phones", () => {
    const { verdict, rules } = judge(good());
    assert.deepEqual(rules.filter((r) => r.verdict !== "PASS"), []);
    assert.equal(verdict, "PASS");
    assert.equal(rules.length, 8);
    assert.match(rules[2]!.sentence, /phone 1: 60 of 60.*phone 2: 60 of 60/);
  });

  for (const [name, rule, change, expected] of CASES) {
    it(`${name}: rule ${rule} is ${expected}`, () => {
      const world = good();
      change(world);
      const { verdict, rules } = judge(world);
      assert.equal(rules[rule]!.verdict, expected, rules[rule]!.sentence);
      assert.equal(verdict, expected, JSON.stringify(rules));
      if (expected === "UNKNOWN") assert.match(rules[rule]!.sentence, /; next time /);
    });
  }

  it("48 known readings pass, FAIL beats UNKNOWN, and no phone is no proof", () => {
    const world = good();
    readings(world.phones[0]!).slice(0, 12).forEach((r) => { r.up = null; });
    assert.equal(judge(world).verdict, "PASS");
    delete world.server.mainEnded;
    world.server.newCallRefused = false;
    assert.equal(judge(world).verdict, "FAIL");
    assert.equal(judge({ ...good(), phones: [] }).verdict, "UNKNOWN");
  });

  it("counts a late line against us: the tap is placed by the fastest line", () => {
    const world = good();
    world.phones[0]!.lines.find((l) => l.b === "end")!.late = 3000;
    dumpsIn(world.phones[0]!, 316_000, 320_000, ON);
    dumpsIn(world.phones[1]!, 316_000, 320_000, ON);
    const evidence = judge(world);
    assert.equal(evidence.rules[5]!.verdict, "FAIL");
  });

  it("asks only for what was before the tap, and never passes a call with no dump in it", () => {
    const world = good();
    dumpsIn(world.phones[1]!, 315_500, 316_000, OFF);
    assert.equal(judge(world).rules[4]!.verdict, "PASS");
    world.phones[0]!.lines.find((l) => l.b === "end")!.t = 12_000;
    world.phones[0]!.lines.sort((a, b) => a.t - b.t);
    assert.equal(judge(world).rules[4]!.verdict, "UNKNOWN");
  });

  it("never passes what is damaged at random", () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
    for (let run = 0; run < 200; run++) {
      const world = good();
      const phone = world.phones[random(2)]!;
      // Each damage is one that a rule must not let through.
      [
        () => { readings(phone)[random(60)]!.up = { proto: "udp", port: 3478 }; },
        () => { const from = random(290) * 1000; dumpsIn(phone, 14_000 + from, 20_000 + from, null); },
        () => { dumpsIn(phone, 14_000 + random(290) * 1000, 316_000, { recording: "unknown" }); },
        () => { const p = ["connected", "ended"][random(2)]; const c = 1 + random(2); drop(phone, (l) => l.p === p && l.c === c && !(c === 2 && p === "ended")); if (c === 2 && p === "ended") drop(phone, (l) => l.p === "connected" && l.c === 2); },
        () => { phone.dumps = phone.dumps.slice(0, random(600)); },
        () => { world.server[(["mainEnded", "blockEnded", "newCallRefused"] as const)[random(3)]!] = random(2) === 0 ? null : false; },
      ][random(6)]!();
      const { verdict, rules } = judge(world);
      assert.notEqual(verdict, "PASS", `run ${run}`);
      assert.ok(rules.some((r) => r.verdict !== "PASS"));
    }
  });
});
