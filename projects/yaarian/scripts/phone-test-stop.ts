import { setTimeout as delay } from "node:timers/promises";

import {
  DB_NAME_RE,
  isSameProcess,
  readRunNote,
  sanitizeText,
  writeRunNote,
  writeStoppedNote,
  type PhoneNoteRecord,
  type ProcessRecord,
  type RunNote,
} from "./phone-test-cleanup.js";
import { liveKitProblem, liveKitTokenWarning } from "./phone-test-filter.js";
import { BY_HAND_STOP, liveKitStoppedLine, notOursLine, stopOwnLiveKit, type LiveKitStopDeps } from "./phone-test-guard.js";
import {
  APP_PACKAGE,
  hasReverseMapping,
  parseAdbDevices,
  phoneFingerprint,
  readReverseMappings,
  type ExecAdb,
  type ExecResult,
} from "./phone-test-phones.js";

export const STOP_SIGTERM_WAIT_MS = 10_000;
export const STOP_SIGKILL_WAIT_MS = 5_000;
export const STOP_POLL_INTERVAL_MS = 100;
export const STOP_CMD = "npx tsx scripts/phone-call-test.ts --stop";
export const UNREADABLE_NOTE_HINT =
  "Cannot read the phone-test run note. Check running processes (ps aux | grep e2e-server), Metro on port 8081 (ss -ltnp | grep 8081), test databases named yaarian_e2e_*, Docker (docker ps), and adb devices, then remove data/phone-call-test.json manually once nothing of the test is left.";
export const PHONE_WAY_OUT = `${STOP_CMD} (first close the app on that phone by hand and unplug it for a moment, which removes its ports)`;
export const FIND_LOST_RUN = "If you cannot find that window: pgrep -af 'require.*phone-call-test' (one line for each run), then kill -INT and kill -CONT on that number.";
export function endItThere(pid: number): string {
  return `End it there with Ctrl-C. If its window is gone or it is suspended: kill -INT ${pid}; kill -CONT ${pid}`;
}

export interface StopDeps {
  notePath: string;
  print: (line: string) => void;
  resolveAdb?: () => string | null;
  execAdb?: ExecAdb;
  execLiveKit: LiveKitStopDeps["execLiveKit"];
  onSigint?: LiveKitStopDeps["onSigint"];
  readProcessStartTime: (pid: number) => string | null;
  processExists: (pid: number) => boolean;
  killProcess: (pid: number, signal?: NodeJS.Signals) => boolean;
  dropDatabase: (dbName: string) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
  nowMs?: () => number;
}

/** "unknown": the number exists but its start time cannot be read, so it may or may not be ours. */
function processState(record: ProcessRecord, deps: StopDeps): "same" | "gone" | "unknown" {
  const current = deps.readProcessStartTime(record.pid);
  if (current !== null) return current === record.startTime ? "same" : "gone";
  return deps.processExists(record.pid) ? "unknown" : "gone";
}

async function waitUntilGone(
  record: ProcessRecord,
  timeoutMs: number,
  deps: StopDeps,
): Promise<boolean> {
  const sleep = deps.sleep ?? ((ms) => delay(ms));
  const now = deps.nowMs ?? (() => performance.now());
  const deadline = now() + timeoutMs;
  while (processState(record, deps) !== "gone") {
    if (now() >= deadline) return false;
    await sleep(STOP_POLL_INTERVAL_MS);
  }
  return true;
}

async function stopRecordedProcess(
  label: string,
  record: ProcessRecord,
  deps: StopDeps,
): Promise<"skipped" | "stopped" | "leftover" | "unknown"> {
  const before = processState(record, deps);
  if (before === "gone") {
    deps.print(`Stop ${label} ... skipped (process already gone or id reused)`);
    return "skipped";
  }
  // Only what is surely ours gets a signal.
  if (before === "unknown") return "unknown";
  deps.killProcess(record.pid, "SIGTERM");
  let gone = await waitUntilGone(record, STOP_SIGTERM_WAIT_MS, deps);
  if (!gone && processState(record, deps) === "same") {
    deps.killProcess(record.pid, "SIGKILL");
    gone = await waitUntilGone(record, STOP_SIGKILL_WAIT_MS, deps);
  }
  if (gone) {
    deps.print(`Stop ${label} ... done`);
    return "stopped";
  }
  return processState(record, deps) === "same" ? "leftover" : "unknown";
}

const unknownProcess = (label: string, pid: number) =>
  `${label} (pid ${pid}): it cannot be told whether this is still the test's. Check ps -p ${pid}, end it if it is, then run: ${STOP_CMD}`;

function writeNote(notePath: string, note: RunNote): boolean {
  try {
    writeRunNote(notePath, note);
    return true;
  } catch {
    return false;
  }
}

/** The time of this computer, or the stored words if they are not a time. */
function shownTime(startedAt: string): string {
  const began = new Date(startedAt);
  return Number.isNaN(began.getTime()) ? startedAt : began.toLocaleString("sv-SE").slice(0, 16);
}

const hasWork = (phone: PhoneNoteRecord) => phone.appOpened || phone.reversePorts.length > 0;

/** What the note still holds for the phones; for the last line when --stop ends before it has looked. */
function stillHeld(note: RunNote): string[] {
  return (note.phones ?? []).flatMap((phone, i) => {
    const ports = phone.reversePorts.map((port) => port.phonePort).join(", ");
    return [...(phone.appOpened ? [`the app on phone ${i + 1}`] : []), ...(ports ? [`ports ${ports} on phone ${i + 1}`] : [])];
  });
}

/** Positive only: a lost or late answer does not say that the app is closed. */
function sawNoApp(res: ExecResult): boolean {
  return !res.timedOut && res.stdout.trim() === "" && (res.ok || (res.code === 1 && res.stderr.trim() === ""));
}

/** False: the note could not be written, which was said, and nothing more may be done. */
async function cleanPhonesFromNote(
  note: RunNote,
  deps: StopDeps,
  leftovers: string[],
  byHand: string[],
): Promise<boolean> {
  const phones: PhoneNoteRecord[] = (note.phones ?? []).filter(hasWork);
  if (phones.length === 0) return true;
  const done: string[] = [];
  // Tried before each thing and written after it, so that a later --stop does only what is left.
  const keep = () => writeNote(deps.notePath, note);
  const halt = (unnoted: boolean) => {
    const repeat = unnoted ? " The note does not show the last of these as done; the next --stop only looks, and does not do it again." : "";
    deps.print(`Could not write the phone-test run note, so --stop ends here. Already done on the phones: ${done.join(", ") || "nothing"}.${repeat} Check permissions and free space on data/, then run: ${STOP_CMD}`);
    return false;
  };
  if (!note.phoneSalt) {
    leftovers.push(`Phones: recorded phone state cannot be matched without salt. Check adb devices and run: ${STOP_CMD}`);
    return true;
  }
  const adb = deps.resolveAdb?.();
  if (!adb || !deps.execAdb) {
    leftovers.push(`Phones: adb not available to clean phones. Install or add platform-tools to PATH, then run: ${STOP_CMD}`);
    return true;
  }
  const listed = await deps.execAdb(adb, ["devices"]);
  if (!listed.ok) {
    leftovers.push(`Phones: could not list connected phones. First make 'adb devices' answer (adb kill-server, replug), then run: ${STOP_CMD}`);
    return true;
  }
  deps.print(`Cleaning up the phones of the run that began ${shownTime(note.startedAt)} (this computer's time): closing the app, removing its port mappings.`);
  const byFingerprint = new Map<string, string>();
  const notReady = new Set<string>();
  for (const { serial, state } of parseAdbDevices(listed.stdout)) {
    byFingerprint.set(phoneFingerprint(note.phoneSalt, serial), serial);
    if (state !== "device") notReady.add(serial);
  }
  for (const phone of phones) {
    const name = `phone ${(note.phones ?? []).indexOf(phone) + 1}`;
    const serial = byFingerprint.get(phone.fingerprint);
    if (!serial) {
      deps.print(`P${name.slice(1)} is not connected; its port mappings ended with the connection.${phone.appOpened ? " Close the Yaarian app on it by hand if it is still open." : ""}`);
      phone.reversePorts = [];
      if (phone.appOpened) {
        byHand.push(`close the app by hand on the phone that is not connected (${name})`);
        // Now the person's to close: a later --stop only looks.
        phone.appState = "closing";
      }
      if (!keep()) return halt(false);
      continue;
    }
    if (notReady.has(serial)) {
      leftovers.push(`${name} is connected but not ready: accept 'Allow USB debugging?' on it or replug it, then run: ${STOP_CMD}`);
      continue;
    }
    deps.print(`Cleaning up ${name} ...`);
    const before = leftovers.length;
    const halted = await cleanOnePhone(phone, name, adb, serial, { execAdb: deps.execAdb, leftovers, done, keep });
    if (halted) return halt(halted === "unnoted");
    if (leftovers.length === before) deps.print("Clean up a phone ... done");
  }
  return true;
}

interface PhoneWork {
  execAdb: ExecAdb;
  leftovers: string[];
  done: string[];
  keep: () => boolean;
}

/**
 * Removes and closes only what the note calls "made"; for the rest it looks whether it is gone, and else says
 * what the person does. A string: the note could not be written, before ("noted") or after ("unnoted") an act.
 */
async function cleanOnePhone(
  phone: PhoneNoteRecord,
  name: string,
  adb: string,
  serial: string,
  { execAdb, leftovers, done, keep }: PhoneWork,
): Promise<"noted" | "unnoted" | null> {
  // A phone that once does not answer is not asked again.
  let silent = false;
  const ask: ExecAdb = async (path, args) => {
    const res = await execAdb(path, args);
    silent ||= res.timedOut === true;
    return res;
  };
  if (phone.appOpened) {
    const app = (...words: string[]) => ask(adb, ["-s", serial, "shell", ...words, APP_PACKAGE]);
    let closed: boolean;
    if (phone.appState === "made") {
      phone.appState = "closing";
      if (!keep()) return "noted";
      closed = (await app("am", "force-stop")).ok;
      if (closed) done.push(`closed the app on ${name}`);
      else leftovers.push(`close the app on ${name} by hand: it could not be closed from here. Then run: ${STOP_CMD}`);
    } else {
      closed = sawNoApp(await app("pidof"));
      phone.appState = "closing";
      if (!closed) leftovers.push(`close the app on ${name} by hand (Settings, Apps, Yaarian, Force stop): this does not close it, as it is not sure to be this run's. Then run: ${STOP_CMD}`);
    }
    if (closed) {
      phone.appOpened = false;
      delete phone.appState;
    }
    if (!keep()) return closed ? "unnoted" : "noted";
  }
  const blocked: number[] = [];
  for (const port of [...phone.reversePorts]) {
    if (silent) break;
    // Read again before each removal: a mapping can change while the one before is removed.
    const mappings = await readReverseMappings(adb, serial, ask);
    if (mappings === null) {
      if (!silent) leftovers.push(`ports on ${name}: they could not be read. Run: ${PHONE_WAY_OUT}`);
      break;
    }
    const there = hasReverseMapping(mappings, port.phonePort, port.hostPort);
    if (there) {
      if (port.state !== "made") {
        blocked.push(port.phonePort);
        continue;
      }
      phone.reversePorts = phone.reversePorts.map((other) => (other.phonePort === port.phonePort ? { ...other, state: "removing" as const } : other));
      if (!keep()) return "noted";
      if (!(await ask(adb, ["-s", serial, "reverse", "--remove", `tcp:${port.phonePort}`])).ok) {
        blocked.push(port.phonePort);
        continue;
      }
      done.push(`removed port ${port.phonePort} on ${name}`);
    }
    phone.reversePorts = phone.reversePorts.filter((other) => other.phonePort !== port.phonePort);
    if (!keep()) return there ? "unnoted" : "noted";
  }
  if (silent) leftovers.push(`close the app on ${name} by hand and unplug it for a moment: it does not answer. Then run: ${STOP_CMD}`);
  else if (blocked.length > 0) leftovers.push(`Unplug ${name} for a moment: that removes the ports ${blocked.join(", ")}, which this does not remove itself. Then run: ${STOP_CMD}`);
  return null;
}

/** Another run or --stop holds this folder: say so and change nothing. */
export function refuseStop(deps: StopDeps): number {
  const result = readRunNote(deps.notePath);
  const runner = result.status === "ok" ? result.note.runner : undefined;
  deps.print(runner && isSameProcess(runner, deps.readProcessStartTime)
    ? `A phone-test run (pid ${runner.pid}) is still running in another window. ${endItThere(runner.pid)}`
    : `A phone-test run or --stop is still running in another window, perhaps from another folder. Wait until it ends, then run: ${STOP_CMD}. ${FIND_LOST_RUN}`);
  return 1;
}

export async function stopFromNote(deps: StopDeps): Promise<number> {
  const result = readRunNote(deps.notePath);
  if (result.status === "missing") {
    deps.print("No previous phone-test run to stop.");
    return 0;
  }
  if (result.status === "unreadable") {
    deps.print(UNREADABLE_NOTE_HINT);
    return 1;
  }
  const note = result.note;
  if (note.stopped === true) {
    deps.print("No previous phone-test run to stop.");
    return 0;
  }
  if (note.runner && isSameProcess(note.runner, deps.readProcessStartTime)) {
    deps.print(`A phone-test run (pid ${note.runner.pid}) is still running in another window. ${endItThere(note.runner.pid)}`);
    return 1;
  }
  // A signal must not end it midway: a command could still be on its way to a phone while the next run begins.
  let phonesNow = false;
  const off = deps.onSigint?.(() => deps.print(phonesNow
    ? "--stop is cleaning up the phones and ends by itself; each command has a time limit."
    : "--stop goes on and ends by itself; each step has a time limit."));
  try {
    return await stopRun(note, deps, () => (phonesNow = true));
  } finally {
    off?.();
  }
}

async function stopRun(note: RunNote, deps: StopDeps, atPhones: () => void): Promise<number> {
  // Nothing is changed that could not be written down afterwards.
  if (!writeNote(deps.notePath, note)) {
    deps.print(`Could not write the phone-test run note, so --stop changed nothing. Check permissions and free space on data/, then run: ${STOP_CMD}`);
    return 1;
  }

  const leftovers: string[] = [];
  /** Said again in the last line. */
  const byHand: string[] = [];
  let backendStillRunning = false;
  let unsureBackend: number | undefined;

  if (note.metro) {
    const metroState = await stopRecordedProcess("Metro", note.metro, deps);
    if (metroState === "unknown") leftovers.push(unknownProcess("Metro", note.metro.pid));
    if (metroState === "leftover") {
      leftovers.push(`Metro (pid ${note.metro.pid}): still running after SIGKILL. Check ps -p ${note.metro.pid}, then run: ${STOP_CMD}`);
    }
  }

  if (note.backend) {
    const backendState = await stopRecordedProcess("backend", note.backend, deps);
    if (backendState === "unknown") {
      unsureBackend = note.backend.pid;
      leftovers.push(unknownProcess("Backend", note.backend.pid));
    }
    if (backendState === "leftover") {
      backendStillRunning = true;
      leftovers.push(`Backend (pid ${note.backend.pid}): still running after SIGKILL. Stop pid ${note.backend.pid}, then run: ${STOP_CMD}`);
    }
  }

  if (note.untracked) {
    for (const entry of note.untracked) {
      if (!deps.processExists(entry.pid)) {
        deps.print(`Check ${entry.label} (pid ${entry.pid}) ... gone`);
      } else {
        if (entry.label === "Backend") unsureBackend = entry.pid;
        leftovers.push(
          `${entry.label} (pid ${entry.pid}): process still exists with no recorded start time, so it was not killed; end it if it is ours, or if it is something else remove data/phone-call-test.json after checking that nothing of the test is left.`,
        );
      }
    }
  }

  if (note.database) {
    if (!DB_NAME_RE.test(note.database)) {
      deps.print("Drop database ... failed: recorded name does not match a phone-test database.");
      leftovers.push(`Database: refused to drop unexpected name. Inspect Postgres and remove data/phone-call-test.json.`);
    } else if (unsureBackend !== undefined) {
      leftovers.push(`Database ${note.database}: kept, as the backend (pid ${unsureBackend}) cannot be ruled out. Check ps -p ${unsureBackend}, then run: ${STOP_CMD}`);
    } else if (backendStillRunning) {
      deps.print("Drop database ... skipped: backend process is still running.");
      leftovers.push(`Database ${note.database}: end backend pid ${note.backend?.pid ?? "?"} with kill ${note.backend?.pid ?? "<pid>"}, then run: ${STOP_CMD}`);
    } else {
      try {
        await deps.dropDatabase(note.database);
        deps.print("Drop database ... done");
      } catch {
        leftovers.push(`Database ${note.database}: drop failed. Check Postgres is listening on 127.0.0.1:5432, then run: ${STOP_CMD}`);
      }
    }
  }

  if (note.livekitStarted && !note.livekitOwner) {
    deps.print(`This unfinished run is from an older version: it cannot be known whose LiveKit runs, so none was stopped. If it is yours, stop it by hand: ${BY_HAND_STOP}`);
    byHand.push("stop LiveKit, if it is yours, as said above");
  } else if (note.livekitStarted) {
    const res = await stopOwnLiveKit(deps, note.livekitOwner);
    // Also when the stop failed: the log may be saved already.
    const warned = liveKitTokenWarning(res);
    if (warned) deps.print(warned);
    if (res.ok) {
      const notOurs = notOursLine(res);
      if (notOurs) deps.print(notOurs);
      deps.print(`S${liveKitStoppedLine(res).slice(1)}`);
    } else {
      const problem = liveKitProblem(res) ?? { line: "it was not stopped", wayOut: "Start Docker if it is stopped" };
      leftovers.push(`LiveKit: ${problem.line}. ${problem.wayOut}, then run: ${STOP_CMD}`);
    }
  }

  atPhones();
  const noted = await cleanPhonesFromNote(note, deps, leftovers, byHand);

  if (note.recording) {
    deps.print("That run was recording, so an `adb logcat` that reads a phone's log may still run. It only reads; unplugging that phone ends it.");
    byHand.push("unplug each phone once");
  }

  if (noted && leftovers.length === 0) {
    if (!writeStoppedNote(deps.notePath, note.startedAt)) {
      deps.print("Could not update the phone-test run note. Check permissions on data/ and try --stop again.");
      return 1;
    }
    deps.print(byHand.length === 0
      ? "Everything of that run is stopped."
      : `Everything of that run that this computer can stop is stopped. Still to do: ${byHand.join("; ")}.`);
    return 0;
  }
  for (const item of leftovers) {
    deps.print(`Leftover: ${sanitizeText(item)}`);
  }
  const left = [...leftovers.map((item) => item.split(":")[0]!), ...byHand, ...(noted ? [] : stillHeld(note))];
  deps.print(`Not everything is stopped. Left: ${[...new Set(left)].join("; ")}.`);
  return 1;
}
