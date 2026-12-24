/**
 * What the verdict of T-039 S4 is made of. A moment on the computer's clock is known only as a span. A fact is
 * PASS only if it holds for every moment inside the spans, FAIL only if it is broken for every one, and UNKNOWN
 * otherwise. A rule is a list of facts that stand by themselves, joined once: FAIL, then UNKNOWN, then PASS.
 */
import type { AudioAnswers } from "./phone-audio-dump.js";
import type { PhoneStream, Stamped } from "./phone-line.js";

export type Verdict = "PASS" | "FAIL" | "UNKNOWN";

export interface Span { from: number; to: number }
/** The span runs from the start of the reading to its end; what it says was so at some moment of it. */
export interface Dump extends Span { audio: AudioAnswers }

export interface PhoneEvidence {
  stream: PhoneStream<Span>;
  dumps: readonly Dump[];
  /** The numbers this phone gave the two judged calls. */
  calls: { main: number; block: number };
  /** False on Android 10 and 11, whose dumps name no sound mode. */
  saysMode?: boolean;
}

export interface Evidence {
  phones: readonly PhoneEvidence[];
  /** What the server says; null or absent: not asked or no clear answer. */
  /**
   * `missing`: the judged calls that the server, asked after their end, does not know. `early`: those that it had
   * ended before the tap, for certain.
   */
  server: {
    mainEnded?: boolean | null; blockEnded?: boolean | null; newCallRefused?: boolean | null;
    missing?: ReadonlyArray<"main" | "block">; early?: ReadonlyArray<"main" | "block">;
  };
}

export interface Fact { verdict: Verdict; says: string }
/** `open`: what keeps the rule from PASS, one reason each. */
export interface RuleResult { rule: number; verdict: Verdict; sentence: string; open: string[] }

export const pass = (says: string): Fact => ({ verdict: "PASS", says });
export const fail = (says: string): Fact => ({ verdict: "FAIL", says });
export const unknown = (says: string, todo: string): Fact => ({ verdict: "UNKNOWN", says: `${says}; next time ${todo}` });

export function worst(verdicts: readonly Verdict[]): Verdict {
  if (verdicts.includes("FAIL")) return "FAIL";
  return verdicts.length === 0 || verdicts.includes("UNKNOWN") ? "UNKNOWN" : "PASS";
}

export function join(rule: number, facts: readonly Fact[]): RuleResult {
  const verdict = worst(facts.map((fact) => fact.verdict));
  const shown = facts.filter((fact) => verdict === "PASS" || fact.verdict !== "PASS").map((fact) => fact.says);
  const next = verdict === "FAIL" ? ". Send this result; do not repeat yet" : "";
  const open = facts.filter((fact) => fact.verdict !== "PASS").map((fact) => fact.says);
  return { rule, verdict, sentence: shown.join(". ") + next, open };
}

/** Both proofs need two phones: a missing one leaves every fact that needs it unknown, in every rule. */
export function eachPhone(evidence: Evidence, facts: (phone: PhoneEvidence) => Fact[]): Fact[] {
  return [0, 1].flatMap((i) => {
    const phone = evidence.phones[i];
    const found = phone ? facts(phone) : [unknown("there is no record of it", "connect both phones before the start")];
    return found.map((fact) => ({ verdict: fact.verdict, says: `phone ${i + 1}: ${fact.says}` }));
  });
}

/** What MAY lie inside a stretch counts against PASS; only what certainly lies inside it counts for a FAIL. */
export const mayLie = (item: Span, from: Span, to: Span) => item.to >= from.from && item.from <= to.to;
export const surelyLies = (item: Span, from: Span, to: Span) => item.from >= from.to && item.to <= to.from;
export const moment = (t: number): Span => ({ from: t, to: t });

export const sinceUntil = (a: Span, b: Span): Span => ({ from: b.from - a.to, to: b.to - a.from });
export const atLeast = (span: Span, ms: number): Verdict => (span.from >= ms ? "PASS" : span.to < ms ? "FAIL" : "UNKNOWN");
export const atMost = (span: Span, ms: number): Verdict => (span.to <= ms ? "PASS" : span.from > ms ? "FAIL" : "UNKNOWN");

type Line = Stamped<Span>["line"];
export type Of<K extends Line["k"]> = { at: Span; line: Extract<Line, { k: K }>; place: number };

/** What one phone wrote about one call. `place` is the order in which the phone wrote it. */
export function callOf({ lines }: PhoneStream<Span>, c: number) {
  const all = lines.map((stamped, place) => ({ ...stamped, place })).filter(({ line }) => line.c === c);
  const only = <K extends Line["k"]>(k: K) => all.filter((item) => item.line.k === k) as Of<K>[];
  const phases = only("phase");
  const connected = phases.find(({ line }) => line.p === "connected");
  const ended = phases.find(({ line }) => line.p === "ended");
  const taps = (b: Of<"tap">["line"]["b"]) => only("tap").filter(({ line }) => line.b === b);
  return {
    all,
    phases,
    connected,
    ended,
    taps,
    readings: only("reading"),
    /** A tap ends or blocks a call only while this phone wrote it between "connected" and "ended". */
    liveTap: (b: "end" | "block") => taps(b).find(({ place }) => connected && place > connected.place && (!ended || place < ended.place)),
  };
}
export type Call = ReturnType<typeof callOf>;

/** The first tap that ends the call, on either phone. */
export function firstTap(evidence: Evidence, which: "main" | "block", b: "end" | "block") {
  const taps = evidence.phones.flatMap((phone) => callOf(phone.stream, phone.calls[which]).liveTap(b) ?? []);
  return taps.length === 0 ? undefined : { from: Math.min(...taps.map((tap) => tap.at.from)), to: Math.min(...taps.map((tap) => tap.at.to)) };
}

/**
 * The end of the talking on this phone's clock, as a span: the first tap ends it. Its own tap is exact; the other
 * phone's comes over the computer's clock; without a tap it is the end of the call. Undefined: the call has no start or end.
 */
export function talkEnd(call: Call, tap: Span | undefined, own: Of<"tap"> | undefined): Span | undefined {
  const { connected, ended } = call;
  if (!connected || !ended) return undefined;
  const cap = (t: number) => Math.min(t, ended.line.t);
  const mine = own ? own.line.t : Infinity;
  if (!tap || (own && tap.from === own.at.from && tap.to === own.at.to)) return moment(cap(mine));
  const after = sinceUntil(connected.at, tap);
  return { from: cap(Math.min(mine, connected.line.t + after.from)), to: cap(Math.min(mine, connected.line.t + after.to)) };
}

const AFTER_TAP_MS = 5_000;
const SILENT_BEFORE_TAP_MS = 7_000;

/** How old the last reading was at the tap, when it is too old to show a connection that still lived. */
export function silentBeforeTap(call: Call, tap: Span | undefined): number | undefined {
  const at = talkEnd(call, tap, undefined);
  if (!tap || !at) return undefined;
  const last = call.readings.filter(({ place }) => place < call.ended!.place).at(-1);
  const age = at.to - (last?.line.t ?? call.connected!.line.t);
  return age > SILENT_BEFORE_TAP_MS ? age : undefined;
}

/**
 * The server closes the room when it ends a call, so the phone that did not tap may write "lost". Null: no such
 * line. PASS: certainly within 5 s after the tap, an ordinary end. UNKNOWN: perhaps. FAIL: a lost connection.
 */
export function closedByTap(call: Call, tap: Span | undefined, b: "end" | "block"): Verdict | null {
  const lost = call.phases.filter(({ line }) => line.why === "lost");
  if (lost.length === 0) return null;
  const { ended } = call;
  if (!tap || call.liveTap(b) || lost.length > 1 || !ended || lost[0] !== ended) return "FAIL";
  const since = sinceUntil(tap, ended.at);
  if (since.from >= 0 && since.to <= AFTER_TAP_MS) return silentBeforeTap(call, tap) === undefined ? "PASS" : "UNKNOWN";
  return since.to < 0 || since.from > AFTER_TAP_MS ? "FAIL" : "UNKNOWN";
}
