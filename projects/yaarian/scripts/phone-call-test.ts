import { randomBytes } from "node:crypto";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { MeasureContext, PhoneCallTestDeps, PhoneCallTestOptions } from "./phone-call-test-types.js";
import {
  createDefaultDeps as buildDefaultDeps,
  defaultExecAdb,
  parseCliArgs as parseArgs,
} from "./phone-call-test-deps.js";
import {
  backendLeftoversFromError,
  formatBackendStepFailure,
  formatStepFailure,
  runSteps,
  type StepDef,
} from "./phone-call-test-messages.js";
import {
  CleanupStack,
  PHONE_DB_TIMEOUT_MS,
  isSameProcess,
  readRunNote,
  sanitizeText,
  writeRunNote,
  writeStoppedNote,
  type Leftover,
  type PhoneNoteRecord,
  type RunNote,
} from "./phone-test-cleanup.js";
import { liveKitProblem, liveKitTokenWarning } from "./phone-test-filter.js";
import { acquireRunGuard, liveKitStoppedLine, notOursLine, stopOwnLiveKit, trackAdb, waitForAdb } from "./phone-test-guard.js";
import {
  ADB_INSTALL_TIMEOUT_MS,
  checkPhones,
  type PhoneInfo,
} from "./phone-test-phones.js";
import { showFile } from "./phone-show.js";
import {
  METRO_LOG_PATH,
  type MetroHandle,
} from "./phone-test-servers.js";
import { NOTE_FAILED, phoneSteps, untilCtrlC } from "./phone-test-steps.js";
import { FIND_LOST_RUN, STOP_CMD, UNREADABLE_NOTE_HINT, endItThere, refuseStop, stopFromNote } from "./phone-test-stop.js";

export { defaultExecAdb };
export type { MeasureContext, PhoneCallTestDeps, PhoneCallTestOptions };

const yaarianDir = fileURLToPath(new URL("../", import.meta.url));
export const EXPECTED_APK_SHA256 = "d16199b9a8896b4a63be4dc1408e320ca82b4176b2697f91ae618d80c38be5c7"; // pragma: allowlist secret
export const DEFAULT_NOTE_PATH = join(yaarianDir, "data", "phone-call-test.json");
export const DEFAULT_APK_PATH = join(yaarianDir, "data", "yaarian-debug.apk");
export const LIVEKIT_STOP_SCRIPT_TIMEOUT_MS = 180_000;
export const ADB_CALL_TIMEOUT_MS = 60_000;
export const LIVEKIT_CLEANUP_TIMEOUT_MS = LIVEKIT_STOP_SCRIPT_TIMEOUT_MS + 15_000;
export const ADB_CLEANUP_TIMEOUT_MS = ADB_CALL_TIMEOUT_MS + 15_000;
export const METRO_CLEANUP_TIMEOUT_MS = 15_000;
/** Longer than the limit of any adb call of a clean-up, so that each one ends before this wait does. */
export const ADB_WAIT_MS = ADB_CALL_TIMEOUT_MS + 5_000;

export const DEFAULT_PHONE_CALL_TEST_BACKEND_OPTIONS = {
  liveKitUrl: "ws://127.0.0.1:17880",
  warmupMinMessagesEach: "1",
  callRingTimeoutSeconds: "60",
  liveKitTokenTtlSeconds: "30",
} as const;

export function createDefaultDeps(): PhoneCallTestDeps {
  return buildDefaultDeps({
    notePath: DEFAULT_NOTE_PATH,
    expectedApkSha256: EXPECTED_APK_SHA256,
    adbCallTimeoutMs: ADB_CALL_TIMEOUT_MS,
  });
}

export function parseCliArgs(argv: string[]): PhoneCallTestOptions | { error: string } {
  return parseArgs(argv, DEFAULT_APK_PATH);
}

export async function runPhoneCallTest(
  options: PhoneCallTestOptions,
  deps: PhoneCallTestDeps = createDefaultDeps(),
): Promise<number> {
  // Reading a record touches no phone and no run, so it needs no lock.
  if (options.mode === "show") return showFile(options.file, deps.print);
  let release: (() => Promise<void>) | null;
  try {
    release = await acquireRunGuard(deps.notePath, deps.lockName);
  } catch (error) {
    deps.print(`Refused: the lock that keeps two runs apart could not be taken (${(error as NodeJS.ErrnoException).code ?? "no code"}). Nothing was changed. Report this code.`);
    return 1;
  }
  if (options.mode === "stop") {
    if (!release) return refuseStop(deps);
    try {
      return await stopFromNote(deps);
    } finally {
      await release();
    }
  }
  try {
    return await runGuarded(options, deps, release !== null);
  } finally {
    await release?.();
  }
}

async function runGuarded(
  options: Extract<PhoneCallTestOptions, { mode: "run" }>,
  deps: PhoneCallTestDeps,
  guarded: boolean,
): Promise<number> {
  if (deps.env.YAARIAN_E2E_BASE_URL !== undefined) {
    deps.print("Refused: unset YAARIAN_E2E_BASE_URL before running phone-call-test.");
    return 1;
  }

  const existing = readRunNote(deps.notePath);
  if (existing.status === "unreadable") {
    deps.print(`Refused: ${UNREADABLE_NOTE_HINT}`);
    return 1;
  }
  if (existing.status === "ok" && existing.note.stopped !== true) {
    if (existing.note.runner && isSameProcess(existing.note.runner, deps.readProcessStartTime)) {
      deps.print(`Refused: a phone-test run (pid ${existing.note.runner.pid}) is still running in another window. ${endItThere(existing.note.runner.pid)}`);
    } else {
      deps.print(`Refused: a previous phone-test run has not finished stopping. Run: ${STOP_CMD}. ${FIND_LOST_RUN}`);
    }
    return 1;
  }
  if (!guarded) {
    deps.print(`Refused: another phone-test run or --stop is starting or running on this computer, perhaps from another folder. Wait for it, or end it there with Ctrl-C. ${FIND_LOST_RUN}`);
    return 1;
  }

  const secrets: string[] = [];
  const say = (line: string) => deps.print(sanitizeText(line, secrets));
  const outerCleanup = new CleanupStack();
  const innerCleanup = new CleanupStack();
  const abortController = new AbortController();
  const runnerStart = deps.readProcessStartTime(process.pid);
  const note: RunNote = {
    version: 1,
    startedAt: new Date(deps.nowMs()).toISOString(),
    ...(runnerStart ? { runner: { pid: process.pid, startTime: runnerStart, port: 0 } } : {}),
  };
  let plannedDb: string | undefined;
  let backendPid: number | undefined;
  let noteWritten = false;
  let noteWriteFailed = false;
  let backendReady = false;
  let interrupted = false;

  const saveNote = (): boolean => {
    try {
      writeRunNote(deps.notePath, note);
      noteWritten = true;
      return true;
    } catch {
      if (!noteWriteFailed) {
        noteWriteFailed = true;
        say("Could not write the phone-test run note. Check permissions on data/ and try again.");
      }
      return false;
    }
  };

  const recordProcess = (kind: "backend" | "metro", label: "Backend" | "Metro", pid: number, port: number) => {
    const startTime = deps.readProcessStartTime(pid);
    if (!startTime) {
      say(`Warning: could not read start time for ${label} (pid ${pid}); it is not in the run note and must be ended by hand if this run breaks off.`);
      note.untracked = [...(note.untracked ?? []), { label, pid }];
    } else {
      note[kind] = { pid, startTime, port };
    }
    saveNote();
  };

  // One gate before the database, the backend and Metro: not stopping, and the note can be written now.
  const heldBack = (): string | null | undefined => (interrupted ? null : saveNote() ? undefined : NOTE_FAILED);
  let held: string | null | undefined;
  const holdBackend = () => {
    held = heldBack();
    if (held !== undefined) throw new Error("not begun");
  };

  const adbCalls = trackAdb(deps.execAdb);
  // The recorder reads each phone's log from the launch of the app on.
  const launched = new Map<string, number>();
  const stepAdb: typeof adbCalls.exec = (adb, args) => {
    if (args[3] === "am" && args[4] === "start") launched.set(args[1]!, performance.now());
    return adbCalls.exec(adb, args);
  };
  let waitingForAdb = false;
  let phones: PhoneInfo[] = [];
  const phoneName = (args: readonly string[]) => {
    const phone = phones.find((known) => known.serial === args[1]);
    return phone ? `phone ${phone.index}` : "a phone";
  };

  const installWait = () => {
    const install = adbCalls.open().find((args) => args[2] === "install");
    return install && `The install on ${phoneName(install)} cannot be broken off; waiting for it, at most ${ADB_INSTALL_TIMEOUT_MS / 60_000} minutes. Answering the phone's question or unplugging the phone ends the wait.`;
  };

  const unsubscribeSigint = deps.onSigint(() => {
    if (waitingForAdb) {
      say("Still waiting for a command to a phone; it has a limit and ends by itself.");
    } else if (!interrupted) {
      interrupted = true;
      say("Stopping on Ctrl-C ...");
      const wait = installWait();
      if (wait) say(wait);
      abortController.abort();
    } else {
      say(installWait() ?? "Already stopping; please wait for clean-up to finish.");
    }
  });

  let exitCode = 1;
  const allLeftovers: Leftover[] = [];
  const logPath = deps.metroLogPath ?? METRO_LOG_PATH;
  const stepErrorText = (step: StepDef, err: unknown) => formatStepFailure(step.num, err, logPath);
  try {
    const adb = deps.resolveAdb();
    if (!adb) {
      say("Step 1: check phones ... failed: adb not found. Add platform-tools to PATH or set ANDROID_HOME.");
      return 1;
    }
    const phoneRecords = new Map<string, PhoneNoteRecord>();

    const preBackendOk = await runSteps([
      {
        num: 1,
        name: "check phones",
        run: async () => {
          const check = await checkPhones(adb, options.proof === "a" ? 1 : 2, untilCtrlC(adbCalls.exec, abortController.signal), deps.nowMs);
          if ("error" in check) return check.error;
          phones = check.phones;
          for (const phone of phones) secrets.push(phone.serial);
          return null;
        },
      },
      {
        num: 2,
        name: "start LiveKit",
        run: async () => {
          let alreadyActive = false;
          const owner = randomBytes(16).toString("hex");
          note.livekitStarted = true;
          note.livekitOwner = owner;
          // Nothing is registered or started unless the note holds the owner.
          if (!saveNote()) {
            delete note.livekitStarted;
            delete note.livekitOwner;
            return "could not write the run note before starting LiveKit.";
          }
          outerCleanup.push("Stop LiveKit", async () => {
            if (alreadyActive) return;
            const res = await stopOwnLiveKit({ ...deps, print: say }, owner);
            // Also when the stop failed: the log may be saved already.
            const warned = liveKitTokenWarning(res);
            if (warned) say(warned);
            if (!res.ok) {
              const problem = liveKitProblem(res);
              const why = problem ? `${problem.line}. ${problem.wayOut}` : "the cause is not known. Start Docker if it is stopped";
              say(`Step 8: stop LiveKit ... failed: ${why}.`);
              throw new Error("LiveKit stop failed");
            }
            const notOurs = notOursLine(res);
            if (notOurs) say(notOurs);
            say(`Step 8: ${liveKitStoppedLine(res)}`);
          }, `${STOP_CMD} (first do what the line about LiveKit above says)`, LIVEKIT_CLEANUP_TIMEOUT_MS);
          say("Starting LiveKit in Docker; this can take a while ...");
          const lk = await deps.execLiveKit("start", abortController.signal, owner);
          if (lk.code === 3) {
            alreadyActive = true;
            note.livekitStarted = false;
            saveNote();
            return "another LiveKit run is active (another window or manual start). Stop it there with Ctrl-C or run: bash scripts/phone-test-livekit.sh stop";
          }
          if (lk.ok) return null;
          const problem = liveKitProblem(lk);
          return problem ? `${problem.line}. ${problem.wayOut}.` : "check Docker and ports 17880/17881.";
        },
      },
    ], say, abortController.signal, () => "unexpected error before starting the backend.");
    if (!preBackendOk) return 1;

    if (!(await deps.checkPort(5432))) {
      say("Step 3: start backend ... failed: shared Postgres is not listening on 127.0.0.1:5432. Run: docker compose -f infra/docker-compose.yml up -d postgres");
      return 1;
    }
    if (!(await deps.checkPort(6379))) {
      say("Step 3: start backend ... failed: shared Redis is not listening on 127.0.0.1:6379. Run: docker compose -f infra/docker-compose.yml up -d redis");
      return 1;
    }

    // What was never sent is not noted and leaves nothing behind.
    const holdDatabase = () => {
      try {
        holdBackend();
      } catch (error) {
        delete note.database;
        plannedDb = undefined;
        throw error;
      }
    };
    // Nothing is cleaned up in here, so that the backend stops as soon as this returns, not after the phones.
    await deps.runWithBackend(
      async (backendBase) => {
        backendReady = true;
        say("Step 3: start backend ... done");
        const ok = await runSteps([
          {
            num: 4,
            name: "start Metro",
            run: async () => {
              if (await deps.checkPort(8081)) return "port 8081 is already in use. Close the other Metro or program on it (find it: ss -ltnp | grep 8081), then run again.";
              const no = heldBack();
              if (no !== undefined) return no;
              let metro: MetroHandle | null = null;
              innerCleanup.push("Stop Metro", async () => {
                if (!metro) return;
                const written = await metro.stop();
                const where = written === false ? "its last lines could not be written; check the data folder" : `its last lines, for you only: data/${basename(logPath)}`;
                say(`Step 8: stop Metro ... done (${where})`);
              }, STOP_CMD, METRO_CLEANUP_TIMEOUT_MS);
              metro = await deps.startMetro({
                onProcessStarted: (pid) => recordProcess("metro", "Metro", pid, 8081),
                secrets,
                logPath,
              });
              if (!note.metro && !note.untracked?.some((u) => u.label === "Metro")) {
                recordProcess("metro", "Metro", metro.pid, metro.port);
              }
              return null;
            },
          },
          ...phoneSteps({
            adb, phones, phoneRecords, note, saveNote, backendBase, options, say, innerCleanup,
            // Every adb command of these steps is remembered until it has come back.
            deps: { ...deps, execAdb: stepAdb },
            cleanupTimeoutMs: ADB_CLEANUP_TIMEOUT_MS, signal: abortController.signal,
          }),
        ], say, abortController.signal, stepErrorText);
        if (!ok) return;

        // From here a run that ends without its clean-up may leave log readers, which --stop then says.
        note.recording = true;
        if (!saveNote()) {
          delete note.recording;
          say("Step 7: not begun: the note that a recording runs could not be written. Check permissions on data/ and run again.");
          return;
        }
        say(`Ready. Now tap Start on ${phones.length === 1 ? "the phone" : "both phones"}.`);
        say("Step 7: record the call ... (not measured yet). Press Ctrl-C to stop everything.");
        const result = await deps.measureStep({
          proof: options.proof, phones, backendBase, signal: abortController.signal,
          adb, execAdb: adbCalls.exec, database: plannedDb, launched, say,
        });
        // It came back, so it has ended its readers.
        delete note.recording;
        saveNote();
        if (result === "not_measured") {
          say("Step 7: not measured yet (exiting non-zero so it is not read as PASS).");
          exitCode = 2;
        } else {
          exitCode = result === "pass" ? 0 : 1;
        }
      },
      {
        ...DEFAULT_PHONE_CALL_TEST_BACKEND_OPTIONS,
        dbTimeoutMs: PHONE_DB_TIMEOUT_MS,
        onDatabasePlanned: (database) => {
          note.database = database;
          holdDatabase();
          plannedDb = database;
        },
        onDatabaseCreating: holdDatabase,
        onProcessPlanned: holdBackend,
        onProcessStarted: (pid) => { backendPid = pid; recordProcess("backend", "Backend", pid, 0); },
      },
    );
    say("Step 8: stop backend and drop database ... done");
  } catch (error) {
    const backendLeftovers = backendLeftoversFromError(error, plannedDb, backendPid);
    allLeftovers.push(...backendLeftovers);
    if (!backendReady && !interrupted) {
      say(`Step 3: start backend ... failed: ${held ?? formatBackendStepFailure(error)}`);
    }
    exitCode = 1;
  } finally {
    // LiveKit stops beside the phones: one that does not answer must not keep a call going.
    const cleaned = await Promise.all([innerCleanup.runAll(), outerCleanup.runAll()]);
    allLeftovers.push(...cleaned.flat());
    waitingForAdb = true;
    await waitForAdb(adbCalls, deps.adbWaitMs ?? ADB_WAIT_MS, phoneName, say);
    if (allLeftovers.length > 0) {
      for (const item of allLeftovers) say(`Leftover: ${item.label}. Run: ${item.command}`);
      if (noteWritten) {
        delete note.runner;
        if (!saveNote()) saveNote();
      }
      exitCode = 1;
    } else if (noteWritten && !writeStoppedNote(deps.notePath, note.startedAt)) {
      say("Could not update the phone-test run note. Check permissions on data/ and run --stop.");
      exitCode = 1;
    } else if (noteWritten && adbCalls.open().length === 0) {
      say("Everything this run started is stopped.");
    } else if (interrupted && !noteWritten) {
      say("Nothing was started, so nothing is left.");
    }
    if (allLeftovers.length > 0 || adbCalls.open().length > 0) {
      const left = allLeftovers.map((item) => item.label);
      if (adbCalls.open().length > 0) left.push("a command to a phone");
      say(`Not everything is stopped. Not done: ${left.join("; ")}.`);
    }
    unsubscribeSigint();
  }
  return exitCode;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const parsed = parseCliArgs(process.argv.slice(2));
  if ("error" in parsed) {
    process.stderr.write(`${parsed.error}\n`);
    process.exitCode = 1;
  } else {
    void runPhoneCallTest(parsed)
      .then((code) => { process.exitCode = code; })
      .catch(() => {
        process.stderr.write("Stopped after an unexpected error.\n");
        process.exitCode = 1;
      });
  }
}
