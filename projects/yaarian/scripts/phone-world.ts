/** For tests: a healthy run of two phones, with or without the jitter of real ones, and ways to change it. */
import type { AudioAnswers } from "./phone-audio-dump.js";
import type { Dump, Evidence } from "./phone-fact.js";
import { readPhoneStream } from "./phone-line.js";

export type Line = Record<string, unknown> & { t: number; k: string; c: number };
export interface Phone { lines: Line[]; dumps: Dump[]; calls: { main: number; block: number } }
export interface World { phones: Phone[]; server: Evidence["server"]; /** How far a line's time may be off. */ error: number; skew: () => number }

export const CLOCK = 1_000_000;
const TCP = { proto: "tcp", port: 17_881 };
export const ON: AudioAnswers = { recording: "yes", mode: "communication", speakerOff: "yes" };
export const OFF: AudioAnswers = { recording: "no", mode: "normal", speakerOff: "unknown" };

/** A repeatable random source, 0 to 1. */
export const random = (seed: number) => () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;

/**
 * Call 1 from 10 s with End at 315 s, call 2 from 400 s with Block at 430 s. With `next`, timers are up to 300 ms
 * late, a dump takes 0.4 to 1.5 s and the computer's idea of a line's time is off by up to 200 ms.
 */
function phone(tapper: boolean, next: () => number): Phone {
  const phase = (t: number, p: string, c: number, why: string | null = null): Line => ({ t, k: "phase", p, c, why });
  const tap = (t: number, b: string, c: number): Line => ({ t, k: "tap", b, c });
  const reading = (c: number, start: number, s: number): Line => ({
    t: start + s * 1000 + Math.round(next() * 300), k: "reading", c, s, up: TCP, down: TCP, bytesUp: s * 100, bytesDown: s * 100, energy: s, mic: true,
  });
  const join = tapper ? 0 : Math.round(next() * 1500);
  const why = tapper ? "local" : "remote";
  // As the app writes them: the ring, "connecting" once it is accepted, "connected" with the other person there.
  const rings = tapper ? "calling" : "ringing";
  const lines = [
    phase(8_000, rings, 1), phase(9_000, "connecting", 1), phase(10_000 + join, "connected", 1), tap(20_000, "hear", 1),
    ...Array.from({ length: 60 }, (_, i) => reading(1, 10_000 + join, (i + 1) * 5)),
    tap(300_000, "hear", 1), tap(315_000, "end", 1), phase(316_000, "ended", 1, why),
    phase(398_000, rings, 2), phase(399_000, "connecting", 2), phase(400_000, "connected", 2),...[5, 10, 15, 20, 25].map((s) => reading(2, 400_000, s)), tap(430_000, "block", 2), phase(431_000, "ended", 2, why),
  ].filter((l) => tapper || (l.b !== "end" && l.b !== "block")).sort((a, b) => a.t - b.t);
  // The microphone goes on during "connecting".
  const calls = [[9_000, 315_000], [399_000, 430_000]];
  const dumps: Dump[] = [];
  for (let t = 0; t < 450_000; t = dumps.at(-1)!.to - CLOCK + 100) {
    const to = t + 400 + Math.round(next() * 1100);
    const audio = calls.some(([from, end]) => t >= from! && t < end! + 1000) ? ON : OFF;
    dumps.push({ from: CLOCK + t, to: CLOCK + to, audio });
  }
  return { lines, dumps, calls: { main: 1, block: 2 } };
}

export function good(seed?: number): World {
  const next = seed === undefined ? () => 0 : random(seed);
  const error = seed === undefined ? 0 : 200;
  return {
    phones: [phone(true, next), phone(false, next)], server: { mainEnded: true, blockEnded: true, newCallRefused: true },
    error, skew: () => Math.round((next() * 2 - 1) * error),
  };
}

export function evidence({ phones, server, error, skew }: World): Evidence {
  return {
    server,
    phones: phones.map(({ lines, dumps, calls }) => ({
      dumps,
      calls,
      stream: readPhoneStream([...lines].sort((a, b) => a.t - b.t).map((line, i) => {
        const at = CLOCK + line.t + skew();
        return { at: { from: at - error, to: at + error }, text: `YHARNESS1 ${JSON.stringify({ v: 1, n: i + 1, ...line })}` };
      })),
    })),
  };
}

/** Changes what the dumps starting in [from, to) say; null takes them away. */
export const dumpsIn = (p: Phone, from: number, to: number, audio: Partial<AudioAnswers> | null) => {
  p.dumps = p.dumps.flatMap((d) => (d.from < CLOCK + from || d.from >= CLOCK + to ? [d] : audio ? [{ ...d, audio: { ...d.audio, ...audio } }] : []));
};
export const readings =(p: Phone, c = 1) => p.lines.filter((l) => l.k === "reading" && l.c === c);
export const drop = (p: Phone, match: (l: Line) => boolean) => { p.lines = p.lines.filter((l) => !match(l)); };
export const find = (p: Phone, name: string, c = 1) => p.lines.find((l) => (l.p === name || l.b === name) && l.c === c)!;
