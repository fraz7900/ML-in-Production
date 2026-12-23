import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { AudioAnswers } from "./phone-audio-dump.js";
import { readPhoneStream } from "./phone-line.js";
import { phoneVerdict, type Evidence } from "./phone-verdict.js";

type Line = Record<string, unknown> & { t: number; k: string; c?: number | null };
type Dump = { at: number; audio: AudioAnswers };
interface Phone { lines: Line[]; dumps: Dump[] }
interface World { phones: Phone[]; server: Evidence["server"] }

const CLOCK = 1_000_000;
const TCP = { proto: "tcp", port: 17_881 };
const ON: AudioAnswers = { recording: "yes", mode: "communication", speakerOff: "yes" };
const OFF: AudioAnswers = { recording: "no", mode: "normal", speakerOff: "unknown" };

/** A good run: call 1 from 10 s to 320 s with End at 315 s, call 2 from 400 s with Block at 430 s. */
function goodPhone(tapper: boolean): Phone {
  const phase = (t: number, p: string, c: number, why: string | null = null): Line => ({ t, k: "phase", p, c, why });
  const tap = (t: number, b: string, c: number): Line => ({ t, k: "tap", b, c });
  const reading = (s: number): Line => ({
    t: 10_000 + s * 1000, k: "reading", c: 1, s, up: TCP, down: TCP, bytesUp: s * 100, bytesDown: s * 100, energy: s, mic: true,
  });
  const lines = [
    phase(10_000, "connected", 1), tap(20_000, "hear", 1), ...Array.from({ length: 60 }, (_, i) => reading((i + 1) * 5)),
    tap(300_000, "hear", 1), tap(315_000, "end", 1), phase(316_000, "ended", 1, tapper ? "local" : "remote"),
    phase(400_000, "connected", 2), tap(430_000, "block", 2), phase(431_000, "ended", 2, tapper ? "local" : "remote"),
  ].filter((l) => tapper || (l.b !== "end" && l.b !== "block")).sort((a, b) => a.t - b.t);
  const calls = [[10_000, 315_000], [400_000, 430_000]];
  const dumps = Array.from({ length: 900 }, (_, i) => i * 500).map((t) => ({
    at: CLOCK + t, audio: calls.some(([from, to]) => t >= from! && t < to! + 1000) ? ON : OFF,
  }));
  return { lines, dumps };
}
const good = (): World => ({ phones: [goodPhone(true), goodPhone(false)], server: { mainEnded: true, blockEnded: true, newCallRefused: true } });

function judge(world: World) {
  return phoneVerdict({
    calls: { main: 1, block: 2 },
    server: world.server,
    phones: world.phones.map(({ lines, dumps }) => ({
      dumps,
      stream: readPhoneStream(lines.map(({ late = 0, ...line }, i) => ({ at: CLOCK + line.t + (late as number), text: `I ReactNativeJS: YHARNESS1 ${JSON.stringify({ v: 1, n: i + 1, ...line })}` }))),
    })),
  });
}

const readings = (p: Phone) => p.lines.filter((l) => l.k === "reading");
const drop = (p: Phone, match: (l: Line) => boolean) => { p.lines = p.lines.filter((l) => !match(l)); };
const dumpsIn = (p: Phone, from: number, to: number, audio: Partial<AudioAnswers> | null) => {
  p.dumps = p.dumps.flatMap((d) => {
    if (d.at < CLOCK + from || d.at >= CLOCK + to) return [d];
    return audio ? [{ at: d.at, audio: { ...d.audio, ...audio } }] : [];
  });
};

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
