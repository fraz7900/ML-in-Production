/** A made-up good run and a bad one, recorded by the real recorder; then only the file is read, rule by rule. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { EPOCH, rig, type PhoneWorld, type Written } from "./rig.js";

const TCP = { proto: "tcp", port: 17881 };
interface Run { clock: (at: number) => number; micAfterEnd: number; udp?: boolean; cable?: [number, number]; startAt: number }

/** One phone: tap Start, a call of 300 s from 60 s to 360 s, End; a second call 380 to 420 s, Block. */
function phone(who: 1 | 2, { clock, micAfterEnd, udp, cable, startAt }: Run): Partial<PhoneWorld> {
  const log: Written[] = [];
  let n = 0;
  const say = (at: number, line: Record<string, unknown>) => { n += 1; log.push({ at, line: { v: 1, n, t: at + 400, ...line } }); };
  const phase = (at: number, p: string, c: number | null, why: string | null = null) => say(at, { k: "phase", p, c, why });
  say(startAt, { k: "tap", c: null, b: "start" });
  ["start", "registered", "profile", "found", "friends", "warm", "consent", "microphone", "ready"].forEach((p, i) => phase(startAt + 20 + i * 700, p, null));
  for (const [c, from, to] of [[1, 60_000, 360_000], [2, 380_000, 420_000]] as const) {
    if (who === 1) say(from - 5_000, { k: "tap", c: c === 1 ? null : 1, b: "call" });
    phase(from - 4_900, who === 1 ? "calling" : "ringing", c);
    if (who === 2) say(from - 2_000, { k: "tap", c, b: "accept" });
    phase(from - 1_500, "connecting", c);
    phase(from + who * 10, "connected", c);
    for (let s = 5; from + s * 1_000 < to; s += 5) {
      const way = udp && s === 100 ? { proto: "udp", port: 17882 } : TCP;
      say(from + who * 10 + s * 1_000, { k: "reading", c, s, up: way, down: TCP, bytesUp: s * 8_000, bytesDown: s * 7_900, energy: s * 0.002, mic: true });
    }
    if (c === 1) { say(from + 20_400, { k: "tap", c, b: "hear" }); say(from + 270_300, { k: "tap", c, b: "hear" }); }
    if (who === 1) say(to, { k: "tap", c, b: c === 1 ? "end" : "block" });
    if (who === 1 && c === 2) phase(to + 100, "blocked", c);
    phase(to + (who === 1 ? 150 : 400), "ended", c, who === 1 ? "local" : "remote");
  }
  log.sort((a, b) => a.at - b.at).forEach((w, i) => { w.line.n = i + 1; });
  const inCall = (at: number) => [[58_600, 360_000 + micAfterEnd], [378_600, 420_300]].some(([a, b]) => at >= a! && at < b!);
  const out = (at: number) => cable !== undefined && at >= cable[0] && at < cable[1];
  return {
    log, ahead: clock, adb: (_w, at) => (out(at) ? "no" : undefined), reader: (at) => (out(at) ? "ends" : "usual"),
    sound: (at) => (inCall(at) ? { recording: true, mode: "MODE_IN_COMMUNICATION", device: "earpiece" } : { recording: false, mode: "MODE_NORMAL", device: "speaker" }),
  };
}

async function make(name: string, one: Run, two: Run) {
  const r = rig([phone(1, one), phone(2, two)]);
  const wall = (at: number) => new Date(EPOCH + at);
  r.run.calling = (at) => [[1, 55_100, 58_000, 360_100], [2, 375_100, 378_000, 420_100]].filter(([, made]) => at >= made!)
    .map(([, made, accepted, ended]) => ({ state: at < accepted! ? "ringing" : at < ended! ? "accepted" : "ended", created_at: wall(made!), accepted_at: at < accepted! ? null : wall(accepted!) }));
  r.run.blocks = (at) => (at > 420_100 ? 1 : 0);
  const { record } = await r.record(440_000);
  const text = r.run.writes.at(-1)!;
  writeFileSync(join(import.meta.dirname, `${name}.json`), text);
  console.log(`\n${name}: ${text.length} bytes, end "${record.end}"`);
  for (const [t, line] of r.run.said) console.log(`   said at ${(t / 1000).toFixed(1)}: ${line}`);
  type Line = { at: { from: number; to: number } | null; arrived: number; line: Record<string, unknown> };
  type Dump = { from: number; to: number; failed?: string; recording?: string; mode?: string; speakerOff?: string };
  for (const p of record.phones) {
    const lines = p.lines as Line[];
    const dumps = p.dumps as Dump[];
    const unknown = lines.filter((l) => !l.at).length;
    const wide = lines.filter((l) => l.at && l.at.to - l.at.from > 0.75).length;
    console.log(`  phone ${p.phone}: lines ${lines.length}, time not known ${unknown}, wider than 0.75 s ${wide}, jumped ${p.clock.jumped}, untrustedFrom ${p.clock.untrustedFrom}, readers ${JSON.stringify(p.log.readers)}`);
    const reads = lines.filter((l) => l.line.k === "reading" && l.line.c === 1);
    const other = reads.filter((l) => JSON.stringify([l.line.up, l.line.down]) !== JSON.stringify([TCP, TCP]));
    console.log(`    call 1: readings ${reads.length}, not tcp 17881 ${other.length}`);
    const end = (record.phones[0].lines as Line[]).find((l) => l.line.b === "end")!;
    const span = end.at ?? { from: NaN, to: end.arrived };
    const quiet = dumps.find((d) => d.from > span.to && d.recording === "no" && d.mode === "normal");
    console.log(`    End tap ${JSON.stringify(end.at)}; first dump without our recording ${quiet?.from}..${quiet?.to}; so off after at most ${quiet ? (quiet.to - span.from).toFixed(2) : "?"} s`);
    const gap = dumps.filter((d) => d.failed);
    console.log(`    dumps ${dumps.length}, failed ${JSON.stringify(gap)}; at 10 s after End: ${JSON.stringify(dumps.find((d) => d.from >= span.to + 10))}`);
  }
  console.log(`  server ${JSON.stringify(record.server.changes.map((c: { at: object; asFound?: true; calls: Array<{ state: string }>; blockStands: boolean }) => [c.at, c.asFound ?? "", c.calls.map((x) => x.state).join("+"), c.blockStands]))}`);
}
await make("good", { clock: () => 1_200, micAfterEnd: 400, startAt: 12_000 }, { clock: () => -800, micAfterEnd: 700, startAt: 14_000 });
await make("bad", { clock: () => 1_200, micAfterEnd: 7_500, udp: true, startAt: 12_000 }, { clock: (at) => (at < 200_000 ? 3_000 : 0), micAfterEnd: 700, cable: [350_000, 372_000], startAt: 14_000 });
