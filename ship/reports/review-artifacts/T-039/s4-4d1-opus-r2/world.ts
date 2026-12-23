// My own run of two phones, in the order in which the phone's writer (dev/harnessReport.ts) writes, with its last reading.
// The model gets the TRUE times, the code gets the lines as late as the cable made them.
import type { AudioAnswers } from "../../projects/yaarian/scripts/phone-audio-dump.js";
import { readPhoneStream } from "../../projects/yaarian/scripts/phone-line.js";
import { phoneVerdict, type Evidence } from "../../projects/yaarian/scripts/phone-verdict.js";
import { why, type Line, type Limits, type Obs, STRICT } from "./model.js";

export const ON: AudioAnswers = { recording: "yes", mode: "communication", speakerOff: "yes" };
export const OFF: AudioAnswers = { recording: "no", mode: "normal", speakerOff: "unknown" };
export const NOT_READ: AudioAnswers = { recording: "unknown", mode: "unknown", speakerOff: "unknown" };
const TCP = { proto: "tcp", port: 17881 };
export type L = Record<string, any>;
export interface D { start: number; end: number; audio: AudioAnswers }
export interface P { lines: L[]; dumps: D[]; offset: number }
export interface W {
  phones: P[]; proof: Evidence["proof"]; peer?: Evidence["peer"]; server: Evidence["server"]; calls: { main: number; block: number };
}
export interface Plan {
  con1: number[]; end: number; con2: number[]; block: number; ended: number[][]; release: number[][];
  hearFirst: number[]; hearLast: number[]; late: () => number; dumpMs: () => number; pause: () => number;
  /** what the last reading, written after the end, says: the room is gone, so mostly null */
  lastNull: boolean; statsMs: () => number; tick: () => number;
}
export const plain = (): Plan => ({
  con1: [10_000, 10_400], end: 320_000, con2: [400_000, 400_300], block: 430_000, ended: [[20, 300], [20, 300]], release: [[200, 500], [200, 500]],
  hearFirst: [25_000, 30_000], hearLast: [300_000, 305_000], late: () => 20, dumpMs: () => 150, pause: () => 350, lastNull: false, statsMs: () => 40, tick: () => 5_004,
});

/** Times in the plan are true ms; the phone's clock is the true time less a start of its own. */
export function build(plan: Plan): W {
  const phones = [0, 1].map((i): P => {
    const boot = [3_000, 5_500][i]!;
    const T = (true_: number) => Math.round(true_ - boot);
    const lines: L[] = [];
    const phase = (t: number, p: string, c: number | null, w: string | null = null) => lines.push({ t: T(t), k: "phase", p, c, why: w });
    const talk = (c: number, con: number, stop: number, endedAt: number) => {
      phase(con - 5_000, i === 0 ? "calling" : "ringing", c);
      if (i === 1) lines.push({ t: T(con - 1_600), k: "tap", b: "accept", c });
      phase(con - 1_500, "connecting", c);
      phase(con, "connected", c);
      const say = (tick: number, written: number, gone: boolean) => {
        const s = Math.floor((tick - con) / 1000);
        lines.push({ t: T(written), k: "reading", c, s, up: gone ? null : TCP, down: gone ? null : TCP,
          bytesUp: gone ? null : 900 + s * 800, bytesDown: gone ? null : 850 + s * 790, energy: gone ? null : 0.001 + s / 100, mic: gone ? false : true });
      };
      for (let at = con + plan.tick(); at < endedAt; at += plan.tick()) { const done = at + plan.statsMs(); say(at, done, done >= endedAt); }
      phase(endedAt, "ended", c, i === 0 ? "local" : "remote");
      say(endedAt, endedAt + plan.statsMs(), plan.lastNull);
      void stop;
    };
    phase(5_600, "ready", null);
    talk(1, plan.con1[i]!, plan.end, plan.end + plan.ended[0]![i]!);
    lines.push({ t: T(plan.hearFirst[i]!), k: "tap", b: "hear", c: 1 }, { t: T(plan.hearLast[i]!), k: "tap", b: "hear", c: 1 });
    talk(2, plan.con2[i]!, plan.block, plan.block + plan.ended[1]![i]!);
    if (i === 0) {
      lines.push({ t: T(plan.end), k: "tap", b: "end", c: 1 }, { t: T(plan.block), k: "tap", b: "block", c: 2 });
      phase(plan.block + 1_900, "blocked", 2);
    }
    lines.sort((a, b) => a.t - b.t);
    const dumps: D[] = [];
    for (let t = 6_000; t < plan.block + 30_000; ) {
      const took = plan.dumpMs();
      const seen = t + took * 0.6;
      const on = (seen >= plan.con1[i]! - 1_000 && seen < plan.end + plan.release[0]![i]!) || (seen >= plan.con2[i]! - 1_000 && seen < plan.block + plan.release[1]![i]!);
      dumps.push({ start: Math.round(t), end: Math.round(t + took), audio: on ? ON : OFF });
      t += took + plan.pause();
    }
    return { lines, dumps, offset: boot };
  });
  return { phones, proof: "two-phones", server: { mainEnded: true, blockEnded: true, newCallRefused: true }, calls: { main: 1, block: 2 } };
}

export const sort = (p: P) => { p.lines.sort((a, b) => a.t - b.t); };
/** Lines are numbered as they stand, unless a change gave one a number; `gone` lines were written and never arrived. */
export function judge(w: W, late: () => number = () => 20) {
  return phoneVerdict({
    proof: w.proof, ...(w.peer ? { peer: w.peer } : {}), calls: w.calls, server: w.server,
    phones: w.phones.map((p) => {
      let last = -Infinity;
      const texts = p.lines.map(({ gone, ...l }, i) => {
        last = Math.max(last, p.offset + l.t + late());
        return { gone, at: last, text: `YHARNESS1 ${JSON.stringify({ v: 1, n: i + 1, ...l })}` };
      }).filter((x) => !x.gone);
      return { dumps: p.dumps, stream: readPhoneStream(texts) };
    }),
  });
}
/** The model sees the truth: no lateness. */
export function model(w: W, lim: Limits = STRICT): string[] {
  const obs: Obs = {
    expected: w.proof === "two-phones" ? 2 : 1,
    refused: w.server.newCallRefused ?? null,
    tone: w.peer && w.peer.counting !== null && w.peer.silent !== null ? { counting: w.peer.counting, silent: w.peer.silent } : null,
    phones: w.phones.map((p) => ({
      lines: p.lines.map((l, i) => ({ l, n: l.n ?? i + 1 })).filter((x) => !x.l.gone).map(({ l, n }) => ({ at: p.offset + l.t, line: { ...l, n } as unknown as Line })),
      dumps: p.dumps.map((d) => ({
        from: d.start, to: d.end, clear: d.audio.recording !== "unknown" && d.audio.mode !== "unknown",
        rec: d.audio.recording === "yes", comm: d.audio.mode === "communication", speaker: d.audio.speakerOff === "no",
      })),
    })),
  };
  const bad = why(obs, lim);
  if (w.server.mainEnded !== true) bad.push("server: main not ended");
  if (w.server.blockEnded !== true) bad.push("server: block not ended");
  return bad;
}
export const show = (r: ReturnType<typeof judge>) => `${r.verdict} ` + r.rules.filter((x) => x.verdict !== "PASS").map((x) => `[${x.rule} ${x.verdict}: ${x.sentence}]`).join(" ");
export const paint = (p: P, from: number, to: number, audio: Partial<AudioAnswers> | null) => {
  p.dumps = p.dumps.flatMap((d) => (d.start < from || d.start >= to ? [d] : audio ? [{ ...d, audio: { ...d.audio, ...audio } }] : []));
};
export const at = (p: P, trueMs: number) => Math.round(trueMs - p.offset);
