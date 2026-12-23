/**
 * The reader of the phone's line, format version 1 (ship/reports/review-artifacts/T-039/t039-s4-line-format.md).
 * Strict: what is not a valid line is dropped unread; only its number is counted.
 * It takes the MESSAGE of a log line, so the caller passes only messages of the tag ReactNativeJS from our own
 * app's process (`adb logcat -v raw` prints exactly the message).
 */
import { z } from "zod";

const PREFIX = "YHARNESS1 ";
const MAX_LINE = 400;

const count = z.number().int().min(0);
const call = z.number().int().min(1);
const transport = z.strictObject({ proto: z.enum(["tcp", "udp", "tls"]), port: z.number().int().min(1).max(65_535) }).nullable();
const base = { v: z.literal(1), n: z.number().int().min(1), t: count };
const phase = z.strictObject({
  ...base,
  k: z.literal("phase"),
  p: z.enum(["start", "registered", "profile", "found", "friends", "warm", "consent", "microphone", "ready",
    "calling", "ringing", "connecting", "connected", "ended", "blocked", "stopped"]),
  c: call.nullable(),
  why: z.enum(["local", "remote", "lost", "refused", "missed", "pairing_ambiguous", "not_found",
    "microphone_denied", "signed_out", "no_connection", "existing_account", "timeout"]).nullable(),
}).refine((line) => {
  const ended = ["local", "remote", "lost", "refused", "missed"];
  const stopped = ["pairing_ambiguous", "not_found", "refused", "microphone_denied", "signed_out", "no_connection", "existing_account", "timeout"];
  if (line.p === "ended") return line.why !== null && ended.includes(line.why);
  if (line.p === "stopped") return line.why !== null && stopped.includes(line.why);
  return line.why === null;
});
const reading = z.strictObject({
  ...base,
  k: z.literal("reading"),
  c: call,
  s: count,
  up: transport,
  down: transport,
  bytesUp: count.nullable(),
  bytesDown: count.nullable(),
  energy: z.number().min(0).nullable(),
  mic: z.boolean().nullable(),
});
// null: a tap before the first call (D-439).
const tap = z.strictObject({ ...base, k: z.literal("tap"), c: call.nullable(),b: z.enum(["start", "call", "accept", "hear", "end", "block"]) });
const harnessLine = z.union([phase, reading, tap]);

export type HarnessLine = z.infer<typeof harnessLine>;

/** A line with the computer's time of it, as the caller knows it: the reader only carries it. */
export interface Stamped<At = number> {
  at: At;
  line: HarnessLine;
}

export interface PhoneStream<At = number> {
  lines: Stamped<At>[];
  invalid: number;
  /** Lines lost before the line with this place in `lines`. */
  gaps: Array<{ before: number; missing: number }>;
  /** A line number 1 again: the app was started anew and the attempt ended. Nothing after that is kept. */
  restarted: boolean;
  /** A number or the phone's time went back otherwise: what happened is not known. Nothing after that is kept. */
  disordered: boolean;
}

const names = (json: string) => json.match(/"\s*:/g)?.length;

/** undefined: not a line of ours. null: ours but invalid. */
export function parseHarnessLine(raw: string): HarnessLine | null | undefined {
  if (!raw.startsWith(PREFIX)) return undefined;
  // Only the end of the log line is not part of the 400 characters.
  const text = raw.replace(/[\r\n]+$/, "");
  if (text.length > MAX_LINE) return null;
  try {
    const json = text.slice(PREFIX.length);
    const { data } = harnessLine.safeParse(JSON.parse(json));
    // JSON keeps the last of a name given twice, so the names are counted.
    return data && names(json) === names(JSON.stringify(data)) ? data : null;
  } catch {
    return null;
  }
}

export function readPhoneStream<At = number>(received: ReadonlyArray<{ at: At; text: string }>): PhoneStream<At> {
  const stream: PhoneStream<At> = { lines: [], invalid: 0, gaps: [], restarted: false, disordered: false };
  let last: number | undefined;
  for (const { at, text } of received) {
    const line = parseHarnessLine(text);
    if (line === undefined) continue;
    if (line === null) {
      stream.invalid += 1;
      continue;
    }
    // The same line again (the log was read twice) says nothing new.
    const same = JSON.stringify(line);
    if (stream.lines.some((kept) => kept.line.n === line.n && JSON.stringify(kept.line) === same)) continue;
    if (last !== undefined && (line.n <= last || line.t < stream.lines.at(-1)!.line.t)) {
      if (line.n === 1) stream.restarted = true;
      else stream.disordered = true;
      break;
    }
    if (last !== undefined && line.n > last + 1) stream.gaps.push({ before: stream.lines.length, missing: line.n - last - 1 });
    last = line.n;
    stream.lines.push({ at, line });
  }
  return stream;
}
