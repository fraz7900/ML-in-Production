/** What one phone wrote about one call, and what counts as an unbroken call and as a tap of it. */
import type { HarnessLine, PhoneStream } from "./phone-line.js";

type Kind<K> = Extract<HarnessLine, { k: K }>;
export type Reading = Kind<"reading">;
type Phase = Kind<"phase">["p"];

/** The phases of one call, in the order of the line format; "calling" and "ringing" are the two sides. */
const RANK: Partial<Record<Phase, number>> = { calling: 1, ringing: 1, connecting: 2, connected: 3, ended: 4, blocked: 5 };

/** "again": connected a second time. "lost": a line says so. "order": anything else that one call does not write. */
export type Broken = "again" | "lost" | "order" | null;

function broken(phases: ReadonlyArray<Kind<"phase">>): Broken {
  const at = phases.findIndex((line) => line.p === "connected");
  if (at >= 0 && phases.slice(at + 1).some((line) => line.p === "connected" || line.p === "connecting")) return "again";
  if (phases.some((line) => line.why === "lost")) return "lost";
  const disorder = phases.some((line, i) => i > 0 && RANK[line.p]! <= RANK[phases[i - 1]!.p]!);
  return disorder ? "order" : null;
}

export function callOf({ lines }: PhoneStream, c: number) {
  /** The least a line of this phone took to arrive: its clock on the computer's, as early as the lines allow. */
  const delay = Math.min(...lines.map(({ at, line }) => at - line.t));
  const of = lines.map(({ line }) => line).filter((line) => line.c === c);
  const phases = of.filter((line): line is Kind<"phase"> => line.k === "phase" && RANK[line.p] !== undefined);
  const connected = phases.find((line) => line.p === "connected");
  const ended = phases.find((line) => line.p === "ended");
  const taps = (b: Kind<"tap">["b"]) => of.filter((line): line is Kind<"tap"> => line.k === "tap" && line.b === b);
  return {
    delay,
    connected,
    ended,
    taps,
    broken: broken(phases),
    /** Only a tap on a connected call ends or blocks it. Times of this phone. */
    liveTaps: (b: "end" | "block") =>
      taps(b).filter((tap) => connected && tap.t >= connected.t && (!ended || tap.t <= ended.t)),
    readings: of.filter((line): line is Reading => line.k === "reading"),
  };
}
