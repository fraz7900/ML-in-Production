/**
 * The verdict of T-039 S4: the harness design, section 4, for one long call, its End and a second call with Block,
 * on two phones. The proof with one phone and the tone peer is judged by ear, not here. A HINT only (D-450).
 *
 * What the phone's audio did is only SAMPLED, one dump after another: rules 4, 5, 6 and 7 say in how many dumps
 * and how far apart, not what was so at every moment.
 */
import {
  atMost, callOf, closedByTap, eachPhone, fail, firstTap, join, mayLie, moment, pass, silentBeforeTap, sinceUntil, surelyLies, unknown, worst,
  type Call, type Dump, type Evidence, type Fact, type PhoneEvidence, type RuleResult, type Span, type Verdict,
} from "./phone-fact.js";
import { callRules } from "./phone-rules-call.js";

export type { Dump, Evidence, PhoneEvidence, RuleResult, Verdict } from "./phone-fact.js";

const SETTLE_MS = 3_000;
const MAX_DUMP_GAP_MS = 5_000;
const BEFORE_TAP_MS = 5_000;
const RELEASE_MS = 5_000;
const MIC_WAIT_MS = 10_000;
/** Two looks at the phone: two dumps of 1.5 s and a pause of 1 s between them. */
const RELEASE_HOLE_MS = 4_000;
const PHONE_WIDE = "(mode and speaker are the whole phone's, not only this app's)";

type Which = "main" | "block";
const CABLE = "leave the cable in and do not touch the sound settings";

const off = ({ audio }: Dump) => audio.recording === "no" && audio.mode === "normal";
const on = ({ audio }: Dump) => audio.recording === "yes" || audio.mode === "communication";
const unread = ({ audio }: Dump) => audio.recording === "unknown" || audio.mode === "unknown";
/** The longest time from `from` to `to` without a look: a dump looked at SOME moment between its start and its end. */
const hole = (dumps: readonly Dump[], from: number, to: number) => {
  const looks = [moment(from), ...dumps, moment(to)];
  return Math.max(...looks.slice(1).map((look, i) => Math.min(look.to, to) - Math.max(looks[i]!.from, from)));
};
const seconds = (ms: number) => (ms / 1000).toFixed(1);

/** Rule 4: what the dumps that certainly lie inside the talking show. */
function duringCall(phone: PhoneEvidence, tap: Span | undefined): Fact {
  const { connected, ended } = callOf(phone.stream, phone.calls.main);
  if (!connected || !ended) return unknown("the time of the call is not known", CABLE);
  const from = { from: connected.at.from + SETTLE_MS, to: connected.at.to + SETTLE_MS };
  const to = { from: Math.min(tap?.from ?? Infinity, ended.at.from), to: Math.min(tap?.to ?? Infinity, ended.at.to) };
  const next = nextCall(phone, phone.calls.main);
  const seen = phone.dumps.filter((d) => d.to <= next);
  const during = seen.filter((d) => surelyLies(d, from, to));
  const wrong = ({ audio }: Dump) => audio.recording === "no" || audio.speakerOff === "no" || audio.mode === "normal" || audio.mode === "other";
  const bad = during.filter(wrong);
  if (bad.length > 0) return fail(`${bad.length} of ${during.length} dumps show no recording, another mode or the speaker on ${PHONE_WIDE}`);
  // A dump that only may lie inside blocks PASS, except the release at the very end, after which it stays off.
  const release = (d: Dump) => d.to > to.from && d.audio.speakerOff !== "no" && seen.some((l) => l.from > d.from) && seen.every((l) => l.from <= d.from || off(l));
  const edge = seen.filter((d) => mayLie(d, from, to) && !surelyLies(d, from, to));
  if (edge.some((d) => (wrong(d) || unread(d)) && !release(d))) return unknown("a dump at the start or the end of the talking does not fit", CABLE);
  const unclear = during.filter((d) => unread(d) || d.audio.speakerOff === "unknown").length;
  if (unclear > 0) return unknown(`${unclear} of ${during.length} dumps were not understood`, "note the phone's Android version and report it");
  const apart = hole(during, from.to, to.to);
  if (during.length === 0 || apart > MAX_DUMP_GAP_MS) return unknown(`no dump for ${Math.round(apart / 1000)} s of the call`, CABLE);
  return pass(`in ${during.length} dumps, at most ${seconds(apart)} s apart: recording, communication mode, speaker off ${PHONE_WIDE}`);
}

/** The first moment of a call after call `c` on this phone: its dumps say nothing about call `c`. */
const nextCall = ({ stream }: PhoneEvidence, c: number) =>
  stream.lines.find(({ line }) => line.c !== null && line.c > c && line.k === "phase")?.at.from ?? Infinity;

const RANK: Partial<Record<string, number>> = { calling: 1, ringing: 1, connecting: 2, connected: 3, ended: 4, blocked: 5 };
const unbroken = ({ phases }: Call) => {
  const ranks = phases.flatMap(({ line }) => RANK[line.p] ?? []);
  return ranks.every((rank, i) => i === 0 || rank > ranks[i - 1]!);
};

/** The phone that tapped says "local", the other one "remote"; and there is exactly one that tapped. */
function whoEnded(evidence: Evidence, which: Which, b: "end" | "block"): Fact {
  const tap = firstTap(evidence, which, b);
  const calls = evidence.phones.map((phone) => callOf(phone.stream, phone.calls[which]));
  const again = `tap ${b === "end" ? "End" : "Block"} once, on one phone, while both show the call`;
  const closed = calls.map((call) => closedByTap(call, tap, b));
  const silent = calls.flatMap((call, i) => (closed[i] === "UNKNOWN" ? silentBeforeTap(call, tap) ?? [] : []))[0];
  if (silent !== undefined) return unknown(`"lost" after the tap, and the last reading was ${seconds(silent)} s before it`, again);
  if (calls.some((call, i) => !unbroken(call) || (closed[i] !== null && closed[i] !== "PASS"))) return unknown("the lines of the call do not show one unbroken call", again);
  const tappers = calls.filter((call) => call.liveTap(b)).length;
  const words = calls.map((call) => call.ended?.line.why);
  const fit = calls.every((call, i) => closed[i] === "PASS" || words[i] === (call.liveTap(b) ? "local" : "remote"));
  if (calls.length !== 2 || tappers !== 1 || !fit) return unknown(`${tappers} phones tapped, and the call ended as ${words.join(" and ")}`, again);
  const lost = closed.indexOf("PASS");
  return pass(`ended by the one phone that tapped${lost < 0 ? "" : `; phone ${lost + 1} wrote "lost" just after the tap`}`);
}

/** Rules 5 and 6 on one phone: on before the tap, ended and off within 5 s after it, and off still. */
function released(phone: PhoneEvidence, which: Which, tap: Span, button: string): Fact[] {
  const c = phone.calls[which];
  const call = callOf(phone.stream, c);
  const again = `tap ${button} on a connected call and keep both phones plugged in for 15 s`;
  const next = nextCall(phone, c);
  const seen = phone.dumps.filter((d) => d.to <= next);

  const last = seen.filter((d) => d.to <= tap.from).at(-1);
  const wasOn = call.connected && last && last.to >= tap.from - BEFORE_TAP_MS && last.audio.recording === "yes"
    ? pass("recording just before the tap")
    : unknown(`call ${c} was not seen with the microphone on just before the ${button} tap`, again);

  const own = call.liveTap(button === "End" ? "end" : "block");
  const took = call.ended && (own ? { from: call.ended.line.t - own.line.t, to: call.ended.line.t - own.line.t } : sinceUntil(tap, call.ended.at));
  const inTime = took ? atMost(took, RELEASE_MS) : "UNKNOWN";
  const ended = took && took.to < 0 ? fail(`call ${c} had ended ${seconds(-took.to)} s BEFORE the ${button} tap`)
    : took && took.from < 0 ? unknown(`it is not clear that call ${c} ended after the ${button} tap`, again)
    : inTime === "PASS" ? pass("the call ended in time")
    : inTime === "FAIL" ? fail(`the call ended ${seconds(took!.from)} s after the tap`)
    : unknown(`it is not clear that call ${c} ended within 5 s of the tap`, again);

  const horizon = tap.from + MIC_WAIT_MS;
  const until = tap.to + MIC_WAIT_MS;
  const after = seen.filter((d) => d.from >= tap.to && d.from < until);
  const first = after.find(off);
  // Still on after the limit, or on again after it was off.
  const late = after.find((d) => on(d) && d.from < horizon && (d.from >= tap.to + RELEASE_MS || (first !== undefined && d.from >= first.to)));
  if (late) return [wasOn, ended, fail(`microphone or call mode on ${seconds(late.from - tap.from)} s after the ${button} tap`)];
  const inLimit = first !== undefined && first.to <= tap.from + RELEASE_MS;
  const rest = first ? after.filter((d) => d.from >= first.from) : [];
  const clear = seen.filter((d) => d.to >= tap.to && d.from < until && !unread(d));
  const apart = hole(clear, tap.to, until);
  const microphone = after.some((d) => d.audio.mode === "other") ? unknown(`another sound mode was seen after the ${button} tap`, again)
    : !inLimit ?unknown(`no clear sign within 5 s of the ${button} tap that the microphone was released`, again)
    : next < until ? unknown("the next call began before 10 s were over", "wait 15 s before you call again")
    : !rest.every(off) || apart > RELEASE_HOLE_MS ? unknown("not every dump up to 10 s after the tap shows it off", again)
    : pass(`released ${seconds(first.to - tap.from)} s after the ${button} tap, off in ${rest.length} dumps at most ${seconds(apart)} s apart`);
  return [wasOn, ended, microphone];
}

/**
 * Android 10 and 11 name no sound mode. So that this hides no other reason, the microphone stands for the mode
 * there, and the missing mode is a reason of its own: rules 4 to 6 never pass on such a phone.
 */
function inModeTerms(phone: PhoneEvidence, facts: (phone: PhoneEvidence) => Fact[]): Fact[] {
  if (phone.saysMode !== false) return facts(phone);
  const modes = { yes: "communication", no: "normal", unknown: "unknown" } as const;
  const dumps = phone.dumps.map((d) => {
    if (d.audio.mode !== "unknown") return d;
    const speakerOff = d.audio.speakerOff === "no" || d.audio.recording === "unknown" ? d.audio.speakerOff : "yes";
    return { ...d, audio: { ...d.audio, mode: modes[d.audio.recording], speakerOff } };
  });
  return [...facts({ ...phone, dumps }), unknown("this Android does not name the sound mode", "use a phone with Android 12 or later")];
}

/** For each call, the time in which its microphone may be on: from "connecting" to 5 s after "ended" (D-461). */
function micTimes({ stream: { lines, gaps }, stream, calls }: PhoneEvidence): Array<{ c: number; from: Span; to: Span }> {
  const numbers = [...new Set(lines.flatMap(({ line }) => (line.c === null ? [] : [line.c])))];
  const open = numbers.flatMap((c) => {
    const { all, phases, ended } = callOf(stream, c);
    const first = phases.find(({ line }) => line.p === "connecting" || line.p === "connected");
    if (!first) {
      // A ring that nobody answers has no such line: the microphone stays off all through it. But where lines of
      // the call are missing, "connecting" may be among them, and nothing in the call is known.
      const [start, end] = [all[0]!, all.at(-1)!];
      const holed = gaps.some(({ before }) => before >= start.place && before <= end.place + 1) || (start.place === 0 && start.line.n > 1);
      const since = lines[start.place - 1]?.at.from ?? -Infinity;
      const until = ended ? ended.at.to + RELEASE_MS : Infinity;
      return holed ? [{ c, from: { from: since, to: Infinity }, to: { from: since, to: until } }] : [];
    }
    // Lines lost just before "connected" may have held "connecting": since the line before them it is not known.
    const lost = first.line.p === "connected"
      && (gaps.some(({ before }) => before === first.place) || (first.place === 0 && first.line.n > 1));
    const from = lost ? { from: lines[first.place - 1]?.at.from ?? -Infinity, to: first.at.to } : first.at;
    // Without "ended" it is not known how long it may be on.
    const to = ended ? { from: ended.at.from + RELEASE_MS, to: ended.at.to + RELEASE_MS } : { from: from.to, to: Infinity };
    return [{ c, from, to }];
  });
  // Without the lines of the call with Block, what is on after the long call may be that call's: not known.
  const long = open.find((time) => time.c === calls.main);
  if (!long || open.some((time) => time.c === calls.block)) return open;
  return [...open, { c: calls.block, from: long.to, to: { from: long.to.to, to: Infinity } }];
}

/**
 * The looks that lie for certain outside every call's time (with the microphone on in one, rule 7 fails), and how
 * many more may lie outside with it on. A look across a "connecting" line is that call's own.
 */
export function outsideCalls(phone: PhoneEvidence) {
  const open = micTimes(phone);
  const sure = phone.dumps.filter((d) => open.every(({ from, to }) => d.to <= from.from || d.from >= to.to));
  const maybe = phone.dumps.filter((d) => open.every(({ from, to }) => d.to <= from.to || d.to >= to.from));
  const count = (dumps: readonly Dump[], recording: "yes" | "unknown") => dumps.filter((d) => d.audio.recording === recording).length;
  const on = count(sure, "yes");
  return { open, looks: sure.length, on, perhaps: count(maybe, "yes") - on, notRead: count(sure, "unknown") };
}

function onOutside(phone: PhoneEvidence): Fact[] {
  const { looks, on, perhaps } = outsideCalls(phone);
  if (on) return [fail(`microphone on outside the calls, in ${on} of ${looks} looks`)];
  return perhaps ? [unknown("it is not clear that the microphone was on only during the calls", "wait 15 s after each call")] : [];
}

function afterTap(evidence: Evidence, which: Which, b: "end" | "block"): Fact[] {
  const button = b === "end" ? "End" : "Block";
  const tap = firstTap(evidence, which, b);
  if (!tap) return [unknown(`no ${button} tap while the call was connected`, `tap ${button} on a connected call`)];
  return [...eachPhone(evidence, (phone) => inModeTerms(phone, (as) => released(as, which, tap, button))), whoEnded(evidence, which, b)];
}

/** Rule 7: off 10 s after the call, counted from "ended" on each phone. */
function staysOff(phone: PhoneEvidence, which: Which): Fact {
  const c = phone.calls[which];
  const { ended } = callOf(phone.stream, c);
  const again = "wait 15 s after each call with the phone connected";
  if (!ended) return unknown(`the end of call ${c} is not known`, again);
  const next = nextCall(phone, c);
  const until = ended.at.from + MIC_WAIT_MS + MAX_DUMP_GAP_MS;
  const after = { from: ended.at.from + MIC_WAIT_MS, to: ended.at.to + MIC_WAIT_MS };
  const possibly = phone.dumps.filter((d) => mayLie(d, after, moment(until)) && d.to <= next);
  const late = possibly.filter((d) => surelyLies(d, after, moment(Infinity)));
  if (late.some((d) => d.audio.recording === "yes")) return fail(`microphone on 10 s after call ${c}`);
  if (late.length === 0 || possibly.some((d) => d.audio.recording !== "no")) return unknown(`no clear dump 10 s after call ${c}`, again);
  return pass(`microphone off in ${late.length} dumps 10 s after call ${c}`);
}

function server(answer: boolean | null | undefined, yes: string, no: string): Fact {
  if (answer === true) return pass(yes);
  if (answer === false) return fail(no);
  return unknown(`the server was not heard on whether ${yes}`, "keep the server running until the verdict is shown");
}

/** What the server says of a call, besides whether it ended it. */
const ofServer = (said: Evidence["server"], which: Which, call: string): Fact[] => [
  ...(said.missing?.includes(which) ? [unknown(`the server does not know the ${call}`, "keep the server running for both calls")] : []),
  ...(said.early?.includes(which) ? [fail("the server had ended the call before the tap")] : []),
];

/** The result is a HINT (D-450): the readers judge the run. */
export function phoneVerdict(evidence: Evidence): { verdict: Verdict; note: string; rules: RuleResult[] } {
  const tap = firstTap(evidence, "main", "end");
  const said = evidence.server;
  const rules = [
    ...callRules(evidence),
    join(4, eachPhone(evidence, (phone) => inModeTerms(phone, (as) => [duringCall(as, tap)]))),
    join(5, [...afterTap(evidence, "main", "end"), ...ofServer(said, "main", "long call"),
      server(said.mainEnded, "the server ended the call", "the server still had the call after End")]),
    join(6, [...afterTap(evidence, "block", "block"), ...ofServer(said, "block", "call with Block"),
      server(said.blockEnded, "the server ended the blocked call", "the server still had the call after Block"),
      server(said.newCallRefused, "the server refused a new call", "after Block the server still allowed a new call")]),
    join(7, eachPhone(evidence, (phone) => [staysOff(phone, "main"), staysOff(phone, "block"), ...onOutside(phone)])),
  ];
  return {
    verdict: worst(rules.map((r) => r.verdict)),
    note: "Two reviewers decide with the recorded numbers.",
    rules: rules.map((r) => ({ ...r, sentence: `Hint: ${r.sentence}` })),
  };
}
