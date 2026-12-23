/**
 * T-039 S4.2b: the reading line, version 1 (locked: `t039-s4-line-format.md`), which the computer reads through
 * `adb logcat`. The only file in `dev/` that may log. A value that does not fit is never written: the field is `null`
 * where the format allows it, otherwise the whole line is left out. Only fixed words and numbers can pass.
 */
import { z } from "zod";

export const PHASES = [
  "start", "registered", "profile", "found", "friends", "warm", "consent", "microphone", "ready",
  "calling", "ringing", "connecting", "connected", "ended", "blocked", "stopped",
] as const;
export const WHYS = [
  "local", "remote", "lost", "refused", "missed",
  "pairing_ambiguous", "not_found", "microphone_denied", "signed_out", "no_connection", "existing_account", "timeout",
] as const;
export const TAPS = ["start", "call", "accept", "hear", "end", "block"] as const;

const MAX_LINE = 400;
const call = z.int().min(1);
const whole = z.int().min(0);
const orNull = <T extends z.ZodType>(schema: T) => schema.nullable().catch(null);
const transport = orNull(z.strictObject({ proto: z.enum(["tcp", "udp", "tls"]), port: z.int().min(1).max(65_535) }));
const Fields = z.discriminatedUnion("k", [
  z.object({ k: z.literal("phase"), p: z.enum(PHASES), c: orNull(call), why: orNull(z.enum(WHYS)) }),
  z.object({
    k: z.literal("reading"),
    c: call,
    s: whole,
    up: transport,
    down: transport,
    bytesUp: orNull(whole),
    bytesDown: orNull(whole),
    energy: orNull(z.number().min(0)),
    mic: orNull(z.boolean()),
  }),
  z.object({ k: z.literal("tap"), c: orNull(call), b: z.enum(TAPS) }),
]);

export type LineFields = z.input<typeof Fields>;

/** `n` counts the lines written; `t` is whole milliseconds since this was made, by a clock that never goes back. */
export function createLineWriter(write: (line: string) => void = (line) => console.log(line), clock: () => number = () => performance.now()) {
  const began = clock();
  let n = 0;
  return (fields: LineFields): void => {
    const parsed = Fields.safeParse(fields);
    if (!parsed.success) return;
    const line = `YHARNESS1 ${JSON.stringify({ v: 1, n: n + 1, t: Math.max(0, Math.round(clock() - began)), ...parsed.data })}`;
    if (line.length > MAX_LINE) return;
    n += 1;
    write(line);
  };
}
