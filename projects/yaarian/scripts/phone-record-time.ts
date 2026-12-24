/**
 * The clocks of the record (T-039 S4.4d2). The computer's side is one clock that never jumps. A phone's clock is
 * known only through `date` answers: each gives an interval in which "phone minus computer" lay. Nothing here works
 * around a clock that was set: such a run does not count and is repeated (D-457).
 */
import type { Span } from "./phone-fact.js";
import type { HarnessLine } from "./phone-line.js";

/** `at`: when it was asked. `phone`: what the phone's clock said. `offset`: phone minus computer. All in ms. */
export interface ClockSample { at: number; phone: number; offset: Span }

export function clockSample(answer: string, sent: number, back: number): ClockSample | null {
  const read = /^(\d{9,})(?:\.(\d{1,9}))?$/.exec(answer.trim());
  if (!read) return null;
  const phone = Number(read[1]) * 1000 + Number(`0.${read[2] ?? 0}`) * 1000;
  // Without a fraction the second may be almost over.
  const unread = read[2] ? 0 : 1000;
  return { at: sent, phone, offset: { from: phone - back, to: phone + unread - sent } };
}

export const narrowest = (samples: readonly ClockSample[]) =>
  samples.toSorted((a, b) => (a.offset.to - a.offset.from) - (b.offset.to - b.offset.from))[0];

const envelope = (samples: readonly ClockSample[]): Span => ({
  from: Math.min(...samples.map((s) => s.offset.from)),
  to: Math.max(...samples.map((s) => s.offset.to)),
});

/** What a clock may drift between two answers and still be the same clock: 500 millionths. */
const DRIFT = 0.0005;
/** The least by which a line's time is widened for that drift. */
const MARGIN_MS = 50;
/** Between two answers that lie further apart than this, no line gets a time. */
const FAR_APART_MS = 60_000;

/** Whether two answers can be of one clock that was not set between them. */
export const fit = (a: ClockSample, b: ClockSample) =>
  Math.max(a.offset.from, b.offset.from) - Math.min(a.offset.to, b.offset.to) <= Math.abs(b.at - a.at) * DRIFT;

/** No one offset fits all the answers. */
export const clockDrifted = (samples: readonly ClockSample[]) =>
  samples.length > 0 && Math.max(...samples.map((s) => s.offset.from)) > Math.min(...samples.map((s) => s.offset.to));

/** `stamp`: Android's time of the log line, ms of the phone's clock. `arrived`: when it reached the computer. */
export interface ReadLine { stamp: number; arrived: number; line: HarnessLine }

/**
 * Where on the computer's clock each line's event lies, or null when that is not known: a time is given only to a
 * line with an answer of the phone's clock before and after it (by that clock), at most 60 s apart. It is widened
 * by what a clock may drift between the two. The log stamps a line at or after the event, so how much later than
 * the fastest line of the same app start (stamp minus `t`) widens the early end too. That assumes the app writes a
 * line at once: a start whose every line was stamped late is not noticed (`arrived` then lies well after `at`). The
 * recorder calls this only for a run in which no clock was seen to be set. Not noticed: a phone's clock that is set
 * and set back between two answers, or set after the last answer that the phone gave (its cable was out).
 */
export function lineSpans(lines: readonly ReadLine[], samples: readonly ClockSample[]): Array<Span | null> {
  let start = 0;
  // A new start of the app: line 1 again, or `t` going back (line 1 was lost).
  const starts = lines.map(({ line }, i) => (line.n === 1 || line.t < (lines[i - 1]?.line.t ?? 0) ? (start = i) : start));
  const fastest = new Map<number, number>();
  for (const [i, { stamp, line }] of lines.entries()) {
    fastest.set(starts[i]!, Math.min(fastest.get(starts[i]!) ?? Infinity, stamp - line.t));
  }
  return lines.map(({ stamp, arrived, line }, i) => {
    const k = samples.findLastIndex((s) => s.phone <= stamp);
    const [before, after] = [samples[k], samples[k + 1]];
    if (!before || !after || after.phone < stamp || after.at - before.at > FAR_APART_MS) return null;
    const offset = envelope([before, after]);
    const margin = Math.max(MARGIN_MS, (after.at - before.at) * DRIFT);
    const from = stamp - (stamp - line.t - fastest.get(starts[i]!)!) - offset.to - margin;
    const to = Math.min(stamp - offset.from + margin, arrived);
    return from <= to ? { from, to } : null;
  });
}
