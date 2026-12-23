/**
 * The clocks of the record (T-039 S4.4d2). The computer's side is one clock that never jumps. A phone's clock is
 * known only through `date` answers: each gives an interval in which "phone minus computer" lay.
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

/** No one offset fits all answers: a clock was set, or drifted, while the record ran. */
export const clockJumped = (samples: readonly ClockSample[]) =>
  samples.length > 0 && Math.max(...samples.map((s) => s.offset.from)) > Math.min(...samples.map((s) => s.offset.to));

/** `stamp`: Android's time of the log line, in ms of the phone's clock. */
export interface ReadLine { stamp: number; line: HarnessLine }

/**
 * Where on the computer's clock each line's event lies, or null when the phone's clock was never read. The log
 * stamps a line at or after the event: how much later than the fastest line of the same app start (stamp minus
 * `t`) widens the span's early end, so that no delay is assumed.
 */
export function lineSpans(lines: readonly ReadLine[], samples: readonly ClockSample[]): Array<Span | null> {
  let start = 0;
  // A new start of the app: line 1 again, or `t` going back (line 1 was lost).
  const starts = lines.map(({ line }, i) => (line.n === 1 || line.t < (lines[i - 1]?.line.t ?? 0) ? (start = i) : start));
  const fastest = new Map<number, number>();
  for (const [i, { stamp, line }] of lines.entries()) {
    fastest.set(starts[i]!, Math.min(fastest.get(starts[i]!) ?? Infinity, stamp - line.t));
  }
  const jumped = clockJumped(samples);
  return lines.map(({ stamp, line }, i) => {
    if (samples.length === 0) return null;
    const late = stamp - line.t - fastest.get(starts[i]!)!;
    // The answers just before and after the line; after a jump nobody knows which hold, so all of them.
    const around = [samples.findLast((s) => s.phone <= stamp), samples.find((s) => s.phone >= stamp)].filter((s) => s !== undefined);
    const offset = envelope(jumped || around.length === 0 ? samples : around);
    return { from: stamp - late - offset.to, to: stamp - offset.from };
  });
}
