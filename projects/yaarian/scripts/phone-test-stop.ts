import { setTimeout as delay } from "node:timers/promises";

import {
  DB_NAME_RE,
  isSameProcess,
  readRunNote,
  sanitizeText,
  writeRunNote,
  type PhoneNoteRecord,
  type ProcessRecord,
  type RunNote,
} from "./phone-test-cleanup.js";
import {
  APP_PACKAGE,
  hasReverseMapping,
  listConnectedPhoneSerials,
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
  "Cannot read the phone-test run note. Check running processes (ps aux | grep e2e-server), Docker (docker ps), and adb devices, then remove data/phone-call-test.json manually once nothing of the test is left.";

export interface StopDeps {
  notePath: string;
  print: (line: string) => void;
  resolveAdb?: () => string | null;
  execAdb?: ExecAdb;
  execLiveKit: (cmd: "start" | "stop", signal?: AbortSignal) => Promise<ExecResult>;
  readProcessStartTime: (pid: number) => string | null;
  processExists: (pid: number) => boolean;
  killProcess: (pid: number, signal?: NodeJS.Signals) => boolean;
  dropDatabase: (dbName: string) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
  nowMs?: () => number;
}

async function waitUntilGone(
  record: ProcessRecord,
  timeoutMs: number,
  deps: StopDeps,
): Promise<boolean> {
  const sleep = deps.sleep ?? ((ms) => delay(ms));
  const now = deps.nowMs ?? (() => performance.now());
  const deadline = now() + timeoutMs;
  while (isSameProcess(record, deps.readProcessStartTime)) {
    if (now() >= deadline) return false;
    await sleep(STOP_POLL_INTERVAL_MS);
  }
  return true;
}

async function stopRecordedProcess(
  label: string,
  record: ProcessRecord,
  deps: StopDeps,
): Promise<"skipped" | "stopped" | "leftover"> {
  if (!isSameProcess(record, deps.readProcessStartTime)) {
    deps.print(`Stop ${label} ... skipped (process already gone or id reused)`);
    return "skipped";
  }
  deps.killProcess(record.pid, "SIGTERM");
  if (await waitUntilGone(record, STOP_SIGTERM_WAIT_MS, deps)) {
    deps.print(`Stop ${label} ... done`);
    return "stopped";
  }
  if (!isSameProcess(record, deps.readProcessStartTime)) {
    deps.print(`Stop ${label} ... done`);
    return "stopped";
  }
  deps.killProcess(record.pid, "SIGKILL");
  if (await waitUntilGone(record, STOP_SIGKILL_WAIT_MS, deps)) {
    deps.print(`Stop ${label} ... done`);
    return "stopped";
  }
  return "leftover";
}

async function cleanPhonesFromNote(
  note: RunNote,
  deps: StopDeps,
  leftovers: string[],
): Promise<void> {
  const phones: PhoneNoteRecord[] = note.phones ?? [];
  if (phones.length === 0) return;
  if (!note.phoneSalt) {
    leftovers.push(`Phones: recorded phone state cannot be matched without salt. Check adb devices and run: ${STOP_CMD}`);
    return;
  }
  const adb = deps.resolveAdb?.();
  if (!adb || !deps.execAdb) {
    leftovers.push(`Phones: adb not available to clean phones. Install or add platform-tools to PATH, then run: ${STOP_CMD}`);
    return;
  }
  const serials = await listConnectedPhoneSerials(adb, deps.execAdb);
  if (serials === null) {
    leftovers.push(`Phones: could not list connected phones. Replug them and run: ${STOP_CMD}`);
    return;
  }
  const byFingerprint = new Map<string, string>();
  for (const serial of serials) {
    byFingerprint.set(phoneFingerprint(note.phoneSalt, serial), serial);
  }
  for (const phone of phones) {
    const serial = byFingerprint.get(phone.fingerprint);
    if (!serial) {
      deps.print("A recorded phone is not connected; its port mappings ended with the connection. Close the Yaarian app on it manually if still open.");
      continue;
    }
    if (phone.appOpened) {
      const stopRes = await deps.execAdb(adb, ["-s", serial, "shell", "am", "force-stop", APP_PACKAGE]);
      if (!stopRes.ok) {
        leftovers.push(`Phone app: could not force-stop ${APP_PACKAGE}. Run: ${STOP_CMD}`);
      }
    }
    if (phone.reversePorts.length > 0) {
      const mappings = await readReverseMappings(adb, serial, deps.execAdb);
      if (mappings === null) {
        leftovers.push(`Phone ports: could not read mappings. Run: ${STOP_CMD}`);
        continue;
      }
      for (const port of phone.reversePorts) {
        if (!hasReverseMapping(mappings, port.phonePort, port.hostPort)) continue;
        const rmRes = await deps.execAdb(adb, ["-s", serial, "reverse", "--remove", `tcp:${port.phonePort}`]);
        if (!rmRes.ok) {
          leftovers.push(`Phone port ${port.phonePort}: could not remove mapping. Run: ${STOP_CMD}`);
        }
      }
    }
  }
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
    deps.print(`A phone-test run (pid ${note.runner.pid}) is still running in another window. End it there with Ctrl-C.`);
    return 1;
  }

  const leftovers: string[] = [];
  let backendStillRunning = false;

  if (note.metro) {
    const metroState = await stopRecordedProcess("Metro", note.metro, deps);
    if (metroState === "leftover") {
      leftovers.push(`Metro (pid ${note.metro.pid}): still running after SIGKILL. Check ps -p ${note.metro.pid}, then run: ${STOP_CMD}`);
    }
  }

  if (note.backend) {
    const backendState = await stopRecordedProcess("backend", note.backend, deps);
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

  if (note.livekitStarted) {
    const res = await deps.execLiveKit("stop");
    if (res.ok) {
      const warned = /WARNING:.*token/i.exec(`${res.stdout}\n${res.stderr}`);
      if (warned) deps.print(sanitizeText(warned[0]));
      deps.print("Stop LiveKit ... done");
    } else {
      leftovers.push("LiveKit: start Docker if it is stopped, then run: bash scripts/phone-test-livekit.sh stop");
    }
  }

  await cleanPhonesFromNote(note, deps, leftovers);

  if (leftovers.length === 0) {
    try {
      writeRunNote(deps.notePath, { version: 1, startedAt: note.startedAt, stopped: true });
    } catch {
      deps.print("Could not update the phone-test run note. Check permissions on data/ and try --stop again.");
      return 1;
    }
    return 0;
  }
  for (const item of leftovers) {
    deps.print(`Leftover: ${sanitizeText(item)}`);
  }
  return 1;
}
