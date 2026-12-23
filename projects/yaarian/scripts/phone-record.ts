/**
 * What the record of a measured call holds (T-039 S4.4d2, D-450), and its file. Of a phone's log only the valid
 * harness lines of our app are kept, of a sound dump only the facts its reader takes out. What was not seen is
 * written down as not seen. Two people judge the run from this file.
 */
import { mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import type { AudioAnswers } from "./phone-audio-dump.js";
import type { Span } from "./phone-fact.js";
import { parseHarnessLine } from "./phone-line.js";
import { clockJumped, lineSpans, type ClockSample, type ReadLine } from "./phone-record-time.js";
import { APP_PACKAGE, type PhoneInfo } from "./phone-test-phones.js";

/** Android 12 is the first that names the actual sound mode and the active device in its dump. */
export const FIRST_API_THAT_SAYS = 31;
const LOG_LINE = /^\s*(\d+\.\d+)\s+(\S+)\s+\d+\s+\d+\s+[VDIWEF]\s+ReactNativeJS\s*: (.*)$/;
/** Dumps that failed one after another are one entry, when no more than this lay between them. */
const SAME_GAP_MS = 3_000;

type Dump = Span & (AudioAnswers | { failed: string; times: number });

/** What was seen of one phone. Times are ms on the computer's clock, `stamp` on the phone's. */
export interface Track {
  readonly phone: PhoneInfo;
  /** The app's user id on the phone; without it no line of the log can be told to be ours. */
  uid: number | undefined;
  readonly samples: ClockSample[];
  readonly lines: ReadLine[];
  readonly seen: Set<string>;
  invalid: number;
  readonly dumps: Dump[];
  readonly portsLost: number[];
}

export interface Server {
  reason: string;
  lastRead: Span | null;
  /** `created` and `accepted` are times of the computer's wall clock, or null. */
  readonly changes: Array<{ at: Span; calls: Array<{ call: number; state: string; created: number | null; accepted: number | null }>; blockStands: boolean }>;
}

export interface Recording {
  /** The same moment on the computer's wall clock and on the clock that never jumps. */
  startWall: number;
  start: number;
  commit: string;
  proof: "a" | "b";
  tracks: readonly Track[];
  server: Server;
}

export const newTrack = (phone: PhoneInfo): Track =>
  ({ phone, uid: undefined, samples: [], lines: [], seen: new Set(), invalid: 0, dumps: [], portsLost: [] });

/** From the answer of `pm list packages -U`. */
export const appUid = (listed: string) => {
  const uid = new RegExp(`^package:${APP_PACKAGE.replaceAll(".", "\\.")} uid:(\\d+)`, "m").exec(listed)?.[1];
  return uid === undefined ? undefined : Number(uid);
};

/** One line of `logcat -v threadtime -v epoch -v usec -v uid`. */
export function takeLogLine(track: Track, text: string): void {
  const found = LOG_LINE.exec(text.replace(/\r$/, ""));
  if (!found) {
    if (text.includes("YHARNESS1 ")) track.invalid += 1;
    return;
  }
  const [, stamp = "", user = "", message = ""] = found;
  const { uid } = track;
  // Android names a user id itself where the name is short.
  if (uid === undefined || (user !== String(uid) && user !== `u0_a${uid - 10_000}`)) return;
  const line = parseHarnessLine(message);
  // The log is read again from its last line after a break.
  if (line === undefined || track.seen.has(`${stamp} ${message}`)) return;
  track.seen.add(`${stamp} ${message}`);
  if (line === null) track.invalid += 1;
  else track.lines.push({ stamp: Number(stamp) * 1000, line });
}

export function takeDump(track: Track, at: Span, result: AudioAnswers | { failed: string }): void {
  if (!("failed" in result)) {
    track.dumps.push({ ...at, ...result });
    return;
  }
  const last = track.dumps.at(-1);
  if (last && "failed" in last && last.failed === result.failed && at.from - last.to <= SAME_GAP_MS) {
    track.dumps[track.dumps.length - 1] = { ...last, to: at.to, times: last.times + 1 };
  } else {
    track.dumps.push({ ...at, failed: result.failed, times: 1 });
  }
}

/** A read of the run's database; only what differs from the read before is kept. */
export function takeServerRead(server: Server, at: Span, rows: ReadonlyArray<Record<string, unknown>>, blocks: number): void {
  const wall = (time: unknown) => (time instanceof Date ? time.getTime() : null);
  const calls = rows.map((row, i) => ({ call: i + 1, state: String(row.state), created: wall(row.created_at), accepted: wall(row.accepted_at) }));
  const blockStands = blocks > 0;
  const before = server.changes.at(-1);
  // A change happened between the read before and this one.
  if (JSON.stringify([before?.calls, before?.blockStands]) !== JSON.stringify([calls, blockStands])) {
    server.changes.push({ at: { from: server.lastRead?.from ?? at.from, to: at.to }, calls, blockStands });
  }
  server.lastRead = at;
}

/** The file: every time in seconds since the start of the record, a span rounded outwards. */
export function recordText({ startWall, start, commit, proof, tracks, server }: Recording, end: string): string {
  const s = (ms: number, round: (x: number) => number = Math.round) => round(ms - start) / 1000;
  const span = <T extends Span>(of: T) => ({ ...of, from: s(of.from, Math.floor), to: s(of.to, Math.ceil) });
  const sinceStart = (wall: number | null) => (wall === null ? null : (wall - startWall) / 1000);

  const phone = (track: Track) => {
    const { samples, lines } = track;
    const at = lineSpans(lines, samples);
    const widths = at.flatMap((of) => (of ? [of.to - of.from] : []));
    const { androidVersion, apiLevel } = track.phone;
    return {
      phone: track.phone.index,
      android: /^[\d.]{1,8}$/.test(androidVersion) ? androidVersion : "unknown",
      api: /^\d{1,3}$/.test(apiLevel) ? apiLevel : "unknown",
      soundModeAndSpeaker: Number(apiLevel) < FIRST_API_THAT_SAYS ? "this Android does not say" : "reported",
      clock: {
        jumped: clockJumped(samples),
        // By how many seconds the phone's clock was ahead of the computer's wall clock.
        samples: samples.map((sample) => ({
          at: s(sample.at),
          phoneAhead: { from: Math.floor(sample.offset.from - startWall + start) / 1000, to: Math.ceil(sample.offset.to - startWall + start) / 1000 },
        })),
      },
      log: {
        read: track.uid === undefined ? "not read: the app's user id on the phone is not known"
          : samples.length === 0 ? "not read: the phone's clock could not be read" : "read",
        invalidLines: track.invalid,
      },
      widestLine: widths.length ? Math.ceil(Math.max(...widths)) / 1000 : null,
      lines: lines.map(({ line }, i) => ({ at: at[i] ? span(at[i]) : null, line })),
      dumps: track.dumps.map(span),
      portsLost: track.portsLost.map((time) => s(time)),
    };
  };

  const { reason, lastRead, changes } = server;
  return `${JSON.stringify({
    record: 1, start: new Date(startWall).toISOString(), commit, proof, end,
    times: "seconds since the start, on one clock of the computer",
    phones: tracks.map(phone),
    server: {
      ...(lastRead ? { asked: "yes", lastRead: span(lastRead) } : { asked: "not asked", reason }),
      changes: changes.map((change) => ({
        ...change,
        at: span(change.at),
        calls: change.calls.map((call) => ({ ...call, created: sinceStart(call.created), accepted: sinceStart(call.accepted) })),
      })),
    },
  })}\n`;
}

/** For its owner only; the file is whole at every moment, also when a write fails. */
export function writeRecord(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const part = `${path}.part`;
  try {
    writeFileSync(part, text, { mode: 0o600 });
    renameSync(part, path);
  } catch (error) {
    try { unlinkSync(part); } catch { /* it was never made */ }
    throw error;
  }
}
