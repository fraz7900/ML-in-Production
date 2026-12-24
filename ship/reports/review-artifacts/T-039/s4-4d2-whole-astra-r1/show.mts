/**
 * The table of a record (T-039 S4.4d2, D-450): per phone and rule of the harness design, section 4, what was seen,
 * how often, the largest gap, the worst value and what is missing. It judges nothing. The hint of the program
 * stands below it, never above. Lines and dumps are read with the same readers that wrote the record.
 *
 * A reader must not be able to take a bad call for a good one: every row says until when it looked, no value is
 * rounded over its limit, and what a rule forbids or was not seen has its own line that starts with "!!".
 */
import { readFileSync } from "node:fs";

import { z } from "../../projects/yaarian/node_modules/zod/index.js";

import { callOf, closedByTap, firstTap, moment, talkEnd, type Call, type Dump, type Evidence, type PhoneEvidence, type Span } from "../../projects/yaarian/scripts/phone-fact.ts";
import { readPhoneStream } from "../../projects/yaarian/scripts/phone-line.ts";
import { FIRST_API_THAT_SAYS } from "../../projects/yaarian/scripts/phone-record.ts";
import { outsideCalls, phoneVerdict } from "../../projects/yaarian/scripts/phone-verdict.ts";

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
  const saysMode = !(Number(phone.api) < FIRST_API_THAT_SAYS);
  return { stream, dumps, saysMode, calls: { main, block: connected.length > 1 ? connected.at(-1)! : main + 1 } };
}

/** What the hint is given. The server's answers count only if they were read after what they are about. */
export function evidenceOf(record: RecordFile): Evidence {
  const phones = record.phones.map(phoneEvidence);
  const { changes, lastRead } = record.server;
  const last = changes.at(-1);
  const readAfter = (time: number) => last !== undefined && lastRead !== undefined && lastRead.from * 1000 > time;
  // The server's call is the one it saw accepted when the phones say the call was connected, not the first it had.
  const connectedAt = (which: "main" | "block") => Math.min(...phones.flatMap((phone) => {
    const at = callOf(phone.stream, phone.calls[which]).connected?.at;
    return at && placed(at) ? [at.from] : [];
  }));
  const serverCall = (which: "main" | "block") => {
    const t = connectedAt(which);
    const apart = (call: { acceptedWall: number | null }) => (call.acceptedWall === null ? Infinity : Math.abs(call.acceptedWall * 1000 - t));
    return last?.calls.filter((call) => apart(call) <= SAME_CALL_MS).toSorted((a, b) => apart(a) - apart(b))[0];
  };
  const judged = { main: serverCall("main"), block: serverCall("block") };
  const readAfterEnd = (which: "main" | "block") => {
    const times = phones.flatMap((phone) => callOf(phone.stream, phone.calls[which]).ended?.at.to ?? []);
    return times.length > 0 && readAfter(Math.max(...times));
  };
  const ended = (which: "main" | "block") => {
    const call = judged[which];
    return call && readAfterEnd(which) ? call.state !== "ringing" && call.state !== "accepted" : null;
  };
  const missing = (["main", "block"] as const).filter((which) => readAfterEnd(which) && !judged[which] && connectedAt(which) < Infinity);
  const early = (["main", "block"] as const).filter((which) => {
    const before = firstTap({ phones, server: {} }, which, which === "main" ? "end" : "block");
    const over = changes.find((change) => change.calls.some((c) => c.call === judged[which]?.call && c.state !== "ringing" && c.state !== "accepted"));
    return before !== undefined && placed(before) && over !== undefined && over.at.to * 1000 < before.from;
  });
  const tap = firstTap({ phones, server: {} }, "block", "block");
  return {
    phones,
    // A new call was not tried: the server refuses one while a block stands, and that is what was read.
    server: { mainEnded: ended("main"), blockEnded: ended("block"), newCallRefused: tap && readAfter(tap.to) ? last!.blockStands : null, missing, early },
  };
}

/** The limits of the accepted rules, in ms. `window` has the 0.5 s forgiven; `stand` only marks a line. */
// `long` holds for each phone, `longest` for at least one of the two.
const LIMIT = { long: 298_000, longest: 300_000, window: 15_500, dump: 5_000, release: 5_000, unseen: 4_000, stand: 15_000, lost: 3 };

/** A call that the server saw accepted further than this from "connected" is another call. */
const SAME_CALL_MS = 30_000;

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
  if (!connected) return part([`${name} nothing: no connected call`]);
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

/**
 * The longest time from `from` to `to` in which a count, that began at nothing, was not seen to rise. A rise lies
 * anywhere between the known reading before it and the one that shows it, so a stand is measured as the hint does.
 */
function counted(readings: readonly Reading[], field: "bytesUp" | "bytesDown" | "energy", from: number, to: number) {
  const known = readings.flatMap((r) => (r[field] === null ? [] : [{ t: r.t, value: r[field] }]));
  const rises = known.flatMap((r, i) => (r.value > (known[i - 1]?.value ?? 0) ? [{ a: known[i - 1]?.t ?? from, b: r.t }] : []));
  const [first, last] = [rises[0], rises.at(-1)];
  return {
    known,
    fell: count(known, (r) => r.value < (known[known.indexOf(r) - 1]?.value ?? 0)),
    unknown: readings.length - known.length,
    stand: first ? widest([first.b - from, to - last!.a, ...rises.slice(1).map((rise, i) => rise.b - rises[i]!.a)]) : to - from,
    /** When it last rose, before `to`: at least and at most. */
    since: last && { least: to - last.b, most: to - last.a },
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
    return `${direction}: ${known.length} of ${all.length} known, ${known.length - others.length} tcp 17881${listed ? `, other: ${listed}` : ""}`;
  };
  const bytes = (field: "bytesUp" | "bytesDown") => {
    const { known, unknown, stand } = counted(all, field, start, to);
    if (known.length < 2) return `not known (${unknown} unknown)`;
    return `${beside(stand, LIMIT.window).says}${unknown ? ` (${unknown} unknown)` : ""}`;
  };
  const gap = beside(longest([start, ...all.map((r) => r.t), to]), LIMIT.window);
  const { known, unknown, since } = counted(all, "energy", start, to);
  const energy = known.length ? `from ${three(known[0]!.value)} to ${three(known.at(-1)!.value)}` : "never known";
  const between = since && `between ${sec(since.least)} and ${sec(since.most)} s before the end of the talking`;
  const taps = call.taps("hear").map(({ line }) => {
    const next = call.readings.find((r) => r.line.t >= line.t)?.line;
    const then = next ? `energy then ${next.energy === null ? "not known" : three(next.energy)}` : "no reading after it";
    return `+${sec(line.t - start)} s (${then})`;
  });
  return part([
    `2 transport  ${way("up")}; ${way("down")}`,
    `3 sound      ${all.length} readings, largest gap between readings ${gap.says}; bytes without growth at most ${bytes("bytesUp")} up, ${bytes("bytesDown")} down`,
    `  energy     ${energy}, ${between ? `last rose ${between}` : "never rose"}, not known in ${unknown} readings; "I hear" taps: ${taps.join(", ") || "none"}`,
  ], [
    // The hint asks for a rise in the last 60 s only; a long stand is for the readers.
    !!since && since.most > LIMIT.stand && `call ${c}: the sound energy last rose ${between} (rule 3 asks a rise in the last 60 s)`,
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
  return part(
    [`  microphone ${said.map((s) => `call ${s.c}: said on in ${s.on}, off in ${s.off}, not known in ${s.unknown}`).join("; ")}`],
    // The hint does not look at the counts of the call with Block.
    short.c !== long.c ? fallen(callOf(phone.stream, short.c), short.c, until(callOf(phone.stream, short.c), taps[1], "block").to) : [],
  );
}

/** Rule 4: the dumps certainly inside the talking, from 3 s after "connected" to the End tap or the end. */
function duringCall(phone: PhoneEvidence, c: number, tap: Span | undefined): Part {
  const { connected, ended } = callOf(phone.stream, c);
  const cannot = (why: string) => part([`4 dumps      nothing: ${why}`]);
  if (!connected || !ended) return cannot("the start or the end of the call is not known");
  if (!placed(connected.at) || !placed(ended.at)) return cannot("the time of the start or the end of the call is not known");
  const from = connected.at.to + 3_000;
  const to = Math.min(tap?.from ?? Infinity, ended.at.from);
  const inside = phone.dumps.filter((d) => d.from >= from && d.to <= to);
  return part(
    [`4 dumps      ${inside.length} dumps, at most ${sec(withoutLook(inside, from, to))} s without a look; recording no: ${count(inside, (d) => d.audio.recording === "no")}`
    + `; not communication mode: ${count(inside, (d) => d.audio.mode !== "communication")}; speaker on: ${count(inside, (d) => d.audio.speakerOff === "no")}`
    + `; not understood: ${count(inside, (d) => notRead(d) || d.audio.speakerOff === "unknown")}`],
  );
}

/** Rules 5 and 6: what was seen around the tap that ended this call. */
function ending(phone: PhoneEvidence, c: number, tap: Tap | undefined, rule: number, b: Button, saysMode: boolean): Part {
  const call = callOf(phone.stream, c);
  const button = named(b);
  const row = `${rule} ${button.padEnd(11)}`;
  if (!tap) return part([`${row}no ${button} tap was seen while a call was connected`]);
  const own = call.liveTap(b);
  const { ended } = call;
  const known = own ? true : placed(tap) && ended !== undefined && placed(ended.at);
  // The latest it can have ended: below nothing, it had ended before the tap for certain.
  const late = ended && known ? (own ? ended.line.t - own.line.t : ended.at.to - tap.from) : undefined;
  const took = !ended ? "this phone did not say that it ended"
    : late === undefined ? "this phone ended, how long after it is not known"
    : late < 0 ? `this phone ended ${sec(-late)} s BEFORE it` : `this phone ended ${beside(late, LIMIT.release).says} after it`;
  // What the hint cannot see: a connection or a microphone that was already dead at the tap.
  const [x, y] = readingsUpTo(call, own?.line.t ?? ended?.line.t ?? 0).slice(-2);
  // Whatever word the call ended with: the sound may die and the person tap a little later. With two readings that
  // are not both known, only a call that wrote "lost" at the tap is marked.
  const bothKnown = (["bytesUp", "bytesDown"] as const).every((field) => x?.[field] != null && y?.[field] != null);
  const rose = bothKnown && y!.bytesUp! > x!.bytesUp! && y!.bytesDown! > x!.bytesDown!;
  const lostAtTap = ended?.line.why === "lost" && closedByTap(call, tap, b) === "PASS";
  const stood = ended !== undefined && (bothKnown ? !rose : lostAtTap);
  const faults = [stood && `call ${c}: the bytes did not rise in the last readings before the ${button} tap (the call ended as "${ended.line.why}")`];
  const grown = (p: number | null | undefined, q: number | null | undefined) =>
    (p === null || p === undefined || q === null || q === undefined ? "not known" : `${q > p ? "rose" : "did not rise"}, ${three(p)} to ${three(q)}`);
  const readings = `  last readings before the ${button} tap: ${x && y
    ? `sent bytes ${grown(x.bytesUp, y.bytesUp)}; received bytes ${grown(x.bytesDown, y.bytesDown)}; sound energy ${grown(x.energy, y.energy)}`
    : "fewer than two"}`;
  const tapped = `${row}${button} tapped at ${placed(tap) ? sec(tap.from) : "a time not known"} on phone ${tap.phone}; ${took}; `;
  if (!placed(tap)) return part([`${tapped}the dumps around it cannot be placed`, readings], faults);
  // Android 10 and 11 name no sound mode, so there the microphone alone says it.
  const isOff = ({ audio }: Dump) => audio.recording === "no" && (audio.mode === "normal" || (!saysMode && audio.mode === "unknown"));
  const isOn = ({ audio }: Dump) => audio.recording === "yes" || audio.mode === "communication";
  const before = phone.dumps.filter((d) => d.to <= tap.from).slice(-3);
  const seen = phone.dumps.filter((d) => d.from >= tap.to && d.from < tap.from + 10_000);
  const first = seen.find(isOff);
  const off = first && beside(first.to - tap.from, LIMIT.release);
  const unseen = beside(withoutLook(seen, tap.to, tap.from + 10_000), LIMIT.unseen);
  return part([
    `${tapped}last dumps before: ${before.map((d) => d.audio.recording).join(" ") || "none"}`
    + `; first off ${off ? `${off.says} after` : "not seen"}; on 5 to 10 s after: ${count(seen, (d) => isOn(d) && d.from >= tap.to + LIMIT.release)}`
    + `; ${seen.length} dumps in the 10 s after, longest without a look ${unseen.says}, not understood ${count(seen, notRead)}`,
    readings,
  ], [...faults, !unseen.kept && `call ${c}: nobody looked for ${unseen.says} in the 10 s after the ${button} tap`]);
}

/** Rule 7, about the microphone only: dumps 10 to 15 s after the call. */
function afterCalls(phone: PhoneEvidence): Part {
  const one = (which: "main" | "block") => {
    const c = phone.calls[which];
    const { ended } = callOf(phone.stream, c);
    if (!ended) return `call ${c}: its end is not known`;
    if (!placed(ended.at)) return `call ${c}: the time of its end is not known`;
    const late = phone.dumps.filter((d) => d.from >= ended.at.to + 10_000 && d.from < ended.at.from + 15_000);
    const on = count(late, (d) => d.audio.recording === "yes");
    return `call ${c}: ${late.length} dumps, microphone on in ${on}, not understood ${count(late, (d) => d.audio.recording === "unknown")}`;
  };
  const { open, looks, on, notRead: unread } = outsideCalls(phone);
  // Between the calls' times, from the first look to the last.
  let at = phone.dumps[0]?.from ?? 0;
  const stretches: number[] = [];
  for (const { from, to } of [...open, { from: moment(phone.dumps.at(-1)?.to ?? 0), to: moment(Infinity) }].toSorted((a, b) => a.from.from - b.from.from)) {
    if (from.from > at) stretches.push(withoutLook(phone.dumps, at, from.from));
    at = Math.max(at, to.to);
  }
  return part([
    `7 after      10 to 15 s after: ${one("main")}; ${one("block")}`,
    `  outside calls (before "connecting", or 5 s past "ended") ${looks} looks, microphone on in ${on}, not understood ${unread}, longest without a look ${sec(widest(stretches))} s`,
  ]);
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
  return part(
    [`  clock      of the phone drifted: ${drifted ? "YES" : "no"}; widest line time ${widestLine === null ? "not known" : `${widestLine} s`}; `
    + `lines without a known time ${count(lines, (line) => !line.at)}`],
    [widestLine !== null && widestLine > 1.5 && `lines are placed only to ${widestLine} s`],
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
      long > LIMIT.lost && `${long} lines of call ${calls.main} were lost (at most 3)`,
      short > LIMIT.lost && `${short} lines of call ${calls.block} were lost (at most 3)`,
    ],
  );
}

const tapOf = (evidence: Evidence, which: "main" | "block", b: Button): Tap | undefined => {
  const tap = firstTap(evidence, which, b);
  // The phone that tapped FIRST.
  const times = evidence.phones.map((of) => callOf(of.stream, of.calls[which]).liveTap(b)?.at.from ?? Infinity);
  return tap && { ...tap, phone: times.indexOf(Math.min(...times)) + 1 };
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
    if (!connected) return `call ${c}: never "connected"${ended ? `, "ended" as "${ended.line.why}"` : ""}`;
    return ended ? `call ${c}: ${sec(ended.line.t - connected.line.t)} s from "connected" to "ended", "${ended.line.why}"` : `call ${c}: "ended" not seen`;
  });
  const lasted = toEndTap(evidence, phone);
  const long = lasted === undefined ? undefined : beside(lasted, LIMIT.long, true);
  return part([`1 calls      ${each.join("; ") || "no call was seen connected"}`, `  long call  connected until the End tap: ${long?.says ?? "not known"}`]);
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
    duringCall(phone, main, end),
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

/** What needs both phones: one was connected 300 s until the End tap. */
function bothPhones(evidence: Evidence): string[] {
  const times = evidence.phones.flatMap((phone) => toEndTap(evidence, phone) ?? []);
  const longer = times.length ? beside(Math.max(...times), LIMIT.longest, true) : undefined;
  return [`Both phones: the longer time connected until the End tap: ${longer?.says ?? "not known"}`];
}

function serverTable({ asked, reason, changes, lastRead }: RecordFile["server"]): string[] {
  if (asked !== "yes") return [`Server: not asked (${reason ?? "no reason given"})`];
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
  return [
    `Server: ${calls.join("; ") || "no call"}; ${last?.blockStands ? `a block stands, ${since((change) => change.blockStands)}` : "no block stands"}; `
    + `last read ${lastRead ? `at ${lastRead.from.toFixed(1)}` : "never"}`,
  ];
}

const RULES = ["record", "long call", "transport", "sound", "during the call", "End", "Block", "after"];

/** A line of a call without a time: no rule's time can be counted then. A line outside a call does no harm. */
const unplacedInCalls = (evidence: Evidence) =>
  count(evidence.phones.flatMap((phone) => phone.stream.lines), ({ at, line }) => line.c !== null && !placed(at));

/** The marks come from the hint's rules (D-459): a line for everything a rule does not let pass, in the page's order. */
function ruleMarks(evidence: Evidence): string[] {
  const unplaced = unplacedInCalls(evidence);
  if (unplaced) return [`!! no rule is judged: the time of ${unplaced} lines of a call on the computer's clock is not known`];
  return phoneVerdict(evidence).rules.flatMap(({ rule, open }) => open.map((says) => `!! rule ${rule} (${RULES[rule]}): ${says.split("; next time ")[0]}`));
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
    ...ruleMarks(evidence).slice(1),
    'First the lines that start with "!!" and the lines "looked until": a good value that was last seen long before the tap says nothing about the end.',
    ...record.phones.flatMap((_, i) => phoneTable(record, evidence, i)),
    ...bothPhones(evidence),
    ...serverTable(record.server),
  ];
  return [...table, "", ...hintLines(evidence)];
}

function hintLines(evidence: Evidence): string[] {
  const unplaced = unplacedInCalls(evidence);
  // The hint counts in times on the computer's clock; with a time that may be any, its numbers would be nonsense.
  if (unplaced) return [`The program gives no hint: the time of ${unplaced} lines of a call on the computer's clock is not known. Judge by the table.`];
  const hint = phoneVerdict(evidence);
  return [
    `What follows is only a hint of the program (D-450). ${hint.note}`,
    ...hint.rules.map((rule) => `  rule ${rule.rule}: ${rule.verdict}. ${rule.sentence}`),
    `  overall: ${hint.verdict}`,
  ];
}
