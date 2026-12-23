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
const tap = z.strictObject({ ...base, k: z.literal("tap"), c: call, b: z.enum(["start", "call", "accept", "hear", "end", "block"]) });
const harnessLine = z.union([phase, reading, tap]);

export type HarnessLine = z.infer<typeof harnessLine>;

/** A line with the computer's time when it arrived, which is later than it was written. */
export interface Stamped {
  at: number;
  line: HarnessLine;
}

export interface PhoneStream {
  lines: Stamped[];
  invalid: number;
  /** Lines lost before the line with this place in `lines`. */
  gaps: Array<{ before: number; missing: number }>;
  /** The numbers or the phone's time went back: the app was started anew and the attempt ended. Nothing after that is kept. */
  restarted: boolean;
}

/** undefined: not a line of ours. null: ours but invalid. */
export function parseHarnessLine(raw: string): HarnessLine | null | undefined {
  if (!raw.startsWith(PREFIX)) return undefined;
  const text = raw.trimEnd();
  if (text.length > MAX_LINE) return null;
  try {
    return harnessLine.safeParse(JSON.parse(text.slice(PREFIX.length))).data ?? null;
  } catch {
    return null;
  }
}

export function readPhoneStream(received: ReadonlyArray<{ at: number; text: string }>): PhoneStream {
  const stream: PhoneStream = { lines: [], invalid: 0, gaps: [], restarted: false };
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
      stream.restarted = true;
      break;
    }
    if (last !== undefined && line.n > last + 1) stream.gaps.push({ before: stream.lines.length, missing: line.n - last - 1 });
    last = line.n;
    stream.lines.push({ at, line });
  }
  return stream;
}
