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

/** What a clock may drift between two answers and still be the same clock: 500 millionths. */
const DRIFT = 0.0005;

const fit = (a: ClockSample, b: ClockSample) =>
  Math.max(a.offset.from, b.offset.from) - Math.min(a.offset.to, b.offset.to) <= Math.abs(b.at - a.at) * DRIFT;

/** Between which two answers a clock was set, on the computer's clock. */
export const clockJumps = (samples: readonly ClockSample[]): Span[] =>
  samples.slice(1).flatMap((after, i) => (fit(samples[i]!, after) ? [] : [{ from: samples[i]!.at, to: after.at }]));

/** No jump between two answers, and yet no one offset fits them all. */
export const clockDrifted = (samples: readonly ClockSample[]) =>
  samples.length > 0 && clockJumps(samples).length === 0
  && Math.max(...samples.map((s) => s.offset.from)) > Math.min(...samples.map((s) => s.offset.to));

/** Room on both sides of the stamps a clock passes twice, for the errors of the answers. */
const TWICE_MARGIN_MS = 100;

/**
 * A clock that was set back passes the same stamps a second time. A line with such a stamp may be from after the
 * set-back although two answers from before it stand around the stamp. `since`: the set-back was later than this.
 */
const passedTwice = (samples: readonly ClockSample[]) => samples.slice(1).flatMap((after, i) => {
  const before = samples[i]!;
  if (fit(before, after) || after.offset.from >= before.offset.from) return [];
  const gap = after.at - before.at + TWICE_MARGIN_MS;
  return [{ since: before.at, from: after.phone - gap, to: before.phone + gap }];
});

/** `stamp`: Android's time of the log line, ms of the phone's clock. `arrived`: when it reached the computer. */
export interface ReadLine { stamp: number; arrived: number; line: HarnessLine }

/**
 * Where on the computer's clock each line's event lies, or null when that is not known: a time is given only to a
 * line with an answer of the phone's clock before and after it (by that clock), where the two fit together.
 * The log stamps a line at or after the event, so how much later than the fastest line of the same app start
 * (stamp minus `t`) widens the early end: the app writes a line at once, and a few ms of that are inside the
 * error of the answers. A line that stands LOWER than others of its start may have been written while the clock
 * was set back: its late end reaches that much further, never past its arrival. A line that could be from after a
 * set-back (by its stamp, and it arrived late enough) reaches up to its arrival.
 * Not noticed, when EVERY line of an app start was written while the clock was wrong: a clock set and set back again
 * between two answers, or set back after the last answer the phone gave (its cable stayed out).
 */
export function lineSpans(lines: readonly ReadLine[], samples: readonly ClockSample[]): Array<Span | null> {
  let start = 0;
  // A new start of the app: line 1 again, or `t` going back (line 1 was lost).
  const starts = lines.map(({ line }, i) => (line.n === 1 || line.t < (lines[i - 1]?.line.t ?? 0) ? (start = i) : start));
  const fastest = new Map<number, number>();
  const slowest = new Map<number, number>();
  for (const [i, { stamp, line }] of lines.entries()) {
    fastest.set(starts[i]!, Math.min(fastest.get(starts[i]!) ?? Infinity, stamp - line.t));
    slowest.set(starts[i]!, Math.max(slowest.get(starts[i]!) ?? -Infinity, stamp - line.t));
  }
  const twice = passedTwice(samples);
  return lines.map(({ stamp, arrived, line }, i) => {
    const k = samples.findLastIndex((s) => s.phone <= stamp);
    const [before, after] = [samples[k], samples[k + 1]];
    if (!before || !after || after.phone < stamp || !fit(before, after)) return null;
    const offset = envelope([before, after]);
    const behind = stamp - line.t;
    const from = stamp - (behind - fastest.get(starts[i]!)!) - offset.to;
    const again = twice.some((t) => arrived >= t.since && t.from <= stamp && stamp <= t.to);
    const to = again ? arrived : Math.min(stamp - offset.from + slowest.get(starts[i]!)! - behind, arrived);
    return from <= to ? { from, to } : null;
  });
}
