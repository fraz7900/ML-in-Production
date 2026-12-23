/**
 * The table of a record (T-039 S4.4d2, D-450): per phone and rule of the harness design, section 4, what was seen,
 * how often, the largest gap, the worst value and what is missing. It judges nothing. The hint of the program
 * stands below it, never above. Lines and dumps are read with the same readers that wrote the record.
 */
import { readFileSync } from "node:fs";

import { z } from "zod";

import { callOf, firstTap, type Call, type Dump, type Evidence, type PhoneEvidence, type Span } from "./phone-fact.js";
import { readPhoneStream } from "./phone-line.js";
import { phoneVerdict } from "./phone-verdict.js";

const span = z.object({ from: z.number(), to: z.number() });
const answer = z.enum(["yes", "no", "unknown"]);
const dumpEntry = z.union([
  span.extend({ recording: answer, mode: z.enum(["communication", "normal", "other", "unknown"]), speakerOff: answer }),
  span.extend({ failed: z.string().max(40), times: z.number() }),
]);
const serverCall = z.object({ call: z.number(), state: z.string().max(20), created: z.number().nullable(), accepted: z.number().nullable() });
const recordFile = z.object({
  record: z.literal(1),
  start: z.string().max(40),
  commit: z.string().max(40),
  proof: z.string().max(1),
  end: z.string().max(40),
  phones: z.array(z.object({
    phone: z.number(), android: z.string().max(8), api: z.string().max(8), soundModeAndSpeaker: z.string().max(40),
    // `drifted`, `untrustedFrom` and `readers` are not in every file; the table says so where they are missing.
    clock: z.object({ jumped: z.boolean(), drifted: z.boolean().optional(), untrustedFrom: z.number().nullable().optional() }),
    log: z.object({
      read: z.string().max(80), invalidLines: z.number(),
      readers: z.array(span.extend({ lines: z.number() })).optional(),
    }),
    widestLine: z.number().nullable(),
    lines: z.array(z.object({ at: span.nullable(), line: z.unknown() })),
    dumps: z.array(dumpEntry),
    portsLost: z.array(z.number()),
  })),
  server: z.object({
    asked: z.string().max(10), reason: z.string().max(80).optional(), lastRead: span.optional(),
    changes: z.array(z.object({ at: span, calls: z.array(serverCall), blockStands: z.boolean() })),
  }),
});
type RecordFile = z.infer<typeof recordFile>;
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
  const accepted = last?.calls.filter((call) => call.accepted !== null) ?? [];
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

const sec = (value: number) => (value / 1000).toFixed(1);
const count = <T>(items: readonly T[], test: (item: T) => boolean) => items.filter(test).length;
const widest = (values: readonly number[]) => (values.length ? Math.max(...values) : 0);
/** The longest time from `from` to `to` without a look: a dump looked at some moment between its start and end. */
const withoutLook = (dumps: readonly Dump[], from: number, to: number) => {
  const looks = [{ from, to: from }, ...dumps, { from: to, to }];
  return widest(looks.slice(1).map((look, i) => Math.min(look.to, to) - Math.max(looks[i]!.from, from)));
};
const audioOn = ({ audio }: Dump) => audio.recording === "yes" || audio.mode === "communication";
const notRead = ({ audio }: Dump) => audio.recording === "unknown" || audio.mode === "unknown";

/** From the first known count to the last: the longest time in which it was not seen to grow, and how often unknown. */
function noGrowth(readings: Array<{ t: number; value: number | null }>): string {
  const known = readings.flatMap(({ t, value }) => (value === null ? [] : [{ t, value }]));
  const unknown = readings.length - known.length;
  if (known.length < 2) return `not known (${unknown} unknown)`;
  const rises = known.filter((r, i) => i > 0 && r.value > known[i - 1]!.value).map((r) => r.t);
  const marks = [known[0]!.t, ...rises, known.at(-1)!.t];
  return `${sec(widest(marks.slice(1).map((t, i) => t - marks[i]!)))} s${unknown ? ` (${unknown} unknown)` : ""}`;
}

function talking(phone: PhoneEvidence, call: Call): string[] {
  const { connected, ended } = call;
  if (!connected) return ["2 transport  nothing: no connected call", "3 sound      nothing: no connected call"];
  const start = connected.line.t;
  const end = call.liveTap("end")?.line.t ?? ended?.line.t ?? widest(call.readings.map(({ line }) => line.t));
  const all = call.readings.map(({ line }) => line).filter((r) => r.t <= end);
  const way = (direction: "up" | "down") => {
    const known = all.flatMap((r) => r[direction] ?? []);
    const others = known.filter((t) => t.proto !== "tcp" || t.port !== 17_881).map((t) => `${t.proto} ${t.port}`);
    const listed = [...new Set(others)].map((other) => `${other} x${count(others, (o) => o === other)}`);
    return `${direction}: ${known.length} of ${all.length} known, ${known.length - others.length} tcp 17881${listed.length ? `, other: ${listed.join(", ")}` : ""}`;
  };
  const bytes = (field: "bytesUp" | "bytesDown") => noGrowth(all.map((r) => ({ t: r.t, value: r[field] })));
  const gaps = all.map((r, i) => r.t - (all[i - 1]?.t ?? start));
  const energy = all.flatMap((r) => r.energy ?? []);
  const taps = call.taps("hear").map(({ line }) => `+${sec(line.t - start)} s`);
  return [
    `2 transport  ${way("up")}; ${way("down")}`,
    `3 sound      ${all.length} readings, largest gap between readings ${sec(widest(gaps))} s; bytes without growth at most ${bytes("bytesUp")} up, ${bytes("bytesDown")} down`,
    `  energy     ${energy.length ? `from ${energy[0]} to ${energy.at(-1)}` : "never known"}, not known in ${all.length - energy.length} readings; "I hear" taps: ${taps.join(", ") || "none"}`,
    `  microphone said on in ${count(all, (r) => r.mic === true)}, off in ${count(all, (r) => r.mic === false)}, not known in ${count(all, (r) => r.mic === null)}`,
  ];
}

/** Rule 4: the dumps certainly inside the talking, from 3 s after "connected" to the End tap or the end. */
function duringCall(phone: PhoneEvidence, call: Call, tap: Span | undefined): string {
  const { connected, ended } = call;
  if (!connected || !ended) return "4 dumps      nothing: the start or the end of the call is not known";
  if (!placed(connected.at) || !placed(ended.at)) return "4 dumps      nothing: the time of the start or the end of the call is not known";
  const from = connected.at.to + 3_000;
  const to = Math.min(tap?.from ?? Infinity, ended.at.from);
  const inside = phone.dumps.filter((d) => d.from >= from && d.to <= to);
  return `4 dumps      ${inside.length} dumps, at most ${sec(withoutLook(inside, from, to))} s without a look; recording no: ${count(inside, (d) => d.audio.recording === "no")}`
    + `; not communication mode: ${count(inside, (d) => d.audio.mode !== "communication")}; speaker on: ${count(inside, (d) => d.audio.speakerOff === "no")}`
    + `; not understood: ${count(inside, (d) => notRead(d) || d.audio.speakerOff === "unknown")}`;
}

/** Rules 5 and 6: what was seen around the tap that ended this call. */
function ending(phone: PhoneEvidence, call: Call, tap: (Span & { phone: number }) | undefined, rule: number, button: "End" | "Block"): string[] {
  if (!tap) return [`${rule} ${button.padEnd(11)}no ${button} tap was seen while a call was connected`];
  const own = call.liveTap(button === "End" ? "end" : "block");
  const took = !call.ended ? "this phone did not say that it ended"
    : own ? `this phone ended ${sec(call.ended.line.t - own.line.t)} s after it`
      : placed(tap) && placed(call.ended.at) ? `this phone ended ${sec(call.ended.at.from - tap.to)} to ${sec(call.ended.at.to - tap.from)} s after it`
        : "this phone ended, how long after it is not known";
  const around = () => {
    const before = phone.dumps.filter((d) => d.to <= tap.from).slice(-3);
    const after = phone.dumps.filter((d) => d.from >= tap.to && d.from < tap.from + 10_000);
    const off = after.find((d) => d.audio.recording === "no" && d.audio.mode === "normal");
    const late = after.filter((d) => audioOn(d) && d.from >= tap.to + 5_000);
    return `last dumps before: ${before.map((d) => d.audio.recording).join(" ") || "none"}`
      + `; first off ${off ? `${sec(off.to - tap.from)} s after` : "not seen"}; on 5 to 10 s after: ${late.length}`
      + `; ${after.length} dumps in the 10 s after, at most ${sec(withoutLook(after, tap.to, tap.from + 10_000))} s without a look, not understood ${count(after, notRead)}`;
  };
  const lines = [
    `${rule} ${button.padEnd(11)}${button} tapped at ${placed(tap) ? sec(tap.from) : "a time not known"} on phone ${tap.phone}; ${took}; `
    + (placed(tap) ? around() : "the dumps around it cannot be placed"),
  ];
  // What the hint cannot see: a connection or a microphone that was already dead at the tap.
  const [a, b] = call.readings.map(({ line }) => line).filter((r) => r.t <= (own?.line.t ?? call.ended?.line.t ?? 0)).slice(-2);
  const grown = (x: number | null | undefined, y: number | null | undefined, digits: number) => (x == null || y == null ? "not known" : `+${(y - x).toFixed(digits)}`);
  lines.push(`  last readings before the ${button} tap: ${a && b ? `sent ${grown(a.bytesUp, b.bytesUp, 0)} bytes, received ${grown(a.bytesDown, b.bytesDown, 0)} bytes, sound energy ${grown(a.energy, b.energy, 1)}` : "fewer than two"}`);
  return lines;
}

/** Rule 7: dumps 10 to 15 s after the call. */
function afterCalls(phone: PhoneEvidence): string {
  const one = (which: "main" | "block") => {
    const c = phone.calls[which];
    const { ended } = callOf(phone.stream, c);
    if (!ended) return `call ${c}: its end is not known`;
    if (!placed(ended.at)) return `call ${c}: the time of its end is not known`;
    const late = phone.dumps.filter((d) => d.from >= ended.at.to + 10_000 && d.from < ended.at.from + 15_000);
    return `call ${c}: ${late.length} dumps, microphone on in ${count(late, (d) => d.audio.recording === "yes")}, not understood ${count(late, notRead)}`;
  };
  return `7 after      10 to 15 s after: ${one("main")}; ${one("block")}`;
}

/** "The app wrote nothing" and "nobody looked" are two things. */
function reading({ log, lines }: Phone): string {
  const { readers } = log;
  if (!readers) return "not recorded: this file cannot tell a silent app from a log that was not read";
  if (readers.length === 0) return "the log was not read at any time";
  const times = lines.flatMap(({ at }) => (at ? [at] : []));
  return `log read ${readers.map((r) => `from ${r.from.toFixed(1)} to ${r.to.toFixed(1)} (${r.lines} log lines)`).join(", ")}; `
    + (times.length ? `lines of the app between ${times[0]!.from.toFixed(1)} and ${times.at(-1)!.to.toFixed(1)}` : "no line of the app with a known time");
}

function clock({ clock: { jumped, drifted, untrustedFrom }, lines, widestLine }: Phone): string {
  const yes = (value: boolean) => (value ? "YES" : "no");
  const words = drifted === undefined ? `jumped or drifted: ${yes(jumped)}` : `jumped: ${yes(jumped)}, drifted: ${yes(drifted)}`;
  return `of the phone ${words}; widest line time ${widestLine === null ? "not known" : `${widestLine} s`}; lines without a known time ${count(lines, (line) => !line.at)}`
    + `${untrustedFrom == null ? "" : `; the clock could not be trusted from ${untrustedFrom.toFixed(1)}`}`;
}

function phoneTable(record: RecordFile, evidence: Evidence, i: number): string[] {
  const seen = record.phones[i]!;
  const phone = evidence.phones[i]!;
  const { stream, calls } = phone;
  const tapOf = (which: "main" | "block", button: "end" | "block") => {
    const tap = firstTap(evidence, which, button);
    const by = evidence.phones.findIndex((of) => callOf(of.stream, of.calls[which]).liveTap(button));
    return tap && { ...tap, phone: by + 1 };
  };
  const numbers = [...new Set(stream.lines.flatMap(({ line }) => (line.c === null ? [] : [line.c])))];
  const each = numbers.map((c) => {
    const { connected, ended } = callOf(stream, c);
    if (!connected) return `call ${c}: never "connected"`;
    return ended ? `call ${c}: ${sec(ended.line.t - connected.line.t)} s from "connected" to "ended", "${ended.line.why}"` : `call ${c}: "ended" not seen`;
  });
  const failed = seen.dumps.filter((d) => "failed" in d);
  const main = callOf(stream, calls.main);
  return [
    `Phone ${seen.phone} (Android ${seen.android}, API ${seen.api}; sound mode and speaker: ${seen.soundModeAndSpeaker})`,
    ...[
      `0 record     log ${seen.log.read}; lines ${stream.lines.length}, invalid ${stream.invalid}, lines lost ${stream.gaps.reduce((sum, gap) => sum + gap.missing, 0)}`
      + `${stream.restarted ? "; THE APP WAS STARTED ANEW, only the lines before are here" : ""}${stream.disordered ? "; LINES OUT OF ORDER, only those before are here" : ""}`,
      `  reading    ${reading(seen)}`,
      `  clock      ${clock(seen)}`,
      `1 calls     ${each.join("; ") || "no call was seen connected"}`,
      ...talking(phone, main),
      duringCall(phone, main, tapOf("main", "end")),
      ...ending(phone, main, tapOf("main", "end"), 5, "End"),
      ...ending(phone, callOf(stream, calls.block), tapOf("block", "block"), 6, "Block"),
      afterCalls(phone),
      `  also       dumps failed ${failed.reduce((sum, d) => sum + ("times" in d ? d.times : 0), 0)} times, the longest stretch ${widest(failed.map((d) => d.to - d.from)).toFixed(1)} s`
      + `; port mappings lost ${seen.portsLost.length ? `at ${seen.portsLost.map((t) => t.toFixed(1)).join(", ")}` : "never"}`,
    ].map((line) => `  ${line}`),
  ];
}

function serverTable({ asked, reason, changes }: RecordFile["server"]): string {
  if (asked !== "yes") return `Server: not asked (${reason ?? "no reason given"})`;
  const last = changes.at(-1);
  // What the first look found may have been so for any time before it.
  const since = (test: (change: (typeof changes)[number]) => boolean) => {
    const found = changes.findIndex(test);
    const at = changes[found]?.at;
    if (!at) return "never seen";
    return found === 0 ? `already at the first look (${at.from.toFixed(1)})` : `first seen between ${at.from.toFixed(1)} and ${at.to.toFixed(1)}`;
  };
  const calls = (last?.calls ?? []).map((call) => `call ${call.call} ${call.state}, `
    + `accepted ${call.accepted === null ? "never" : `at ${call.accepted.toFixed(1)} by the computer's wall clock`}, `
    + `${call.state} ${since((change) => change.calls.some((c) => c.call === call.call && c.state === call.state))}`);
  return `Server: ${calls.join("; ") || "no call"}; ${last?.blockStands ? `a block stands, ${since((change) => change.blockStands)}` : "no block stands"}`;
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
  const record = recordFile.parse(JSON.parse(text));
  const evidence = evidenceOf(record);
  const table = [
    `Record of ${record.start}, program ${record.commit}, proof ${record.proof}, ${record.end}. Times are seconds since its start.`,
    ...record.phones.flatMap((_, i) => phoneTable(record, evidence, i)),
    serverTable(record.server),
  ];
  return [...table, "", ...hintLines(record, evidence)];
}

function hintLines(record: RecordFile, evidence: Evidence): string[] {
  const unplaced = count(record.phones.flatMap((phone) => phone.lines), (line) => !line.at);
  // The hint counts in times on the computer's clock; with a time that may be any, its numbers would be nonsense.
  if (unplaced) return [`The program gives no hint: the time of ${unplaced} lines on the computer's clock is not known. Judge by the table.`];
  const hint = phoneVerdict(evidence);
  return [
    `What follows is only a hint of the program (D-450). ${hint.note}`,
    ...hint.rules.map((rule) => `  rule ${rule.rule}: ${rule.verdict}. ${rule.sentence}`),
    `  overall: ${hint.verdict}`,
  ];
}
