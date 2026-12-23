/** For tests: a good run of two phones, and ways to change it. */
import type { AudioAnswers } from "./phone-audio-dump.js";
import { readPhoneStream } from "./phone-line.js";
import { phoneVerdict, type Dump, type Evidence } from "./phone-verdict.js";

export type Line = Record<string, unknown> & { t: number; k: string; c?: number | null };
export interface Phone { lines: Line[]; dumps: Dump[] }
export interface World {
  phones: Phone[];
  server: Evidence["server"];
  proof?: Evidence["proof"];
  peer?: Evidence["peer"];
}

export const CLOCK = 1_000_000;
const TCP = { proto: "tcp", port: 17_881 };
export const ON: AudioAnswers = { recording: "yes", mode: "communication", speakerOff: "yes" };
export const OFF: AudioAnswers = { recording: "no", mode: "normal", speakerOff: "unknown" };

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
    start: CLOCK + t, end: CLOCK + t + 100, audio: calls.some(([from, to]) => t >= from! && t < to! + 1000) ? ON : OFF,
  }));
  return { lines, dumps };
}
export const good = (): World => ({ phones: [goodPhone(true), goodPhone(false)], server: { mainEnded: true, blockEnded: true, newCallRefused: true } });

export function judge(world: World) {
  return phoneVerdict({
    proof: world.proof ?? "two-phones",
    ...(world.peer ? { peer: world.peer } : {}),
    calls: { main: 1, block: 2 },
    server: world.server,
    phones: world.phones.map(({ lines, dumps }) => ({
      dumps,
      stream: readPhoneStream([...lines].sort((a, b) => a.t - b.t).map(({ late = 0, ...line }, i) => ({ at: CLOCK + line.t + (late as number), text: `YHARNESS1 ${JSON.stringify({ v: 1, n: i + 1, ...line })}` }))),
    })),
  });
}

export const readings = (p: Phone) => p.lines.filter((l) => l.k === "reading");
export const drop = (p: Phone, match: (l: Line) => boolean) => { p.lines = p.lines.filter((l) => !match(l)); };
export const dumpsIn = (p: Phone, from: number, to: number, audio: Partial<AudioAnswers> | null) => {
  p.dumps = p.dumps.flatMap((d) => {
    if (d.start < CLOCK + from || d.start >= CLOCK + to) return [d];
    return audio ? [{ ...d, audio: { ...d.audio, ...audio } }] : [];
  });
};
export const phaseOf = (p: Phone, name: string, c: number) => p.lines.find((l) => l.p === name && l.c === c)!;
