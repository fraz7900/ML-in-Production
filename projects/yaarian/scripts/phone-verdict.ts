/**
 * The verdict of T-039 S4: the seven rules of the harness design, section 4, for one long call, its End and a
 * second call with Block. FAIL beats UNKNOWN beats PASS, and a missing input is UNKNOWN: never PASS by mistake.
 *
 * Times: a line is stamped by the computer when it arrives, which may be late, by how much is not fixed. A tap
 * is therefore placed at its phone time plus the SMALLEST delay seen on any line of that phone: as early as the
 * lines allow, so lateness counts against us. The end limit is 4.5 s for the rule of 5 s, for the rest of it.
 * A dump carries the computer's time when its reading began and when it ended; what it says was so at some
 * moment between the two, and what the phone was between two dumps is not known.
 */
import type { AudioAnswers } from "./phone-audio-dump.js";
import type { PhoneStream } from "./phone-line.js";
import { callOf, type Reading } from "./phone-verdict-call.js";

export type Verdict = "PASS" | "FAIL" | "UNKNOWN";

export interface Dump {
  start: number;
  end: number;
  audio: AudioAnswers;
}

export interface PhoneEvidence {
  stream: PhoneStream;
  dumps: readonly Dump[];
}

export interface Evidence {
  /** Proof B runs two phones; proof A one phone beside the tone peer. */
  proof: "two-phones" | "tone-peer";
  phones: readonly PhoneEvidence[];
  /** Tone peer only: the level of what the phone sent while the person counted aloud, and while silent. */
  peer?: { counting: number | null; silent: number | null };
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
/** Each phone writes "connected" for itself, and one may join a second or two after the other. */
const LATE_JOIN_MS = 2_000;
/** Around a tap the dumps come every 0.5 s and one read takes up to 1.5 s; a longer silence says nothing. */
const RELEASE_HOLE_MS = 2_500;
/** The other phone's "ended" may seem this much before the tap, as the two delays differ. */
const ENDED_EARLY_MS = 1_000;
/** "The two must differ clearly": counting aloud is at least twice the level of silence (about 6 dB). */
const PEER_CLEAR_FACTOR = 2;
const BY_TAP = ["local", "remote"];

const pass = (says: string): Finding => ({ verdict: "PASS", says });
const fail = (says: string): Finding => ({ verdict: "FAIL", says });
const unknown = (says: string, todo: string): Finding => ({ verdict: "UNKNOWN", says: `${says}; next time ${todo}` });

export function worst(verdicts: readonly Verdict[]): Verdict {
  if (verdicts.includes("FAIL")) return "FAIL";
  return verdicts.length === 0 || verdicts.includes("UNKNOWN") ? "UNKNOWN" : "PASS";
}
const first = (findings: Finding[]): Finding =>
  findings.find((f) => f.verdict === worst(findings.map((g) => g.verdict))) ?? findings[0]!;

function wholeRecord(phone: PhoneEvidence, calls: readonly number[]): Finding {
  const { stream } = phone;
  const again = "start the app once and leave it running to the end";
  if (stream.restarted) return unknown("the app was started anew", again);
  if (stream.disordered) return unknown("the lines of the phone came out of order", again);
  for (const c of calls) {
    const places = stream.lines.flatMap(({ line }, i) => (line.c === c ? [i] : []));
    const lost = stream.gaps
      .filter((g) => places.length > 0 && g.before >= places[0]! && g.before <= places.at(-1)! + 1)
      .reduce((sum, g) => sum + g.missing, 0);
    if (lost > MAX_LOST_LINES) return unknown(`${lost} lines of call ${c} were lost`, "check the cable and run again");
  }
  const lost = stream.gaps.reduce((sum, gap) => sum + gap.missing, 0);
  return pass(`no restart, ${lost} lines lost, ${stream.invalid} invalid`);
}

function stayedConnected(phone: PhoneEvidence, c: number, tapped: number | undefined): Finding {
  const { connected, ended, broken } = callOf(phone.stream, c);
  if (broken === "again") return fail("the call was connected a second time");
  if (broken === "lost") return fail("the connection was lost");
  if (!connected || !ended) return unknown("the start or the end of the call is missing", "keep the phone connected until the call has ended");
  if (broken) return unknown("the lines of the call are out of order", "run again, and report it if it repeats");
  const ms = ended.t - connected.t;
  const lasted = `connected for ${Math.floor(ms / 1000)} s of 300`;
  const byTap = BY_TAP.includes(ended.why!);
  if (byTap && ms >= CALL_MS - LATE_JOIN_MS) return pass(lasted);
  if (byTap && tapped !== undefined) return unknown(`End was tapped early, ${lasted}`, "wait until both phones show 5:10 before you tap End");
  return fail(`${lasted}, and the call ended as "${ended.why}"`);
}

function transportRule(phone: PhoneEvidence, c: number): Finding {
  const { readings } = callOf(phone.stream, c);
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
function growth(readings: Reading[], field: "bytesUp" | "bytesDown"): Finding {
  const again = "keep the phone awake and on the call screen";
  const what = field === "bytesUp" ? "sent bytes" : "received bytes";
  if (readings.length === 0) return unknown("there are no readings", again);
  let unsure = 0;
  for (let i = 0; i < readings.length; i++) {
    const from = readings[i]!;
    if (from.s + 15 > readings.at(-1)!.s) break;
    const j = readings.findIndex((r) => r.s >= from.s + 15);
    const span = readings.slice(i, j + 1);
    const values = span.map((r) => r[field]);
    const close = span.every((r, k) => k === 0 || r.s - span[k - 1]!.s <= 15);
    const clear = close && values.every((v, k) => v !== null && (k === 0 || v >= (values[k - 1] ?? 0)));
    if (!clear) unsure += 1;
    else if (values.at(-1) === values[0]) return fail(`the ${what} did not grow from second ${from.s} to ${readings[j]!.s}`);
  }
  return unsure > 0 ? unknown(`${unsure} spans of 15 s have no clear count of ${what}`, again) : pass(`the ${what} grew in every 15 s`);
}

/** The received sound itself: bytes can arrive that hold only silence. */
function soundEnergy(readings: Reading[], lasted: number, heard: number[]): Finding {
  const again = "keep the phone on the call screen, and let the other side speak";
  const known = readings.filter((r) => r.energy !== null);
  const fell = known.some((r, k) => k > 0 && r.energy! < known[k - 1]!.energy!);
  if (known.length < 2 || fell || known[0]!.s > 10 || known.at(-1)!.s < lasted - 10) return unknown("the received sound is not known for the whole call", again);
  const bytes = readings.map((r) => r.bytesDown).filter((v) => v !== null);
  const silence = (bytes.at(-1) ?? 0) > (bytes[0] ?? 0)
    ? fail("sound data arrived, but silence")
    : unknown("no received sound", again);
  if (known.at(-1)!.energy === known[0]!.energy) return silence;
  for (const tap of heard) {
    const until = known.filter((r) => r.t <= tap).at(-1);
    if (!until) return unknown('an "I hear" tap came before the first reading', "tap it after the first 10 seconds");
    // The count starts at nothing with the call, so it has to be above nothing by the tap.
    if (until.energy === 0) return silence;
  }
  return pass("sound was received");
}

function microphoneSaid(readings: Reading[]): Finding {
  if (readings.some((r) => r.mic === false)) return fail("the app said its microphone was off during the call");
  if (readings.length === 0 || readings.some((r) => r.mic === null)) return unknown("the app did not always know its microphone", "run again, and report it if it repeats");
  return pass("the microphone was on");
}

function soundRule(phone: PhoneEvidence, c: number, tapped: number | undefined): Finding {
  const { readings, connected, ended, taps, delay } = callOf(phone.stream, c);
  if (!connected || !ended) return unknown("the time of the call is not known", "keep the phone connected until the call has ended");
  /** The end of the talking, on this phone's clock. */
  const stop = Math.min(ended.t, tapped === undefined ? Infinity : tapped - delay);
  const lasted = (stop - connected.t) / 1000;
  const heard = taps("hear").map((l) => l.t).filter((t) => t >= connected.t && t <= stop);
  const both = heard.some((t) => t <= connected.t + 60_000) && heard.some((t) => t >= Math.max(connected.t + 60_000, stop - 60_000));
  const hear = both
    ? pass('both "I hear" taps are there')
    : unknown(`${heard.length} "I hear" taps during the call, one is needed in the first and one in the last minute`, 'tap "I hear the other side" in the first and in the last minute');
  return first([
    growth(readings, "bytesUp"),
    growth(readings, "bytesDown"),
    soundEnergy(readings, lasted, heard),
    microphoneSaid(readings.filter((r) => r.t < stop)),
    hear,
  ]);
}

function peerHeard(peer: Evidence["peer"]): Finding {
  const { counting = null, silent = null } = peer ?? {};
  if (counting === null || silent === null) return unknown("the tone peer did not say what it heard from the phone", "count aloud and then be silent when asked");
  if (counting > 0 && counting >= PEER_CLEAR_FACTOR * silent) return pass("the tone peer heard the person count");
  return fail("the tone peer heard no clear difference between counting and silence");
}

const PHONE_WIDE = "(mode and speaker are the whole phone's, not only this app's)";

function duringCall(phone: PhoneEvidence, c: number, tapped: number | undefined): Finding {
  const { connected, ended, delay } = callOf(phone.stream, c);
  const again = "leave the cable in and do not touch the sound settings";
  if (!connected || !ended) return unknown("the time of the call is not known", again);
  const from = connected.t + delay + SETTLE_MS;
  const to = Math.min(tapped ?? Infinity, ended.t + delay);
  const during = phone.dumps.filter((d) => d.start >= from && d.end <= to);
  const bad = during.filter(({ audio }) => audio.recording === "no" || audio.speakerOff === "no" || audio.mode === "normal" || audio.mode === "other");
  if (bad.length > 0) return fail(`${bad.length} of ${during.length} dumps show no recording, another mode or the speaker on ${PHONE_WIDE}`);
  const unread = during.filter(({ audio }) => [audio.recording, audio.speakerOff, audio.mode].includes("unknown")).length;
  if (unread > 0) return unknown(`${unread} of ${during.length} dumps were not understood`, "note the phone's Android version and report it");
  if (during.length === 0) return unknown("no dump during the call", again);
  const times = [from, ...during.map((d) => d.end), to];
  const hole = Math.max(...times.slice(1).map((at, i) => at - times[i]!));
  if (hole > MAX_DUMP_GAP_MS) return unknown(`no dump for ${Math.round(hole / 1000)} s of the call`, again);
  return pass(`${during.length} dumps: recording, communication mode, speaker off ${PHONE_WIDE}`);
}

/** When the tap that ended the call was made, on either phone, on the computer's clock. */
function tapTime(phones: readonly PhoneEvidence[], c: number, b: "end" | "block"): number | undefined {
  const times = phones.flatMap(({ stream }) => {
    const { liveTaps, delay } = callOf(stream, c);
    return liveTaps(b).map((tap) => tap.t + delay);
  });
  return times.length > 0 ? Math.min(...times) : undefined;
}

const stillOn = (audio: AudioAnswers) => audio.recording === "yes" || audio.mode === "communication";
const off = (audio: AudioAnswers) => audio.recording === "no" && audio.mode === "normal";

function releasedAfterTap(phone: PhoneEvidence, c: number, tapped: number | undefined, button: string): Finding {
  const again = `tap ${button} on a connected call and keep both phones plugged in for 15 s`;
  const { connected, ended, broken, delay } = callOf(phone.stream, c);
  if (tapped === undefined) return unknown(`no ${button} tap while call ${c} was connected`, again);
  if (!connected) return unknown(`call ${c} was not seen connected on this phone`, again);
  if (broken) return unknown(`the lines of call ${c} do not show one unbroken call`, again);
  if (ended && ended.t + delay < tapped - ENDED_EARLY_MS) return unknown(`call ${c} was over before the ${button} tap`, again);
  const before = phone.dumps.filter((d) => d.start >= connected.t + delay && d.end <= tapped);
  if (!before.some((d) => d.audio.recording === "yes")) {
    return unknown(`call ${c} was not seen with the microphone on`, `talk for a few seconds before you tap ${button}, and report the Android version if it repeats`);
  }
  const limit = tapped + END_LIMIT_MS;
  const horizon = tapped + MIC_WAIT_MS;
  const after = phone.dumps.filter((d) => d.start >= tapped && d.start < horizon);
  const released = after.find((d) => off(d.audio));
  // Still on after the limit, or on again after it was off.
  const late = after.find((d) => stillOn(d.audio) && (d.start >= limit || (released !== undefined && d.start >= released.end)));
  if (late) return fail(`microphone or call mode on ${((late.start - tapped) / 1000).toFixed(1)} s after the ${button} tap`);
  if (ended && ended.t + delay > limit) return fail(`the call ended ${((ended.t + delay - tapped) / 1000).toFixed(1)} s after the tap`);
  if (!ended || !after.some((d) => off(d.audio) && d.end <= limit)) return unknown("no clear sign within 4.5 s that the call ended and the microphone was released", again);
  // Once it was off, a dump that cannot be read may hide that it came on again.
  const unread = after.some((d) => d.end > released!.end && [d.audio.recording, d.audio.mode].includes("unknown"));
  if (unread) return unknown("dumps after the release were not understood", "note the Android version of the phone and report it");
  if (!BY_TAP.includes(ended.why!)) return unknown(`call ${c} ended as "${ended.why}", not by the tap`, again);
  const clear = phone.dumps.filter((d) => d.end >= tapped && d.start < horizon && d.audio.recording !== "unknown" && d.audio.mode !== "unknown");
  const times = [tapped, ...clear.map((d) => d.end), horizon];
  if (times.some((at, i) => i > 0 && at - times[i - 1]! > RELEASE_HOLE_MS)) return unknown("the dumps after the tap have a gap", again);
  return pass(`released ${((released!.end - tapped) / 1000).toFixed(1)} s after the ${button} tap`);
}

function micStaysOff(phone: PhoneEvidence, c: number, tapped: number | undefined): Finding {
  const again = "wait 15 s after each call with the phone connected";
  const { ended, delay } = callOf(phone.stream, c);
  const end = tapped ?? (ended && ended.t + delay);
  if (end === undefined) return unknown(`the end of call ${c} is not known`, again);
  const after = end + MIC_WAIT_MS;
  const next = phone.stream.lines.find(({ line }) => line.k === "phase" && line.c !== null && line.c > c)?.at ?? Infinity;
  const late = phone.dumps.filter((d) => d.start >= after && d.start < Math.min(next, after + MAX_DUMP_GAP_MS));
  if (late.some((d) => d.audio.recording === "yes")) return fail(`microphone on 10 s after call ${c}`);
  if (late.length === 0 || late.some((d) => d.audio.recording !== "no")) return unknown(`no clear dump 10 s after call ${c}`, again);
  return pass(`microphone off 10 s after call ${c}`);
}

function server(answer: boolean | null | undefined, yes: string, no: string): Finding {
  if (answer === true) return pass(yes);
  if (answer === false) return fail(no);
  return unknown(`the server was not heard on whether ${yes}`, "keep the server running until the verdict is shown");
}

function phoneCount(proof: Evidence["proof"], count: number): Finding {
  const need = proof === "two-phones" ? 2 : 1;
  if (count === need) return pass(`${count} phone(s), as this proof needs`);
  return unknown(`this proof needs ${need} phone(s), the record has ${count}`, "connect them before the start");
}

export function phoneVerdict({ proof, phones, peer, calls, server: said }: Evidence): { verdict: Verdict; rules: RuleResult[] } {
  const each = (rule: (phone: PhoneEvidence) => Finding): Finding[] =>
    phones.map((phone, i) => {
      const found = rule(phone);
      return { verdict: found.verdict, says: `phone ${i + 1}: ${found.says}` };
    });
  const end = tapTime(phones, calls.main, "end");
  const block = tapTime(phones, calls.block, "block");
  const table: Array<[number, Finding[]]> = [
    [0, [phoneCount(proof, phones.length), ...each((p) => wholeRecord(p, [calls.main, calls.block]))]],
    [1, each((p) => stayedConnected(p, calls.main, end))],
    [2, each((p) => transportRule(p, calls.main))],
    [3, [...each((p) => soundRule(p, calls.main, end)), ...(proof === "tone-peer" ? [peerHeard(peer)] : [])]],
    [4, each((p) => duringCall(p, calls.main, end))],
    [5, [...each((p) => releasedAfterTap(p, calls.main, end, "End")),
      server(said.mainEnded, "the server ended the call", "the server still had the call after End")]],
    [6, [...each((p) => releasedAfterTap(p, calls.block, block, "Block")),
      server(said.blockEnded, "the server ended the blocked call", "the server still had the call after Block"),
      server(said.newCallRefused, "the server refused a new call", "after Block the server still allowed a new call")]],
    [7, [...each((p) => micStaysOff(p, calls.main, end)), ...each((p) => micStaysOff(p, calls.block, block))]],
  ];
  const rules = table.map(([rule, findings]) => {
    const verdict = worst(findings.map((f) => f.verdict));
    const shown = findings.filter((f) => verdict === "PASS" || f.verdict !== "PASS");
    const next = verdict === "FAIL" ? ". Send this result; do not repeat yet" : "";
    return { rule, verdict, sentence: shown.map((f) => f.says).join(". ") + next };
  });
  return { verdict: worst(rules.map((r) => r.verdict)), rules };
}
