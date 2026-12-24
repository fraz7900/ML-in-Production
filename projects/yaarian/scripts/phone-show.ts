/**
 * The table of a record (T-039 S4.4d2, D-450): per phone and rule of the harness design, section 4, what was seen,
 * how often, the largest gap, the worst value and what is missing. It judges nothing. The hint of the program
 * stands below it, never above. Lines and dumps are read with the same readers that wrote the record.
 *
 * A reader must not be able to take a bad call for a good one: every row says until when it looked, no value is
 * rounded over its limit, and what a rule forbids or was not seen has its own line that starts with "!!".
 */
import { readFileSync } from "node:fs";

import { z } from "zod";

import { callOf, closedByTap, firstTap, moment, talkEnd, type Call, type Dump, type Evidence, type PhoneEvidence, type Span } from "./phone-fact.js";
import { readPhoneStream } from "./phone-line.js";
import { FIRST_API_THAT_SAYS } from "./phone-record.js";
import { phoneVerdict } from "./phone-verdict.js";

const span = z.object({ from: z.number(), to: z.number() });
const answer = z.enum(["yes", "no", "unknown"]);
const dumpEntry = z.union([
  span.extend({ recording: answer, mode: z.enum(["communication", "normal", "other", "unknown"]), speakerOff: answer }),
  span.extend({ failed: z.string().max(40), times: z.number() }),
]);
const serverCall = z.object({ call: z.number(), state: z.string().max(20), createdWall: z.number().nullable(), acceptedWall: z.number().nullable() });
const recordFile = z.object({
  record: z.literal(1),
  start: z.string().max(40),
  commit: z.string().max(40),
  proof: z.string().max(1),
  end: z.string().max(40),
  phones: z.array(z.object({
    phone: z.number(), android: z.string().max(8), api: z.string().max(8), soundModeAndSpeaker: z.string().max(40),
    clock: z.object({ drifted: z.boolean() }),
    log: z.object({
      invalidLines: z.number(), notRead: z.string().max(80).optional(),
      readers: z.array(span.extend({ lines: z.number(), end: z.string().max(20) })),
    }),
    widestLine: z.number().nullable(),
    lines: z.array(z.object({ at: span.nullable(), line: z.unknown() })),
    dumps: z.array(dumpEntry),
    portsLost: z.array(z.number()),
  })),
  server: z.object({
    asked: z.string().max(10), reason: z.string().max(80).optional(), lastRead: span.optional(),
    changes: z.array(z.object({ at: span, asFound: z.boolean().optional(), calls: z.array(serverCall), blockStands: z.boolean() })),
  }),
});
type RecordFile = z.infer<typeof recordFile>;
/** A run in which a clock was set has no times, so there is nothing to put in a table (D-457). */
const disturbedFile = z.object({ record: z.literal(1), disturbed: z.object({ reason: z.string().max(60) }) });
type Phone = RecordFile["phones"][number];

const ms = ({ from, to }: Span): Span => ({ from: from * 1000, to: to * 1000 });

/** A line whose time on the computer's clock is not known may lie anywhere in the run. */
const ANY_TIME: Span = { from: 0, to: Number.MAX_SAFE_INTEGER };
const placed = (at: Span) => at.from > 0 && at.to < ANY_TIME.to;

function phoneEvidence(phone: Phone): PhoneEvidence {
  const lines = phone.lines.map(({ at, line }) => ({ at: at ? ms(at) : ANY_TIME, text: `YHARNESS1 ${JSON.stringify(line)}` }));
  const stream = { ...readPhoneStream(lines), invalid: phone.log.invalidLines };
  const dumps: Dump[] = phone.dumps.flatMap((d) => ("failed" in d ? [] : [{ ...ms(d), audio: { recording: d.recording, mode: d.mode, speakerOff: d.speakerOff } }]));
  // The long call is the first that was connected, the call with Block the last.
  const connected = [...new Set(stream.lines.flatMap(({ line }) => (line.k === "phase" && line.p === "connected" && line.c !== null ? [line.c] : [])))];
  const main = connected[0] ?? 1;
  return { stream, dumps, calls: { main, block: connected.length > 1 ? connected.at(-1)! : main + 1 } };
}

/** What the hint is given. The server's answers count only if they were read after what they are about. */
export function evidenceOf(record: RecordFile): Evidence {
  const phones = record.phones.map(phoneEvidence);
  const { changes, lastRead } = record.server;
  const last = changes.at(-1);
  const readAfter = (time: number) => last !== undefined && lastRead !== undefined && lastRead.from * 1000 > time;
  const accepted = last?.calls.filter((call) => call.acceptedWall !== null) ?? [];
  const ended = (which: "main" | "block") => {
    const call = which === "main" ? accepted[0] : accepted.length > 1 ? accepted.at(-1) : undefined;
    const times = phones.flatMap((phone) => callOf(phone.stream, phone.calls[which]).ended?.at.to ?? []);
    if (!call || times.length === 0 || !readAfter(Math.max(...times))) return null;
    return call.state !== "ringing" && call.state !== "accepted";
  };
  const tap = firstTap({ phones, server: {} }, "block", "block");
  return {
    phones,
    // A new call was not tried: the server refuses one while a block stands, and that is what was read.
    server: { mainEnded: ended("main"), blockEnded: ended("block"), newCallRefused: tap && readAfter(tap.to) ? last!.blockStands : null },
  };
}

/** The limits of the accepted rules, in ms. `window` has the 0.5 s forgiven; `stand` only marks a line. */
// `long` holds for each phone, `longest` for at least one of the two.
const LIMIT = { long: 298_000, longest: 300_000, window: 15_500, dump: 5_000, release: 5_000, unseen: 4_000, stand: 15_000, lost: 3 };

const sec = (value: number) => (value / 1000).toFixed(1);
const three = (value: number) => Number(value.toPrecision(3));
const count = <T>(items: readonly T[], test: (item: T) => boolean) => items.filter(test).length;
const widest = (values: readonly number[]) => (values.length ? Math.max(...values) : 0);
const longest = (marks: readonly number[]) => widest(marks.slice(1).map((mark, i) => mark - marks[i]!));

/** A time beside its limit, judged before it is rounded, so that no miss looks met. */
function beside(time: number, limit: number, atLeast = false) {
  const kept = atLeast ? time >= limit : time <= limit;
  const close = Math.abs(time - limit) <= limit * 0.02 ? ", close to the limit" : "";
  return { kept, says: `${(time / 1000).toFixed(3)} s (${atLeast ? "at least" : "at most"} ${limit / 1000} s: ${kept ? "kept" : "NOT KEPT"}${close})` };
}

/** Rows of the table, and what a reader must not overlook among them: forbidden by a rule, or not seen. */
interface Part { rows: string[]; faults: string[] }
const part = (rows: string[], faults: ReadonlyArray<string | false | 0 | undefined> = []): Part =>
  ({ rows, faults: faults.filter((fault): fault is string => typeof fault === "string") });

/** The longest time from `from` to `to` without a look: a dump looked at some moment between its start and end. */
const withoutLook = (dumps: readonly Dump[], from: number, to: number) => {
  const looks = [{ from, to: from }, ...dumps, { from: to, to }];
  return widest(looks.slice(1).map((look, i) => Math.min(look.to, to) - Math.max(looks[i]!.from, from)));
};
const notRead = ({ audio }: Dump) => audio.recording === "unknown" || audio.mode === "unknown";

type Button = "end" | "block";
type Tap = Span & { phone: number };
type Reading = Call["readings"][number]["line"];
const named = (b: Button) => (b === "end" ? "End" : "Block");

/** The end of the talking on this phone's clock: the tap, or without one the end of the call or its last reading. */
const until = (call: Call, tap: Span | undefined, b: Button): Span => talkEnd(call, tap, call.liveTap(b))
  ?? moment(call.liveTap(b)?.line.t ?? call.ended?.line.t ?? widest(call.readings.map(({ line }) => line.t)));
const readingsUpTo = (call: Call, to: number) => call.readings.map(({ line }) => line).filter((r) => r.t <= to);

/** A value may be good and old: until when this phone was looked at before the tap, and how long not at all. */
function lookedUntil(phone: PhoneEvidence, c: number, tap: Tap | undefined, b: Button): Part {
  const call = callOf(phone.stream, c);
  const name = `looked until  call ${c}, ${tap ? `to the ${named(b)} tap` : `no ${named(b)} tap seen`}:`;
  const { connected } = call;
  if (!connected) return part([`${name} nothing: no connected call`], [`call ${c} (the one with ${named(b)}) is not in this phone's record`]);
  const to = until(call, tap, b).to;
  const times = [connected.line.t, ...readingsUpTo(call, to).map((r) => r.t), to];
  const readings = beside(longest(times), LIMIT.window);
  const last = times.length > 2 ? `${sec(to - times.at(-2)!)} s before it` : "not seen";
  const faults = [!readings.kept && `call ${c}, before the ${named(b)} tap: no reading for ${readings.says}`];
  if (!tap || !placed(tap) || !placed(connected.at)) return part([`${name} last reading ${last}, longest without one ${readings.says}; dumps: not known`], faults);
  const inside = phone.dumps.filter((d) => d.from >= connected.at.to && d.to <= tap.from);
  const dumps = beside(withoutLook(inside, connected.at.to, tap.from), LIMIT.dump);
  const dump = inside.length ? `${sec(tap.to - inside.at(-1)!.to)} s before it` : "not seen";
  return part(
    [`${name} last reading ${last}, longest without one ${readings.says}; last dump ${dump}, longest without one ${dumps.says}`],
    [...faults, !dumps.kept && `call ${c}, before the ${named(b)} tap: no dump for ${dumps.says}`],
  );
}

/** The longest time from `from` to `to` in which a count, that began at nothing, was not seen to rise. */
function counted(readings: readonly Reading[], field: "bytesUp" | "bytesDown" | "energy", from: number, to: number) {
  const known = readings.flatMap((r) => (r[field] === null ? [] : [{ t: r.t, value: r[field] }]));
  const rises = known.filter((r, i) => r.value > (known[i - 1]?.value ?? 0)).map((r) => r.t);
  return {
    known,
    fell: count(known, (r) => r.value < (known[known.indexOf(r) - 1]?.value ?? 0)),
    unknown: readings.length - known.length,
    stand: longest([from, ...rises, to]),
    since: rises.length ? to - rises.at(-1)! : undefined,
  };
}

/** A count that fell: the connection may have been replaced, and that stretch is not known. */
function fallen(call: Call, c: number, to: number): string[] {
  const readings = readingsUpTo(call, to);
  const falls = ([["bytesUp", "sent bytes"], ["bytesDown", "received bytes"], ["energy", "sound energy"]] as const)
    .flatMap(([field, what]) => {
      const { fell } = counted(readings, field, 0, to);
      return fell ? [`${what} ${fell} time${fell > 1 ? "s" : ""}`] : [];
    });
  return falls.length ? [`call ${c}: a count fell (${falls.join(", ")}); that stretch is not known`] : [];
}

/** Rules 2 and 3 of the long call. */
function talking(phone: PhoneEvidence, c: number, tap: Span | undefined): Part {
  const call = callOf(phone.stream, c);
  const { connected } = call;
  if (!connected) return part(["2 transport  nothing: no connected call", "3 sound      nothing: no connected call"]);
  const start = connected.line.t;
  const to = until(call, tap, "end").to;
  const all = readingsUpTo(call, to);
  const way = (direction: "up" | "down") => {
    const known = all.flatMap((r) => r[direction] ?? []);
    const others = known.filter((t) => t.proto !== "tcp" || t.port !== 17_881).map((t) => `${t.proto} ${t.port}`);
    const listed = [...new Set(others)].map((other) => `${other} x${count(others, (o) => o === other)}`).join(", ");
    return {
      says: `${direction}: ${known.length} of ${all.length} known, ${known.length - others.length} tcp 17881${listed ? `, other: ${listed}` : ""}`,
      faults: [
        others.length > 0 && `call ${c}: ${others.length} readings ${direction} were not tcp 17881: ${listed}`,
        known.length < 48 && `call ${c}: only ${known.length} readings ${direction} know the transport (48 are needed)`,
      ],
    };
  };
  const bytes = (field: "bytesUp" | "bytesDown", what: string) => {
    const { known, unknown, stand } = counted(all, field, start, to);
    if (known.length < 2) return { says: `not known (${unknown} unknown)`, fault: `call ${c}: the ${what} are not known` };
    const worst = beside(stand, LIMIT.window);
    return { says: `${worst.says}${unknown ? ` (${unknown} unknown)` : ""}`, fault: !worst.kept && `call ${c}: the ${what} did not grow for ${worst.says}` };
  };
  const [up, down, sent, received] = [way("up"), way("down"), bytes("bytesUp", "sent bytes"), bytes("bytesDown", "received bytes")];
  const gap = beside(longest([start, ...all.map((r) => r.t), to]), LIMIT.window);
  const { known, unknown, since } = counted(all, "energy", start, to);
  const energy = known.length ? `from ${three(known[0]!.value)} to ${three(known.at(-1)!.value)}` : "never known";
  const rose = since === undefined ? "never rose" : `last rose ${sec(since)} s before the end of the talking`;
  const taps = call.taps("hear").map(({ line }) => `+${sec(line.t - start)} s`);
  return part([
    `2 transport  ${up.says}; ${down.says}`,
    `3 sound      ${all.length} readings, largest gap between readings ${gap.says}; bytes without growth at most ${sent.says} up, ${received.says} down`,
    `  energy     ${energy}, ${rose}, not known in ${unknown} readings; "I hear" taps: ${taps.join(", ") || "none"}`,
  ], [
    ...up.faults, ...down.faults, sent.fault, received.fault,
    known.length === 0 ? `call ${c}: the sound energy was never known` : since === undefined
      ? `call ${c}: the sound energy never rose` : since > LIMIT.stand
        && `call ${c}: the sound energy last rose ${sec(since)} s before the end of the talking (rule 3 asks a rise in the last 60 s)`,
    ...fallen(call, c, to),
  ]);
}

/** "The microphone is never off" holds for both calls. */
function microphone(phone: PhoneEvidence, taps: Array<Tap | undefined>): Part {
  const said = ([["main", "end"], ["block", "block"]] as const).map(([which, b], i) => {
    const call = callOf(phone.stream, phone.calls[which]);
    const all = readingsUpTo(call, until(call, taps[i], b).to);
    return { c: phone.calls[which], on: count(all, (r) => r.mic === true), off: count(all, (r) => r.mic === false), unknown: count(all, (r) => r.mic === null) };
  });
  const [long, short] = said as [(typeof said)[number], (typeof said)[number]];
  const off = long.off + short.off;
  const unknown = long.unknown + short.unknown;
  return part(
    [`  microphone ${said.map((s) => `call ${s.c}: said on in ${s.on}, off in ${s.off}, not known in ${s.unknown}`).join("; ")}`],
    [
      off > 0 && `the app said its microphone was OFF: in ${long.off} readings of call ${long.c}, ${short.off} of call ${short.c}`,
      unknown > 0 && `the app did not know its microphone: in ${long.unknown} readings of call ${long.c}, ${short.unknown} of call ${short.c}`,
      ...(said[1]!.c !== said[0]!.c ? fallen(callOf(phone.stream, short.c), short.c, until(callOf(phone.stream, short.c), taps[1], "block").to) : []),
    ],
  );
}

/** Rule 4: the dumps certainly inside the talking, from 3 s after "connected" to the End tap or the end. */
function duringCall(phone: PhoneEvidence, c: number, tap: Span | undefined, saysMode: boolean): Part {
  const { connected, ended } = callOf(phone.stream, c);
  const cannot = (why: string) => part([`4 dumps      nothing: ${why}`], [`call ${c}: the dumps during it cannot be judged, ${why}`]);
  if (!connected || !ended) return cannot("the start or the end of the call is not known");
  if (!placed(connected.at) || !placed(ended.at)) return cannot("the time of the start or the end of the call is not known");
  const from = connected.at.to + 3_000;
  const to = Math.min(tap?.from ?? Infinity, ended.at.from);
  const inside = phone.dumps.filter((d) => d.from >= from && d.to <= to);
  const off = count(inside, (d) => d.audio.recording === "no");
  const speaker = count(inside, (d) => d.audio.speakerOff === "no");
  const other = count(inside, (d) => d.audio.mode === "normal" || d.audio.mode === "other");
  const unread = count(inside, (d) => d.audio.recording === "unknown" || (saysMode && (d.audio.mode === "unknown" || d.audio.speakerOff === "unknown")));
  return part(
    [`4 dumps      ${inside.length} dumps, at most ${sec(withoutLook(inside, from, to))} s without a look; recording no: ${off}`
    + `; not communication mode: ${count(inside, (d) => d.audio.mode !== "communication")}; speaker on: ${speaker}`
    + `; not understood: ${count(inside, (d) => notRead(d) || d.audio.speakerOff === "unknown")}`],
    [
      off > 0 && `call ${c}: ${off} dumps show no recording`,
      other > 0 && `call ${c}: ${other} dumps show another sound mode than communication`,
      speaker > 0 && `call ${c}: ${speaker} dumps show the speaker on`,
      unread > 0 && `call ${c}: ${unread} dumps were not understood`,
    ],
  );
}

/** Rules 5 and 6: what was seen around the tap that ended this call. */
function ending(phone: PhoneEvidence, c: number, tap: Tap | undefined, rule: number, b: Button, saysMode: boolean): Part {
  const call = callOf(phone.stream, c);
  const button = named(b);
  const row = `${rule} ${button.padEnd(11)}`;
  if (!tap) return part([`${row}no ${button} tap was seen while a call was connected`], [`no ${button} tap was seen while a call was connected`]);
  const own = call.liveTap(b);
  const { ended } = call;
  const known = own ? true : placed(tap) && ended !== undefined && placed(ended.at);
  const after = ended && known ? beside(own ? ended.line.t - own.line.t : ended.at.to - tap.from, LIMIT.release) : undefined;
  const took = !ended ? "this phone did not say that it ended"
    : after ? `this phone ended ${after.says} after it` : "this phone ended, how long after it is not known";
  // What the hint cannot see: a connection or a microphone that was already dead at the tap.
  const [x, y] = readingsUpTo(call, own?.line.t ?? ended?.line.t ?? 0).slice(-2);
  const why = ended?.line.why;
  // "lost" is how the other phone's closed room may look: just after the tap, with bytes that still rose until then.
  const rose = (field: "bytesUp" | "bytesDown") => x !== undefined && y !== undefined && (y[field] ?? 0) > (x[field] ?? Infinity);
  const ordinary = why === "local" || why === "remote" || (why === "lost" && closedByTap(call, tap, b) === "PASS" && rose("bytesUp") && rose("bytesDown"));
  const faults = [
    !ended && `call ${c}: this phone did not say that it ended`,
    after && !after.kept && `call ${c} ended ${after.says} after the ${button} tap`,
    !!why && !ordinary && `call ${c} ended as "${why}"`,
  ];
  const grown = (p: number | null | undefined, q: number | null | undefined) =>
    (p === null || p === undefined || q === null || q === undefined ? "not known" : `${q > p ? "rose" : "did not rise"}, ${three(p)} to ${three(q)}`);
  const readings = `  last readings before the ${button} tap: ${x && y
    ? `sent bytes ${grown(x.bytesUp, y.bytesUp)}; received bytes ${grown(x.bytesDown, y.bytesDown)}; sound energy ${grown(x.energy, y.energy)}`
    : "fewer than two"}`;
  const tapped = `${row}${button} tapped at ${placed(tap) ? sec(tap.from) : "a time not known"} on phone ${tap.phone}; ${took}; `;
  if (!placed(tap)) return part([`${tapped}the dumps around it cannot be placed`, readings], [...faults, `call ${c}: the dumps around the ${button} tap cannot be placed`]);
  // Android 10 and 11 name no sound mode, so there the microphone alone says it.
  const isOff = ({ audio }: Dump) => audio.recording === "no" && (audio.mode === "normal" || (!saysMode && audio.mode === "unknown"));
  const isOn = ({ audio }: Dump) => audio.recording === "yes" || audio.mode === "communication";
  const before = phone.dumps.filter((d) => d.to <= tap.from).slice(-3);
  const seen = phone.dumps.filter((d) => d.from >= tap.to && d.from < tap.from + 10_000);
  const first = seen.find(isOff);
  const off = first && beside(first.to - tap.from, LIMIT.release);
  const wrong = seen.find((d) => isOn(d) && (d.from >= tap.to + LIMIT.release || (first !== undefined && d.from >= first.to)));
  const unseen = beside(withoutLook(seen, tap.to, tap.from + 10_000), LIMIT.unseen);
  const unread = count(seen, (d) => d.audio.recording === "unknown" || (saysMode && d.audio.mode === "unknown"));
  return part([
    `${tapped}last dumps before: ${before.map((d) => d.audio.recording).join(" ") || "none"}`
    + `; first off ${off ? `${off.says} after` : "not seen"}; on 5 to 10 s after: ${count(seen, (d) => isOn(d) && d.from >= tap.to + LIMIT.release)}`
    + `; ${seen.length} dumps in the 10 s after, longest without a look ${unseen.says}, not understood ${count(seen, notRead)}`,
    readings,
  ], [
    ...faults,
    before.at(-1)?.audio.recording !== "yes" && `call ${c}: the microphone was not seen on just before the ${button} tap`,
    !off ? `call ${c}: the microphone was not seen off after the ${button} tap`
      : !off.kept && `call ${c}: the microphone was first seen off ${off.says} after the ${button} tap`,
    wrong && `call ${c}: microphone or call mode ${first && wrong.from >= first.to ? "ON AGAIN" : "still on"} ${sec(wrong.from - tap.from)} s after the ${button} tap`,
    !unseen.kept && `call ${c}: nobody looked for ${unseen.says} in the 10 s after the ${button} tap`,
    unread > 0 && `call ${c}: ${unread} dumps after the ${button} tap were not understood`,
  ]);
}

/** Rule 7, about the microphone only: dumps 10 to 15 s after the call. */
function afterCalls(phone: PhoneEvidence): Part {
  const one = (which: "main" | "block") => {
    const c = phone.calls[which];
    const { ended } = callOf(phone.stream, c);
    const cannot = (why: string) => ({ says: `call ${c}: ${why}`, faults: [`call ${c}: the microphone after it cannot be judged, ${why}`] });
    if (!ended) return cannot("its end is not known");
    if (!placed(ended.at)) return cannot("the time of its end is not known");
    const late = phone.dumps.filter((d) => d.from >= ended.at.to + 10_000 && d.from < ended.at.from + 15_000);
    const on = count(late, (d) => d.audio.recording === "yes");
    const unread = count(late, (d) => d.audio.recording === "unknown");
    return {
      says: `call ${c}: ${late.length} dumps, microphone on in ${on}, not understood ${unread}`,
      faults: [
        late.length === 0 && `call ${c}: no dump 10 to 15 s after it`,
        on > 0 && `call ${c}: the microphone was ON in ${on} dumps 10 to 15 s after it`,
        unread > 0 && `call ${c}: ${unread} dumps 10 to 15 s after it were not understood`,
      ],
    };
  };
  const [long, short] = [one("main"), one("block")];
  return part([`7 after      10 to 15 s after: ${long.says}; ${short.says}`], [...long.faults, ...short.faults]);
}

/** "The app wrote nothing" and "nobody looked" are two things. */
function reading({ log, lines }: Phone): Part {
  const { readers } = log;
  if (readers.length === 0) {
    const says = `the log was not read at any time${log.notRead ? ` (${log.notRead})` : ""}`;
    return part([`  reading    ${says}`], [says]);
  }
  const times = lines.flatMap(({ at }) => (at ? [at] : []));
  return part([`  reading    log read ${readers.map((r) => `from ${r.from.toFixed(1)} to ${r.to.toFixed(1)} (${r.lines} log lines, then: ${r.end})`).join(", ")}; `
    + (times.length ? `lines of the app between ${times[0]!.from.toFixed(1)} and ${times.at(-1)!.to.toFixed(1)}` : "no line of the app with a known time")]);
}

function clock({ clock: { drifted }, lines, widestLine }: Phone): Part {
  const unplaced = count(lines, (line) => !line.at);
  return part(
    [`  clock      of the phone drifted: ${drifted ? "YES" : "no"}; widest line time ${widestLine === null ? "not known" : `${widestLine} s`}; `
    + `lines without a known time ${unplaced}`],
    [
      widestLine !== null && widestLine > 1.5 && `lines are placed only to ${widestLine} s`,
      unplaced > 0 && `${unplaced} lines have no known time`,
    ],
  );
}

/** Rule 0: the rule counts lost lines in each call, so they are told apart. */
function recordRow({ stream, calls }: PhoneEvidence): Part {
  const lost = stream.gaps.reduce((sum, gap) => sum + gap.missing, 0);
  const inCall = (c: number) => {
    const places = callOf(stream, c).all.map(({ place }) => place);
    const [first, last] = [places[0] ?? Infinity, places.at(-1) ?? -Infinity];
    return stream.gaps.filter((g) => g.before >= first && g.before <= last + 1).reduce((sum, g) => sum + g.missing, 0);
  };
  const [long, short] = [inCall(calls.main), inCall(calls.block)];
  return part(
    [`0 record     lines ${stream.lines.length}, invalid ${stream.invalid}, lines lost ${lost} (call ${calls.main}: ${long}, call ${calls.block}: ${short}, outside them: ${lost - long - short})`
    + `${stream.restarted ? "; THE APP WAS STARTED ANEW, only the lines before are here" : ""}${stream.disordered ? "; LINES OUT OF ORDER, only those before are here" : ""}`],
    [
      stream.restarted && "THE APP WAS STARTED ANEW: what it did after that is not in the record",
      stream.disordered && "LINES OUT OF ORDER: what came after is not in the record",
      long > LIMIT.lost && `${long} lines of call ${calls.main} were lost (at most 3)`,
      short > LIMIT.lost && `${short} lines of call ${calls.block} were lost (at most 3)`,
    ],
  );
}

const tapOf = (evidence: Evidence, which: "main" | "block", b: Button): Tap | undefined => {
  const tap = firstTap(evidence, which, b);
  const by = evidence.phones.findIndex((of) => callOf(of.stream, of.calls[which]).liveTap(b));
  return tap && { ...tap, phone: by + 1 };
};

/** How long each phone was connected in the long call until the End tap, at the least. Undefined: not known. */
const toEndTap = (evidence: Evidence, phone: PhoneEvidence) => {
  const call = callOf(phone.stream, phone.calls.main);
  const tap = tapOf(evidence, "main", "end");
  const { connected } = call;
  if (!tap || !connected) return undefined;
  const own = call.liveTap("end");
  // From one phone's clock to the other's a time is known only if both its ends are placed.
  const known = (own?.at.from === tap.from && own.at.to === tap.to) || (placed(tap) && placed(connected.at));
  const end = known ? talkEnd(call, tap, own) : undefined;
  return end && end.from - connected.line.t;
};

function calls(evidence: Evidence, phone: PhoneEvidence): Part {
  const numbers = [...new Set(phone.stream.lines.flatMap(({ line }) => (line.c === null ? [] : [line.c])))];
  const each = numbers.map((c) => {
    const { connected, ended } = callOf(phone.stream, c);
    if (!connected) return `call ${c}: never "connected"`;
    return ended ? `call ${c}: ${sec(ended.line.t - connected.line.t)} s from "connected" to "ended", "${ended.line.why}"` : `call ${c}: "ended" not seen`;
  });
  const lasted = toEndTap(evidence, phone);
  const long = lasted === undefined ? undefined : beside(lasted, LIMIT.long, true);
  return part(
    [`1 calls      ${each.join("; ") || "no call was seen connected"}`, `  long call  connected until the End tap: ${long?.says ?? "not known"}`],
    [!long ? "how long the long call was connected until the End tap is not known" : !long.kept && `the long call was connected only ${long.says} until the End tap`],
  );
}

function phoneTable(record: RecordFile, evidence: Evidence, i: number): string[] {
  const seen = record.phones[i]!;
  const phone = evidence.phones[i]!;
  const { main, block } = phone.calls;
  const saysMode = !(Number(seen.api) < FIRST_API_THAT_SAYS);
  const end = tapOf(evidence, "main", "end");
  const blocked = tapOf(evidence, "block", "block");
  const failed = seen.dumps.filter((d) => "failed" in d);
  const times = failed.reduce((sum, d) => sum + ("times" in d ? d.times : 0), 0);
  const parts = [
    lookedUntil(phone, main, end, "end"),
    lookedUntil(phone, block, blocked, "block"),
    recordRow(phone),
    reading(seen),
    clock(seen),
    calls(evidence, phone),
    talking(phone, main, end),
    microphone(phone, [end, blocked]),
    duringCall(phone, main, end, saysMode),
    ending(phone, main, end, 5, "end", saysMode),
    ending(phone, block, blocked, 6, "block", saysMode),
    afterCalls(phone),
    part(
      [`  also       dumps failed ${times} times, the longest stretch ${widest(failed.map((d) => d.to - d.from)).toFixed(1)} s`
      + `; port mappings lost ${seen.portsLost.length ? `at ${seen.portsLost.map((t) => t.toFixed(1)).join(", ")}` : "never"}`],
      [seen.portsLost.length > 0 && "the port mappings were lost (was the cable out?)"],
    ),
  ];
  return [
    `Phone ${seen.phone} (Android ${seen.android}, API ${seen.api}; sound mode and speaker: ${seen.soundModeAndSpeaker})`,
    ...parts.flatMap((p) => p.faults).map((fault) => `  !! ${fault}`),
    ...parts.flatMap((p) => p.rows).map((row) => `  ${row}`),
  ];
}

/** What needs both phones: one was connected 300 s until the End tap, and one says "local", the other "remote". */
function bothPhones(evidence: Evidence): string[] {
  const times = evidence.phones.flatMap((phone) => toEndTap(evidence, phone) ?? []);
  const longer = times.length ? beside(Math.max(...times), LIMIT.longest, true) : undefined;
  const words = (["main", "block"] as const).flatMap((which) => {
    const said = evidence.phones.map((phone) => callOf(phone.stream, phone.calls[which]).ended?.line.why ?? "nothing");
    if ((said.includes("local") && said.includes("remote")) || said.includes("lost")) return [];
    return [`!! the ${which === "main" ? "long call" : "call with Block"} ended as "${said.join('" and "')}": one phone must say "local", the other "remote"`];
  });
  return [
    `Both phones: the longer time connected until the End tap: ${longer?.says ?? "not known"}`,
    ...(longer?.kept ? [] : [`!! neither phone was seen connected for 300 s until the End tap${longer ? `: the longer one ${longer.says}` : ""}`]),
    ...words,
  ];
}

function serverTable({ asked, reason, changes, lastRead }: RecordFile["server"], evidence: Evidence): string[] {
  if (asked !== "yes") {
    return [`Server: not asked (${reason ?? "no reason given"})`, "!! the database was not asked: nothing is known of how the calls ended, or of a block"];
  }
  const last = changes.at(-1);
  // What the first look found may have been so for any time before it.
  const since = (test: (change: (typeof changes)[number]) => boolean) => {
    const found = changes.find(test);
    if (!found) return "never seen";
    const { at, asFound } = found;
    return asFound ? `already at the first look (${at.from.toFixed(1)})` : `first seen between ${at.from.toFixed(1)} and ${at.to.toFixed(1)}`;
  };
  const calls = (last?.calls ?? []).map((call) => `call ${call.call} ${call.state}, `
    + `accepted ${call.acceptedWall === null ? "never" : `at ${call.acceptedWall.toFixed(1)} by the computer's wall clock`}, `
    + `${call.state} ${since((change) => change.calls.some((c) => c.call === call.call && c.state === call.state))}`);
  const tap = tapOf(evidence, "block", "block") ?? tapOf(evidence, "main", "end");
  const late = lastRead !== undefined && tap !== undefined && lastRead.from * 1000 > tap.to;
  const open = last?.calls.filter((call) => call.state === "ringing" || call.state === "accepted") ?? [];
  return [
    `Server: ${calls.join("; ") || "no call"}; ${last?.blockStands ? `a block stands, ${since((change) => change.blockStands)}` : "no block stands"}; `
    + `last read ${lastRead ? `at ${lastRead.from.toFixed(1)}` : "never"}`,
    ...(late ? [] : ["!! the database was not read after the Block tap: what it says of the calls and the block is from before it"]),
    ...(late && !last?.blockStands ? ["!! no block stands between the two accounts"] : []),
    ...(late ? open.map((call) => `!! call ${call.call} is still "${call.state}" at the database`) : []),
  ];
}

/** `--show <file>`: the table and the hint of a record that was written before. */
export function showFile(path: string, print: (line: string) => void): number {
  try {
    for (const line of showRecord(readFileSync(path, "utf8"))) print(line);
    return 0;
  } catch {
    print("This file is not a record of a run that this program can read.");
    return 1;
  }
}

/** The lines of the table and, below it, of the hint. Throws for a file that is not such a record. */
export function showRecord(text: string): string[] {
  const json: unknown = JSON.parse(text);
  if (typeof json === "object" && json !== null && "disturbed" in json) {
    const { reason } = disturbedFile.parse(json).disturbed;
    return [`!! DOES NOT COUNT: ${reason}`, "The program gives no hint: not known. Repeat the run."];
  }
  const record = recordFile.parse(json);
  const evidence = evidenceOf(record);
  const table = [
    `Record of ${record.start}, program ${record.commit}, proof ${record.proof}, ${record.end}. Times are seconds since its start.`,
    'First the lines that start with "!!" and the lines "looked until": a good value that was last seen long before the tap says nothing about the end.',
    ...record.phones.flatMap((_, i) => phoneTable(record, evidence, i)),
    ...bothPhones(evidence),
    ...serverTable(record.server, evidence),
  ];
  return [...table, "", ...hintLines(evidence)];
}

function hintLines(evidence: Evidence): string[] {
  // A line outside a call (before the first one) may be without a time; no rule's time hangs on it.
  const unplaced = count(evidence.phones.flatMap((phone) => phone.stream.lines), ({ at, line }) => line.c !== null && !placed(at));
  // The hint counts in times on the computer's clock; with a time that may be any, its numbers would be nonsense.
  if (unplaced) return [`The program gives no hint: the time of ${unplaced} lines of a call on the computer's clock is not known. Judge by the table.`];
  const hint = phoneVerdict(evidence);
  return [
    `What follows is only a hint of the program (D-450). ${hint.note}`,
    ...hint.rules.map((rule) => `  rule ${rule.rule}: ${rule.verdict}. ${rule.sentence}`),
    `  overall: ${hint.verdict}`,
  ];
}
