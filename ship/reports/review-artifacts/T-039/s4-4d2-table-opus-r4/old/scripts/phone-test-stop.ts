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
} from "./phone-test-phones.js";

export const STOP_SIGTERM_WAIT_MS = 10_000;
export const STOP_SIGKILL_WAIT_MS = 5_000;
export const STOP_POLL_INTERVAL_MS = 100;
export const STOP_CMD = "npx tsx scripts/phone-call-test.ts --stop";
export const UNREADABLE_NOTE_HINT =
  "Cannot read the phone-test run note. Check running processes (ps aux | grep e2e-server), Metro on port 8081 (ss -ltnp | grep 8081), test databases named yaarian_e2e_*, Docker (docker ps), and adb devices, then remove data/phone-call-test.json manually once nothing of the test is left.";
export const PHONE_WAY_OUT = `${STOP_CMD} (or unplug that phone, which ends its port mappings, close the app on it, and then run it)`;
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

/** False: the note could not be written, which was said, and nothing more may be done. */
async function cleanPhonesFromNote(
  note: RunNote,
  deps: StopDeps,
  leftovers: string[],
  byHand: string[],
): Promise<boolean> {
  const hasWork = (phone: PhoneNoteRecord) => phone.appOpened || phone.reversePorts.length > 0;
  const phones: PhoneNoteRecord[] = (note.phones ?? []).filter(hasWork);
  if (phones.length === 0) return true;
  const done: string[] = [];
  // Tried before each thing and written after it, so that a later --stop does only what is left.
  const keep = () => writeNote(deps.notePath, note);
  const halt = (unnoted: boolean) => {
    const repeat = unnoted ? " The note does not show the last of these, so the next --stop does it once more." : "";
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
      deps.print("A recorded phone is not connected; its port mappings ended with the connection. Close the Yaarian app on it manually if still open.");
      if (phone.appOpened) byHand.push("close the app by hand on the phone that is not connected");
      phone.appOpened = false;
      phone.reversePorts = [];
      if (!keep()) return halt(false);
      continue;
    }
    if (notReady.has(serial)) {
      leftovers.push(`Phone: connected but not ready. Accept 'Allow USB debugging?' on it or replug it, then run: ${PHONE_WAY_OUT}`);
      continue;
    }
    const before = leftovers.length;
    if (phone.appOpened) {
      if (!keep()) return halt(false);
      const stopRes = await deps.execAdb(adb, ["-s", serial, "shell", "am", "force-stop", APP_PACKAGE]);
      if (!stopRes.ok) {
        leftovers.push(`Phone app: could not force-stop ${APP_PACKAGE}. Run: ${PHONE_WAY_OUT}`);
      } else {
        phone.appOpened = false;
        done.push(`closed the app on ${name}`);
        if (!keep()) return halt(true);
      }
    }
    if (phone.reversePorts.length > 0) {
      for (const port of [...phone.reversePorts]) {
        // Read again before each removal: a mapping can change while the one before is removed.
        const mappings = await readReverseMappings(adb, serial, deps.execAdb);
        if (mappings === null) {
          leftovers.push(`Phone ports: could not read mappings. Run: ${PHONE_WAY_OUT}`);
          break;
        }
        const ours = hasReverseMapping(mappings, port.phonePort, port.hostPort);
        if (ours) {
          if (!keep()) return halt(false);
          const rmRes = await deps.execAdb(adb, ["-s", serial, "reverse", "--remove", `tcp:${port.phonePort}`]);
          if (!rmRes.ok) {
            leftovers.push(`Phone port ${port.phonePort}: could not remove mapping. Run: ${PHONE_WAY_OUT}`);
            continue;
          }
          done.push(`removed port ${port.phonePort} on ${name}`);
        }
        phone.reversePorts = phone.reversePorts.filter((other) => other !== port);
        if (!keep()) return halt(ours);
      }
    }
    if (leftovers.length === before) deps.print("Clean up a phone ... done");
  }
  return true;
}

/** Another run or --stop holds this folder: say so and change nothing. */
export function refuseStop(deps: StopDeps): number {
  const result = readRunNote(deps.notePath);
  const runner = result.status === "ok" ? result.note.runner : undefined;
  deps.print(runner && isSameProcess(runner, deps.readProcessStartTime)
    ? `A phone-test run (pid ${runner.pid}) is still running in another window. ${endItThere(runner.pid)}`
    : `A phone-test run or --stop is still running in another window, perhaps from another folder. Wait until it ends, then run: ${STOP_CMD}`);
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
  // Nothing is changed that could not be written down afterwards.
  if (!writeNote(deps.notePath, note)) {
    deps.print(`Could not write the phone-test run note, so --stop changed nothing. Check permissions and free space on data/, then run: ${STOP_CMD}`);
    return 1;
  }

  const leftovers: string[] = [];
  /** Nothing keeps these in the note; the last line names them again. */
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

  // Ending here would free the computer for a new run while a command is still on its way to a phone.
  const off = deps.onSigint?.(() => deps.print("--stop is cleaning up the phones and ends by itself; each command has a time limit."));
  const noted = await cleanPhonesFromNote(note, deps, leftovers, byHand).finally(() => off?.());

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
  deps.print("Not everything is stopped: what is left is named above.");
  return 1;
}
