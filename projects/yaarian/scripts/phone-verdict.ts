/**
 * The verdict of T-039 S4: the seven rules of the harness design, section 4, for one long call, its End and a
 * second call with Block. FAIL beats UNKNOWN beats PASS, and a missing input is UNKNOWN: never PASS by mistake.
 *
 * Times: a line is stamped by the computer when it arrives, which may be late, by how much is not fixed. A tap
 * is therefore placed at its phone time plus the SMALLEST delay seen on any line of that phone: as early as the
 * lines allow, so lateness counts against us. The end limit is 4.5 s for the rule of 5 s, for the rest of it.
 * A dump must be stamped when its reading has ended.
 */
import type { AudioAnswers } from "./phone-audio-dump.js";
import type { HarnessLine, PhoneStream } from "./phone-line.js";

export type Verdict = "PASS" | "FAIL" | "UNKNOWN";

export interface PhoneEvidence {
  stream: PhoneStream;
  dumps: ReadonlyArray<{ at: number; audio: AudioAnswers }>;
}

export interface Evidence {
  /** Two phones, or one phone beside the tone peer. */
  phones: readonly PhoneEvidence[];
  calls: { main: number; block: number };
  /** What the server says; null or absent: not asked or no clear answer. */
  server: { mainEnded?: boolean | null; blockEnded?: boolean | null; newCallRefused?: boolean | null };
}

export interface RuleResult {
  rule: number;
  verdict: Verdict;
  sentence: string;
}

interface Finding {
  verdict: Verdict;
  says: string;
}

const CALL_MS = 300_000;
const END_LIMIT_MS = 4_500;
const MIC_WAIT_MS = 10_000;
const SETTLE_MS = 3_000;
const MAX_DUMP_GAP_MS = 5_000;
const MAX_LOST_LINES = 3;
const KNOWN_NEEDED = 48;

const pass = (says: string): Finding => ({ verdict: "PASS", says });
const fail = (says: string): Finding => ({ verdict: "FAIL", says });
const unknown = (says: string, todo: string): Finding => ({ verdict: "UNKNOWN", says: `${says}; next time ${todo}` });

export function worst(verdicts: readonly Verdict[]): Verdict {
  if (verdicts.includes("FAIL")) return "FAIL";
  return verdicts.length === 0 || verdicts.includes("UNKNOWN") ? "UNKNOWN" : "PASS";
}
const first = (findings: Finding[]): Finding =>
  findings.find((f) => f.verdict === worst(findings.map((g) => g.verdict))) ?? findings[0]!;

type Kind<K> = Extract<HarnessLine, { k: K }>;

/** What one phone wrote about one call, with the computer's times. */
function callOf(phone: PhoneEvidence, c: number) {
  const { lines } = phone.stream;
  const delay = Math.min(...lines.map(({ at, line }) => at - line.t));
  const of = lines.filter(({ line }) => line.c === c);
  const phaseLine = (p: Kind<"phase">["p"]) => of.map(({ line }) => line).find((l): l is Kind<"phase"> => l.k === "phase" && l.p === p);
  const taps = (b: Kind<"tap">["b"]) => of.map(({ line }) => line).filter((l): l is Kind<"tap"> => l.k === "tap" && l.b === b);
  const connected = phaseLine("connected");
  const ended = phaseLine("ended");
  return {
    of,
    connected,
    ended,
    delay,
    taps,
    readings: of.map(({ line }) => line).filter((l): l is Kind<"reading"> => l.k === "reading"),
  };
}

function wholeRecord(phone: PhoneEvidence, calls: readonly number[]): Finding {
  const { stream } = phone;
  const again = "start the app once and leave it running to the end";
  if (stream.restarted) return unknown("the app was started anew", again);
  for (const c of calls) {
    const places = stream.lines.flatMap(({ line }, i) => (line.c === c ? [i] : []));
    const lost = stream.gaps
      .filter((g) => places.length > 0 && g.before >= places[0]! && g.before <= places.at(-1)! + 1)
      .reduce((sum, g) => sum + g.missing, 0);
    if (lost > MAX_LOST_LINES) return unknown(`${lost} lines of call ${c} were lost`, "check the cable and run again");
  }
  return pass(`no restart, at most ${MAX_LOST_LINES} lines lost in a call, ${stream.invalid} invalid`);
}

function stayedConnected(phone: PhoneEvidence, c: number): Finding {
  const { connected, ended } = callOf(phone, c);
  if (!connected || !ended) return unknown("the start or the end of the call is missing", "keep the phone connected until the call has ended");
  const seconds = Math.floor((ended.t - connected.t) / 1000);
  if (seconds * 1000 >= CALL_MS && ended.why !== "lost") return pass(`connected for ${seconds} s`);
  return fail(`connected for ${seconds} s of 300, ended: ${ended.why}`);
}

function transportRule(phone: PhoneEvidence, c: number): Finding {
  const { readings } = callOf(phone, c);
  return first((["up", "down"] as const).map((way) => {
    const known = readings.filter((r) => r[way] !== null);
    const other = known.filter((r) => r[way]!.proto !== "tcp" || r[way]!.port !== 17_881);
    if (other.length > 0) return fail(`${other.length} readings ${way} were not tcp port 17881`);
    const places = new Set(known.map((r) => Math.round(r.s / 5)).filter((k) => k >= 1 && k <= 60)).size;
    if (places < KNOWN_NEEDED) return unknown(`${places} of 60 readings ${way} are known, ${KNOWN_NEEDED} are needed`, "keep the call screen open and the phone awake");
    return pass(`${places} of 60 readings ${way} known, all tcp 17881`);
  }));
}

/** Every span of 15 s from any reading on. */
function growth(readings: Kind<"reading">[], field: "bytesUp" | "bytesDown"): Finding {
  const again = "keep the phone awake and on the call screen";
  if (readings.length === 0 || readings[0]!.s > 10 || readings.at(-1)!.s < 295) return unknown("the readings do not cover the call", again);
  let unsure = 0;
  for (let i = 0; i < readings.length; i++) {
    const from = readings[i]!;
    if (from.s + 15 > readings.at(-1)!.s) break;
    const j = readings.findIndex((r) => r.s >= from.s + 15);
    const span = readings.slice(i, j + 1);
    const values = span.map((r) => r[field]);
    const clear = readings[j]!.s <= from.s + 22 && values.every((v, k) => v !== null && (k === 0 || v >= (values[k - 1] ?? 0)));
    if (!clear) unsure += 1;
    else if (values.at(-1) === values[0]) return fail(`no ${field} growth from second ${from.s} to ${readings[j]!.s}`);
  }
  return unsure > 0 ? unknown(`${unsure} spans of 15 s have no clear ${field}`, again) : pass(`${field} grew in every 15 s`);
}

function soundRule(phone: PhoneEvidence, c: number): Finding {
  const { readings, connected, taps } = callOf(phone, c);
  const heard = taps("hear").map((l) => l.t - (connected?.t ?? Infinity));
  const tapped = heard.some((ms) => ms >= 0 && ms <= 60_000) && heard.some((ms) => ms >= CALL_MS - 60_000);
  const hear = tapped
    ? pass("both taps are there")
    : unknown(`${heard.length} "I hear" taps, one is needed in the first and one in the last minute`, 'tap "I hear the other side" in the first and in the last minute');
  return first([growth(readings, "bytesUp"), growth(readings, "bytesDown"), hear]);
}

function duringCall(phone: PhoneEvidence, c: number, tapped: number | undefined): Finding {
  const { connected, ended, delay } = callOf(phone, c);
  const again = "leave the cable in and do not touch the sound settings";
  if (!connected || !ended) return unknown("the time of the call is not known", again);
  const from = connected.t + delay + SETTLE_MS;
  const to = Math.min(tapped ?? Infinity, ended.t + delay);
  const during = phone.dumps.filter((d) => d.at >= from && d.at < to);
  const bad = during.filter(({ audio }) => audio.recording === "no" || audio.speakerOff === "no" || audio.mode === "normal" || audio.mode === "other");
  if (bad.length > 0) return fail(`${bad.length} of ${during.length} dumps show no recording, another mode or the speaker on`);
  const unread = during.filter(({ audio }) => [audio.recording, audio.speakerOff, audio.mode].includes("unknown")).length;
  if (unread > 0) return unknown(`${unread} of ${during.length} dumps were not understood`, "note the phone's Android version and report it");
  if (during.length === 0) return unknown("no dump during the call", again);
  const times = [from, ...during.map((d) => d.at), to];
  const hole = Math.max(...times.slice(1).map((at, i) => at - times[i]!));
  if (hole > MAX_DUMP_GAP_MS) return unknown(`no dump for ${Math.round(hole / 1000)} s of the call`, again);
  return pass(`${during.length} dumps: recording, communication mode, speaker off`);
}

/** When the tap that ended the call was made, on either phone, on the computer's clock. */
function tapTime(phones: readonly PhoneEvidence[], c: number, b: "end" | "block"): number | undefined {
  const times = phones.flatMap((phone) => {
    const { taps, delay } = callOf(phone, c);
    return taps(b).map((l) => l.t + delay);
  });
  return times.length > 0 ? Math.min(...times) : undefined;
}

const stillOn = (audio: AudioAnswers) => audio.recording === "yes" || audio.mode === "communication";
const off = (audio: AudioAnswers) => audio.recording === "no" && audio.mode === "normal";

function releasedAfterTap(phone: PhoneEvidence, c: number, tapped: number | undefined, button: string): Finding {
  const again = `tap ${button} on a phone and keep both connected for 10 s`;
  const { connected, ended, delay } = callOf(phone, c);
  if (tapped === undefined) return unknown(`no ${button} tap`, again);
  const used = connected && phone.dumps.some((d) => d.at >= connected.t + delay && d.at < tapped && d.audio.recording === "yes");
  if (!used) return unknown(`call ${c} was not seen connected with the microphone on`, `talk for a few seconds before you tap ${button}`);
  const limit = tapped + END_LIMIT_MS;
  const late = phone.dumps.find((d) => d.at >= limit && d.at < tapped + MIC_WAIT_MS && stillOn(d.audio));
  const good = phone.dumps.find((d) => d.at >= tapped && d.at <= limit && off(d.audio));
  if (late) return fail(`microphone or call mode still on ${((late.at - tapped) / 1000).toFixed(1)} s after the tap`);
  if (ended && ended.t + delay > limit) return fail(`the call ended ${((ended.t + delay - tapped) / 1000).toFixed(1)} s after the tap`);
  if (!good || !ended) return unknown("no clear sign within 4.5 s that the call ended and the microphone was released", again);
  return pass(`released ${((good.at - tapped) / 1000).toFixed(1)} s after the tap`);
}

function micStaysOff(phone: PhoneEvidence, c: number, tapped: number | undefined): Finding {
  const again = "wait 10 s after each call with the phone connected";
  const { ended, delay } = callOf(phone, c);
  const end = tapped ?? (ended && ended.t + delay);
  if (end === undefined) return unknown(`the end of call ${c} is not known`, again);
  const after = end + MIC_WAIT_MS;
  const next = phone.stream.lines.find(({ line }) => line.k === "phase" && line.c !== null && line.c > c)?.at ?? Infinity;
  const late = phone.dumps.filter((d) => d.at >= after && d.at < Math.min(next, after + MAX_DUMP_GAP_MS));
  if (late.some((d) => d.audio.recording === "yes")) return fail(`microphone on 10 s after call ${c}`);
  if (late.length === 0 || late.some((d) => d.audio.recording !== "no")) return unknown(`no clear dump 10 s after call ${c}`, again);
  return pass(`microphone off 10 s after call ${c}`);
}

function server(answer: boolean | null | undefined, what: string): Finding {
  if (answer === true) return pass(`the server ${what}`);
  if (answer === false) return fail(`the server says it is not so that it ${what}`);
  return unknown(`the server was not heard on whether it ${what}`, "keep the server running until the verdict is shown");
}

export function phoneVerdict({ phones, calls, server: said }: Evidence): { verdict: Verdict; rules: RuleResult[] } {
  const each = (rule: (phone: PhoneEvidence) => Finding): Finding[] =>
    phones.map((phone, i) => {
      const found = rule(phone);
      return { verdict: found.verdict, says: `phone ${i + 1}: ${found.says}` };
    });
  const end = tapTime(phones, calls.main, "end");
  const block = tapTime(phones, calls.block, "block");
  const table: Array<[number, Finding[]]> = [
    [0, each((p) => wholeRecord(p, [calls.main, calls.block]))],
    [1, each((p) => stayedConnected(p, calls.main))],
    [2, each((p) => transportRule(p, calls.main))],
    [3, each((p) => soundRule(p, calls.main))],
    [4, each((p) => duringCall(p, calls.main, end))],
    [5, [...each((p) => releasedAfterTap(p, calls.main, end, "End")), server(said.mainEnded, "ended the call")]],
    [6, [...each((p) => releasedAfterTap(p, calls.block, block, "Block")), server(said.blockEnded, "ended the blocked call"),
      server(said.newCallRefused, "refused a new call")]],
    [7, [...each((p) => micStaysOff(p, calls.main, end)), ...each((p) => micStaysOff(p, calls.block, block))]],
  ];
  const rules = table.map(([rule, findings]) => {
    const verdict = worst(findings.map((f) => f.verdict));
    const shown = findings.filter((f) => verdict === "PASS" || f.verdict !== "PASS");
    return { rule, verdict, sentence: shown.map((f) => f.says).join(". ") };
  });
  // With no phone, the rules about phones have no finding, and so are UNKNOWN.
  return { verdict: worst(rules.map((r) => r.verdict)), rules };
}
