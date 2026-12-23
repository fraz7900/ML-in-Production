// Reproductions for T-039 S4.4d1. Each test states what should be true; it is red on bf3f1b21, the control is green.
// Run: projects/yaarian/node_modules/.bin/tsx --test data/s4-4d1-opus-r1/repro.test.ts
import assert from "node:assert/strict";
import { it } from "node:test";

import { readAudioDump } from "../../../projects/yaarian/scripts/phone-audio-dump.js";
import { build, judge, OFF, ON, plain, show, type L, type P, type Shape, type W } from "./world.js";

const T0 = 1_000_000;
const world = (shape: Partial<Shape> = {}): W => build({ ...plain(), ...shape });
const ended = (p: P, c: number): L => p.lines.find((l) => l.p === "ended" && l.c === c)!;
const sort = (p: P) => p.lines.sort((a, b) => a.t - b.t);
const dumps = (p: P, from: number, to: number, audio: typeof ON | null) => {
  p.dumps = p.dumps.flatMap((d) => (d.at < T0 + from || d.at >= T0 + to ? [d] : audio ? [{ at: d.at, audio }] : []));
};
const notPass = (w: W) => { const r = judge(w); assert.notEqual(r.verdict, "PASS", show(r)); };
const notFail = (w: W) => { const r = judge(w); assert.notEqual(r.verdict, "FAIL", show(r)); };

it("control: a good run is PASS", () => assert.equal(judge(world()).verdict, "PASS"));

it("1111a: call 2 was lost at 410 s; Block tapped at 430 s ended nothing", () => {
  const w = world();
  for (const p of w.phones) { Object.assign(ended(p, 2), { t: 410_000, why: "lost" }); sort(p); dumps(p, 410_000, 431_000, OFF); }
  notPass(w);
});
it("1111b: call 1 ended by itself at 312 s; End tapped at 320 s ended nothing", () => {
  const w = world();
  for (const p of w.phones) { Object.assign(ended(p, 1), { t: 312_000, why: "remote" }); sort(p); dumps(p, 312_000, 321_000, OFF); }
  notPass(w);
});
it("1112: phone 2 is missing from a two-phone run (and nothing of a tone peer is there either)", () => {
  const w = world();
  w.phones = [w.phones[0]!];
  notPass(w);
});
it("1113a: the phone itself writes that call 1 was connected again after 30 s without a connection", () => {
  const w = world();
  w.phones[0]!.lines.push({ t: 100_100, k: "phase", p: "connecting", c: 1, why: null }, { t: 130_100, k: "phase", p: "connected", c: 1, why: null });
  sort(w.phones[0]!);
  notPass(w);
});
it("1113b: a second ended line of call 1 says lost", () => {
  const w = world();
  w.phones[0]!.lines.push({ t: 321_000, k: "phase", p: "ended", c: 1, why: "lost" });
  sort(w.phones[0]!);
  notPass(w);
});
it("1114a: the second 'I hear' tap came 5 s after the call had ended", () => notPass(world({ hearLast: [325_000, 325_000] })));
it("1114b: a call of 600 s with the second 'I hear' tap at second 245", () =>
  notPass(world({ endTap: 610_000, hearLast: [255_000, 255_000], connected2: [700_000, 700_000], blockTap: 730_000 })));
it("1115: off at 1 s, on again until 4.4 s, no dump from then until 10 s", () => {
  const w = world();
  for (const p of w.phones) { dumps(p, 321_500, 324_400, ON); dumps(p, 324_400, 330_100, null); }
  notPass(w);
});
it("1116: phone 2 connected 1.5 s later; End 301 s after phone 1 connected", () =>
  notFail(world({ connected: [10_000, 11_500], endTap: 311_000, ended: [100, 300], release: [50, 200] })));
it("1117: one dump began 0.3 s after the tap and took 4.4 s", () => {
  const w = world();
  const p = w.phones[1]!;
  const slow = p.dumps.find((d) => d.at > T0 + 320_300)!;
  p.dumps = p.dumps.filter((d) => d === slow || d.at < T0 + 320_300 || d.at > T0 + 324_700).map((d) => (d === slow ? { ...d, began: d.at - 100, at: T0 + 324_700 } : d));
  notFail(w);
});
it("1101: a recorder of another app without a configuration ('no config', a line of Android's source) hides our entry", () => {
  const text = ["RecordActivityMonitor dump time: 1:00:00", "riid 3; active? false", "  no config", "riid 7; active? true",
    "  session:9 -- source client=VOICE_COMMUNICATION, dev=x -- uid:1 -- patch:2 -- pack:our.app -- format client=x, dev=x -- silenced:false -- effects client=, dev=", "", ""].join("\n");
  assert.equal(readAudioDump(text, "our.app").recording, "yes");
});
