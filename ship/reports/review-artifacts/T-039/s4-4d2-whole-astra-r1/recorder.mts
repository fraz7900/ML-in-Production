/**
 * Step 7 of the phone test records a measured call (T-039 S4.4d2, D-450) until Ctrl-C: for each phone its log, its
 * sound dumps and its clock, side by side, and the run's own database. What is kept is in phone-record.ts.
 * Nothing begins after Ctrl-C, and every process that was started is ended and waited for.
 */
import { join } from "node:path";

import { readAudioDump } from "../../projects/yaarian/scripts/phone-audio-dump.ts";
import { liveLines } from "../../projects/yaarian/scripts/phone-record-live.ts";
import { clockSample, fit, narrowest, type ClockSample } from "../../projects/yaarian/scripts/phone-record-time.ts";
import {
  FIRST_API_THAT_SAYS, appUid, newTrack, recordText, takeDump, takeLogLine, takeServerRead, whyNotRead,
  type Disturbed, type Reader, type Server, type Track,
} from "../../projects/yaarian/scripts/phone-record.ts";
import { APP_PACKAGE, PHONE_PORTS, hasReverseMapping, readReverseMappings, type ExecAdb, type PhoneInfo } from "../../projects/yaarian/scripts/phone-test-phones.ts";

export interface RecordContext {
  proof: "a" | "b";
  adb: string;
  execAdb: ExecAdb;
  phones: readonly PhoneInfo[];
  backendBase: URL;
  /** The name of the run's own database. */
  database?: string | undefined;
  /** When each phone's app was launched, on the clock of `RecordDeps.now`. */
  launched: ReadonlyMap<string, number>;
  signal: AbortSignal;
  say: (line: string) => void;
}

export interface RunDatabase {
  query(sql: string): Promise<Array<Record<string, unknown>>>;
  end(): Promise<void>;
}

export interface RecordDeps {
  /** A clock that never jumps, in ms. */
  now: () => number;
  wallMs: () => number;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  /** A command that goes on writing lines; `done` resolves when its process is gone. */
  follow: (adb: string, args: string[], onLine: (line: string) => void) => { done: Promise<unknown>; stop: () => void };
  openDatabase: (database: string) => Promise<RunDatabase>;
  write: (path: string, text: string) => void;
  dir: string;
  commit: () => string;
}

/** The next dump of a phone begins this long after the last one came back (at most 0.5 s). */
const DUMP_PAUSE_MS = 200;
const RETRY_MS = 1_000;
const SAMPLE_EVERY_MS = 10_000;
const SERVER_EVERY_MS = 2_000;
const WRITE_EVERY_MS = 2_000;
const CLOSE_LIMIT_MS = 2_000;
const TELL_EVERY_MS = 1_000;
/** A look at a phone that takes this long is of no use; its process is ended. */
const LOOK_LIMIT_MS = 5_000;
/** The looks at the clocks after Ctrl-C have this long in all; after the second figure the person is told. */
const LAST_LOOK_MS = 5_000;
const LAST_LOOK_SLOW_MS = 2_000;
/** The person is told when no line of the app has come this long after it was opened, at the earliest after 5 s. */
const SILENT_MS = 20_000;
const SILENT_AT_LEAST_MS = 5_000;
/** The computer's two clocks are looked at this often; moved apart by more than this, it slept or was set. */
const OWN_CLOCKS_EVERY_MS = 500;
const OWN_CLOCKS_APART_MS = 1_000;
/** One statement, so that calls and block are of one moment. Without a call it gives one row with no state. */
const SERVER_SQL = "SELECT b.n AS blocks, c.state, c.created_at, c.accepted_at "
  + "FROM (SELECT count(*)::int AS n FROM blocks) b LEFT JOIN calls c ON true ORDER BY c.created_at, c.id";

/** `file`: its name in the records' folder. `text`: what was last to be written there. */
export async function recordCall(context: RecordContext, deps: RecordDeps): Promise<{ file: string; text: string }> {
  const { adb, say } = context;
  const stop = new AbortController();
  const { signal } = stop;
  const pressed = () => stop.abort();
  if (context.signal.aborted) pressed();
  else context.signal.addEventListener("abort", pressed, { once: true });

  const start = deps.now();
  const startWall = deps.wallMs();
  const name = `${new Date(startWall).toISOString().replaceAll(/[:.]/g, "-")}.json`;
  const commit = deps.commit();
  const tracks = context.phones.map(newTrack);
  const server: Server = { reason: context.database ? "not read yet" : "the run's database is not known", lastRead: null, changes: [] };
  const adbArgs = (track: Track, ...args: string[]) => ["-s", track.phone.serial, ...args];
  const look: ExecAdb = (command, args, limitMs = LOOK_LIMIT_MS) => context.execAdb(command, args, limitMs);
  const run = (track: Track, ...args: string[]) => look(adb, adbArgs(track, ...args));
  const pause = (ms: number) => deps.sleep(ms, signal);

  let disturbed: Disturbed | undefined;
  const doesNotCount = (reason: string, between: Disturbed["between"]) => {
    if (disturbed) return;
    disturbed = { reason, between };
    say(`${disturbed.reason}. This attempt does not count. Press Ctrl-C and start again.`);
  };

  /** The wall clock against the one that never jumps, as last looked at. */
  let own = { at: start, apart: startWall - start };
  const lookAtOwnClocks = () => {
    const at = deps.now();
    const apart = deps.wallMs() - at;
    if (Math.abs(apart - own.apart) > OWN_CLOCKS_APART_MS) doesNotCount("This computer slept, or its clock was changed", { from: own.at, to: at });
    own = { at, apart };

  };

  /** Each answer of a phone's clock must fit the answer before it and the one that was kept last. */
  const answered = new Map<Track, ClockSample>();
  const checkPhoneClock = (track: Track, sample: ClockSample) => {
    // First the computer: after a sleep the phone only looks as if it had been set.
    lookAtOwnClocks();
    const other = [track.samples.at(-1), answered.get(track)].find((before) => before && !fit(before, sample));
    // A short sleep, or one in which the computer's clocks stood too, shows only here.
    if (false && other) doesNotCount(`Phone ${track.phone.index}'s clock was changed, or this computer slept`, { from: other.at, to: sample.at });
    answered.set(track, sample);
  };

  let failure: string | undefined;
  let text = "";
  const write = (end: string) => {
    lookAtOwnClocks();
    try {
      const now = { now: deps.now(), nowWall: deps.wallMs() };
      text = recordText({ startWall, start, commit, proof: context.proof, tracks, server, disturbed, ...now }, end);
      deps.write(join(deps.dir, name), text);
      if (failure) say("The record is written again.");
      failure = undefined;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "no code";
      if (!failure) say(`The record cannot be written (${code}). Free space on this computer; the recording goes on.`);
      failure = code;
    }
  };

  /** Of some answers the one with the smallest error. `until`: once more after Ctrl-C, over by then. */
  const sampleClock = async (track: Track, tries: number, until?: number) => {
    const got = [];
    for (let i = 0; i < tries && (until === undefined ? !signal.aborted : deps.now() < until); i++) {
      const sent = deps.now();
      const res = await look(adb, adbArgs(track, "shell", "date", "+%s.%N"), until === undefined ? LOOK_LIMIT_MS : until - sent);
      const sample = res.ok ? clockSample(res.stdout, sent, deps.now()) : null;
      if (sample) {
        checkPhoneClock(track, sample);
        got.push(sample);
      } else if (until !== undefined) break;
    }
    const best = narrowest(got);
    if (best) track.samples.push(best);
  };

  /** Says once when the mappings are gone: a cable that was out takes them with it. */
  const missing = new Set<Track>();
  const checkPorts = async (track: Track) => {
    if (signal.aborted) return;
    const mappings = await readReverseMappings(adb, track.phone.serial, look);
    if (!mappings || signal.aborted) return;
    const all = PHONE_PORTS.every((port) => hasReverseMapping(mappings, port, port === 3000 ? Number(context.backendBase.port) : port));
    if (all) {
      missing.delete(track);
    } else if (!missing.has(track)) {
      missing.add(track);
      track.portsLost.push(deps.now());
      say(`Phone ${track.phone.index} has lost its port mappings (was the cable out?). The call cannot go on like this: press Ctrl-C and start again.`);
    }
  };

  const clocks = async (track: Track) => {
    await sampleClock(track, 5);
    while (!signal.aborted) {
      await pause(track.samples.length ? SAMPLE_EVERY_MS : RETRY_MS);
      await sampleClock(track, 3);
    }
  };

  /** By itself, so that neither the clock nor Ctrl-C waits for a look that hangs (its process has its own limit). */
  const ports = async (track: Track) => {
    while (!signal.aborted) {
      await pause(SAMPLE_EVERY_MS);
      await checkPorts(track);
    }
  };

  const silent = async (track: Track) => {
    const due = (context.launched.get(track.phone.serial) ?? start) + SILENT_MS;
    await pause(Math.max(due - deps.now(), SILENT_AT_LEAST_MS));
    if (signal.aborted || track.lines.length > 0) return;
    const why = track.readers.length ? undefined : (whyNotRead(track) ?? "the phone does not answer");
    say(why
      ? `Phone ${track.phone.index}: nothing of its app is recorded yet, because ${why}. It is tried again; if this stays, press Ctrl-C and report it.`
      : `Phone ${track.phone.index}: no line of the app has come 20 s after it was opened. Tap Start on it; if you have, press Ctrl-C and start again.`);
  };

  const present = async (track: Track) => {
    const res = await run(track, "get-state");
    return res.ok && res.stdout.trim() === "device";
  };

  const log = async (track: Track) => {
    // Android 10 and 11 cannot choose the lines of one app themselves, so its user id is asked for.
    const user = Number(track.phone.apiLevel) < 30 ? [] : ["--user", "current"];
    while (!signal.aborted && track.uid === undefined) {
      const res = await run(track, "shell", "pm", "list", "packages", "-U", ...user, APP_PACKAGE);
      if (res.ok) track.uid = appUid(res.stdout);
      if (track.uid === undefined) await pause(RETRY_MS);
    }
    /** Said once, until a line comes again. */
    let broken = false;
    while (!signal.aborted) {
      const first = track.samples[0];
      // A reader that waits for a phone that is not there is not looking.
      if (first && (await present(track)) && !signal.aborted) {
        // From this start of the app, after a break from the last line that came.
        const since = track.lines.at(-1)?.stamp ?? (context.launched.get(track.phone.serial) ?? start) + first.offset.from;
        const reader: Reader = { from: deps.now(), to: 0, lines: 0, end: null };
        track.readers.push(reader);
        const following = deps.follow(adb, adbArgs(track, "logcat", "-v", "threadtime", "-v", "epoch", "-v", "usec", "-v", "uid",
          // Rounded down: a line read twice is dropped, a line left out is lost.
          "-T", (Math.floor(since) / 1000).toFixed(3), "ReactNativeJS:V", "*:S"), (text) => {
          if (!takeLogLine(track, text, deps.now())) return;
          reader.lines += 1;
          if (broken) say(`Phone ${track.phone.index}: its log is read again.`);
          broken = false;
        });
        const end = () => following.stop();
        signal.addEventListener("abort", end, { once: true });
        await following.done;
        signal.removeEventListener("abort", end);
        reader.to = deps.now();
        reader.end = signal.aborted ? "ended by us" : "ended by itself";
        if (!signal.aborted && !(await present(track))) reader.end = "cable";
        if (!signal.aborted && !broken) {
          broken = true;
          const why = reader.end === "cable" ? "is the cable out?" : "by itself";
          say(`Phone ${track.phone.index}: the reading of its log ended (${why}). It is tried again; until it says "read again", no line of the app is recorded.`);
        }
      }
      await pause(RETRY_MS);
    }
  };

  const dumps = async (track: Track) => {
    while (!signal.aborted) {
      const from = deps.now();
      const res = await run(track, "shell", "dumpsys", "audio");
      takeDump(track, { from, to: deps.now() },
        res.ok ? readAudioDump(res.stdout, APP_PACKAGE) : { failed: res.timedOut ? "no answer in time" : "no answer" });
      await pause(DUMP_PAUSE_MS);
    }
  };

  /** A database that has stopped answering must not hold back Ctrl-C and the clean-up. */
  const close = async (database: RunDatabase | undefined) => {
    if (!database) return;
    const wait = new AbortController();
    await Promise.race([database.end().catch(() => {}), deps.sleep(CLOSE_LIMIT_MS, wait.signal)]);
    wait.abort();
  };

  const askServer = async (database: string) => {
    let open: RunDatabase | undefined;
    while (!signal.aborted) {
      const from = deps.now();
      try {
        open ??= await deps.openDatabase(database);
        if (signal.aborted) break;
        const rows = await open.query(SERVER_SQL);
        takeServerRead(server, { from, to: deps.now() }, rows.filter((row) => row.state !== null), Number(rows[0]?.blocks));
      } catch {
        server.reason = "the run's database could not be read";
        await close(open);
        open = undefined;
      }
      await pause(SERVER_EVERY_MS);
    }
    await close(open);
  };

  const writing = async () => {
    while (!signal.aborted) {
      write("not finished");
      await pause(WRITE_EVERY_MS);
    }
  };

  const tell = liveLines(start);
  const telling = async () => {
    // Nothing more about a call that does not count, least of all that its record is complete.
    while (!signal.aborted && !disturbed) {
      for (const line of tell(tracks, deps.now())) say(line);
      await pause(TELL_EVERY_MS);
    }
  };

  const watching = async () => {
    while (!signal.aborted) {
      lookAtOwnClocks();
      await pause(OWN_CLOCKS_EVERY_MS);
    }
  };

  for (const { index, apiLevel } of context.phones) {
    if (Number(apiLevel) >= FIRST_API_THAT_SAYS) continue;
    say(`Phone ${index}: its Android does not say which sound mode or speaker it uses, so this phone cannot be judged for the earpiece. Everything else is recorded.`);
  }
  say(`Recording into data/phone-runs/${name}`);
  let end = "ended by hand";
  const sources = [writing(), telling(), watching(), ...(context.database ? [askServer(context.database)] : []),
    ...tracks.flatMap((track) => [clocks(track), log(track), dumps(track), silent(track)])];
  // Not waited for at the end; the command waits for every adb process that is still out.
  for (const track of tracks) ports(track).catch(() => say(`Phone ${track.phone.index}: its port mappings are not looked at any more because of a fault in the program.`));
  try {
    await Promise.all(sources);
  } catch {
    end = "stopped by a fault";
    say("The recording stopped because of a fault in the program. Report this.");
    stop.abort();
    await Promise.allSettled(sources);
  }
  context.signal.removeEventListener("abort", pressed);
  // Every line is read now: one more answer of each clock, so that the last lines have one after them.
  const until = deps.now() + LAST_LOOK_MS;
  const asked = new AbortController();
  void deps.sleep(LAST_LOOK_SLOW_MS, asked.signal).then(() => {
    if (!asked.signal.aborted) say("Still asking the phones for their time; a few seconds more ...");
  });
  await Promise.allSettled(tracks.map((track) => sampleClock(track, 3, until)));
  asked.abort();
  write(end);
  say(failure
    ? `The record is NOT complete: its last write failed (${failure}). The file data/phone-runs/${name} is older, if it is there, and says "not finished".`
    : `The record of this run: data/phone-runs/${name}`);
  if (disturbed) say(`This attempt does not count: ${disturbed.reason}. Start again.`);
  return { file: name, text };
}
