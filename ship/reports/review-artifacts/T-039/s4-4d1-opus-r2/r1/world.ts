// Reviewer's own simulation of two phones and the computer. Independent of the author's test helper.
import type { AudioAnswers } from "../../../projects/yaarian/scripts/phone-audio-dump.js";
import { readPhoneStream } from "../../../projects/yaarian/scripts/phone-line.js";
import { phoneVerdict } from "../../../projects/yaarian/scripts/phone-verdict.js";

export const ON: AudioAnswers = { recording: "yes", mode: "communication", speakerOff: "yes" };
export const OFF: AudioAnswers = { recording: "no", mode: "normal", speakerOff: "unknown" };
export const TCP = { proto: "tcp", port: 17881 };

export type L = Record<string, any>;
export interface Dump { began?: number; at: number; audio: AudioAnswers }
export interface P { lines: L[]; dumps: Dump[]; offset: number; late: () => number }
export interface W { phones: P[]; server: Record<string, boolean | null>; }

export interface Shape {
  connected: number[]; // true time per phone, call 1
  endTap: number; release: number[]; ended: number[]; // delays after the tap, per phone
  connected2: number[]; blockTap: number; release2: number[]; ended2: number[];
  offset: number[]; late: () => number; dumpMs: () => number;
  hearFirst: number[]; hearLast: number[];
}

export const plain = (): Shape => ({
  connected: [10_000, 10_000], endTap: 320_000, release: [300, 700], ended: [500, 900],
  connected2: [400_000, 400_000], blockTap: 430_000, release2: [300, 700], ended2: [500, 900],
  offset: [1_000_000, 1_000_000], late: () => 10, dumpMs: () => 100, hearFirst: [20_000, 25_000], hearLast: [290_000, 295_000],
});

export function build(s: Shape): W {
  const phones = [0, 1].map((i): P => {
    const phase = (t: number, p: string, c: number, why: string | null = null): L => ({ t, k: "phase", p, c, why });
    const c1 = s.connected[i]!, end1 = s.endTap + s.ended[i]!, c2 = s.connected2[i]!, end2 = s.blockTap + s.ended2[i]!;
    const reading = (t: number): L => {
      const sec = Math.floor((t - c1) / 1000);
      return { t, k: "reading", c: 1, s: sec, up: TCP, down: TCP, bytesUp: sec * 800, bytesDown: sec * 790, energy: sec / 10, mic: true };
    };
    const lines: L[] = [phase(c1, "connected", 1)];
    for (let t = c1 + 5000; t < end1; t += 5000) lines.push(reading(t));
    lines.push({ t: s.hearFirst[i], k: "tap", b: "hear", c: 1 }, { t: s.hearLast[i], k: "tap", b: "hear", c: 1 });
    if (i === 0) lines.push({ t: s.endTap, k: "tap", b: "end", c: 1 }, { t: s.blockTap, k: "tap", b: "block", c: 2 });
    lines.push(phase(end1, "ended", 1, i === 0 ? "local" : "remote"), phase(c2, "connected", 2), phase(end2, "ended", 2, i === 0 ? "local" : "remote"));
    lines.sort((a, b) => a.t - b.t);
    const dumps: Dump[] = [];
    for (let t = 0; t < s.blockTap + 30_000; t += 500) {
      const took = s.dumpMs();
      const on = (t >= c1 && t < s.endTap + s.release[i]!) || (t >= c2 && t < s.blockTap + s.release2[i]!);
      dumps.push({ at: s.offset[i]! + t + took, audio: on ? ON : OFF });
      if (took > 500) t += Math.ceil((took - 500) / 500) * 500;
    }
    return { lines, dumps, offset: s.offset[i]!, late: s.late };
  });
  return { phones, server: { mainEnded: true, blockEnded: true, newCallRefused: true } };
}

/** The phone clock is the true time minus a per-phone start; the computer stamps true time + offset (same computer: one offset). */
export function judge(w: W) {
  const evidence = {
    proof: "two-phones",
    calls: { main: 1, block: 2 }, server: w.server,
    phones: w.phones.map((p) => {
      let last = -Infinity;
      return {
        dumps: p.dumps.map((d) => ({ start: d.began ?? d.at - 100, end: d.at, audio: d.audio })),
        stream: readPhoneStream(p.lines.map(({ lateness, ...l }, i) => {
          last = Math.max(last, p.offset + l.t + (lateness ?? p.late()));
          return { at: last, text: `YHARNESS1 ${JSON.stringify({ v: 1, n: i + 1, ...l })}` };
        })),
      };
    }),
  };
  return phoneVerdict(evidence as never);
}
export const show = (r: ReturnType<typeof judge>) => `${r.verdict}  ` + r.rules.filter((x) => x.verdict !== "PASS").map((x) => `[${x.rule} ${x.verdict}: ${x.sentence}]`).join(" ");
