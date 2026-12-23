/**
 * Step 7 of the phone test records a measured call (T-039 S4.4d2, D-450) until Ctrl-C: for each phone its log, its
 * sound dumps and its clock, side by side, and the run's own database. What is kept is in phone-record.ts.
 * Nothing begins after Ctrl-C, and every process that was started is ended and waited for.
 */
import { join } from "node:path";

import { readAudioDump } from "./phone-audio-dump.js";
import { liveLines } from "./phone-record-live.js";
import { clockSample, narrowest } from "./phone-record-time.js";
import {
  FIRST_API_THAT_SAYS, appUid, newTrack, recordText, takeDump, takeLogLine, takeServerRead,
  type Server, type Track,
} from "./phone-record.js";
import { APP_PACKAGE, PHONE_PORTS, hasReverseMapping, readReverseMappings, type ExecAdb, type PhoneInfo } from "./phone-test-phones.js";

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
const TELL_EVERY_MS = 1_000;
const CALLS_SQL = "SELECT state, created_at, accepted_at FROM calls ORDER BY created_at, id";
const BLOCKS_SQL = "SELECT count(*)::int AS n FROM blocks";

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
  const run = (track: Track, ...args: string[]) => context.execAdb(adb, adbArgs(track, ...args));
  const pause = (ms: number) => deps.sleep(ms, signal);

  let failure: string | undefined;
  let text = "";
  const write = (end: string) => {
    try {
      text = recordText({ startWall, start, commit, proof: context.proof, tracks, server }, end);
      deps.write(join(deps.dir, name), text);
      if (failure) say("The record is written again.");
      failure = undefined;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "no code";
      if (!failure) say(`The record cannot be written (${code}). Free space on this computer; the recording goes on.`);
      failure = code;
    }
  };

  /** Of some answers the one with the smallest error. */
  const sampleClock = async (track: Track, tries: number) => {
    const got = [];
    for (let i = 0; i < tries && !signal.aborted; i++) {
      const sent = deps.now();
      const res = await run(track, "shell", "date", "+%s.%N");
      const sample = res.ok ? clockSample(res.stdout, sent, deps.now()) : null;
      if (sample) got.push(sample);
    }
    const best = narrowest(got);
    if (best) track.samples.push(best);
  };

  /** Says once when the mappings are gone: a cable that was out takes them with it. */
  const missing = new Set<Track>();
  const checkPorts = async (track: Track) => {
    if (signal.aborted) return;
    const mappings = await readReverseMappings(adb, track.phone.serial, context.execAdb);
    if (!mappings) return;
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
      await checkPorts(track);
    }
  };

  const log = async (track: Track) => {
    // Android 10 and 11 cannot choose the lines of one app themselves, so its user id is asked for.
    const user = Number(track.phone.apiLevel) < 30 ? [] : ["--user", "current"];
    while (!signal.aborted && track.uid === undefined) {
      const res = await run(track, "shell", "pm", "list", "packages", "-U", ...user, APP_PACKAGE);
      if (res.ok) track.uid = appUid(res.stdout);
      if (track.uid === undefined) await pause(RETRY_MS);
    }
    while (!signal.aborted) {
      const first = track.samples[0];
      if (first) {
        // From this start of the app, after a break from the last line that came.
        const since = track.lines.at(-1)?.stamp ?? (context.launched.get(track.phone.serial) ?? start) + first.offset.from;
        const following = deps.follow(adb, adbArgs(track, "logcat", "-v", "threadtime", "-v", "epoch", "-v", "usec", "-v", "uid",
          "-T", (since / 1000).toFixed(3), "ReactNativeJS:V", "*:S"), (text) => takeLogLine(track, text));
        const end = () => following.stop();
        signal.addEventListener("abort", end, { once: true });
        await following.done;
        signal.removeEventListener("abort", end);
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

  const askServer = async (database: string) => {
    let open: RunDatabase | undefined;
    while (!signal.aborted) {
      const from = deps.now();
      try {
        open ??= await deps.openDatabase(database);
        if (signal.aborted) break;
        const calls = await open.query(CALLS_SQL);
        const [blocks] = await open.query(BLOCKS_SQL);
        takeServerRead(server, { from, to: deps.now() }, calls, Number(blocks?.n));
      } catch {
        server.reason = "the run's database could not be read";
        await open?.end().catch(() => {});
        open = undefined;
      }
      await pause(SERVER_EVERY_MS);
    }
    await open?.end().catch(() => {});
  };

  const writing = async () => {
    while (!signal.aborted) {
      write("not finished");
      await pause(WRITE_EVERY_MS);
    }
  };

  const tell = liveLines(start);
  const telling = async () => {
    while (!signal.aborted) {
      for (const line of tell(tracks, deps.now())) say(line);
      await pause(TELL_EVERY_MS);
    }
  };

  for (const { index, apiLevel } of context.phones) {
    if (Number(apiLevel) >= FIRST_API_THAT_SAYS) continue;
    say(`Phone ${index}: its Android does not say which sound mode or speaker it uses, so this phone cannot be judged for the earpiece. Everything else is recorded.`);
  }
  say(`Recording into data/phone-runs/${name}`);
  let end = "ended by hand";
  const sources = [writing(), telling(), ...(context.database ? [askServer(context.database)] : []),
    ...tracks.flatMap((track) => [clocks(track), log(track), dumps(track)])];
  try {
    await Promise.all(sources);
  } catch {
    end = "stopped by a fault";
    say("The recording stopped because of a fault in the program. Report this.");
    stop.abort();
    await Promise.allSettled(sources);
  }
  context.signal.removeEventListener("abort", pressed);
  write(end);
  say(failure
    ? `The record is NOT complete: its last write failed (${failure}). The file data/phone-runs/${name} is older, if it is there, and says "not finished".`
    : `The record of this run: data/phone-runs/${name}`);
  return { file: name, text };
}
