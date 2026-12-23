import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { WithBackendOptions } from "./e2e-backend.js";
import {
  createDefaultDeps as buildDefaultDeps,
  defaultExecAdb,
  parseCliArgs as parseArgs,
} from "./phone-call-test-deps.js";
import {
  backendLeftoversFromError,
  formatBackendStepFailure,
  formatMetroStepFailure,
  runSteps,
  type StepDef,
} from "./phone-call-test-messages.js";
import {
  CleanupStack,
  isSameProcess,
  readRunNote,
  sanitizeText,
  writeRunNote,
  type Leftover,
  type PhoneNoteRecord,
  type RunNote,
} from "./phone-test-cleanup.js";
import {
  PHONE_PORTS,
  addReverseMapping,
  checkPhoneHealth,
  checkPhones,
  forceStopAppOnPhone,
  hasReverseMapping,
  phoneFingerprint,
  prepareAppOnPhone,
  readReverseMappings,
  removeReverseMapping,
  verifyReversePortsFree,
  type ExecAdb,
  type ExecResult,
  type PhoneInfo,
} from "./phone-test-phones.js";
import {
  METRO_LOG_PATH,
  type MetroHandle,
  type StartMetroOptions,
} from "./phone-test-servers.js";
import { STOP_CMD, UNREADABLE_NOTE_HINT, stopFromNote } from "./phone-test-stop.js";

export { defaultExecAdb };

const yaarianDir = fileURLToPath(new URL("../", import.meta.url));
export const EXPECTED_APK_SHA256 = "d16199b9a8896b4a63be4dc1408e320ca82b4176b2697f91ae618d80c38be5c7"; // pragma: allowlist secret
export const DEFAULT_NOTE_PATH = join(yaarianDir, "data", "phone-call-test.json");
export const DEFAULT_APK_PATH = join(yaarianDir, "data", "yaarian-debug.apk");
export const LIVEKIT_STOP_SCRIPT_TIMEOUT_MS = 90_000;
export const ADB_CALL_TIMEOUT_MS = 60_000;
export const LIVEKIT_CLEANUP_TIMEOUT_MS = LIVEKIT_STOP_SCRIPT_TIMEOUT_MS + 15_000;
export const ADB_CLEANUP_TIMEOUT_MS = ADB_CALL_TIMEOUT_MS + 15_000;
export const METRO_CLEANUP_TIMEOUT_MS = 15_000;

export const DEFAULT_PHONE_CALL_TEST_BACKEND_OPTIONS = {
  liveKitUrl: "ws://127.0.0.1:17880",
  warmupMinMessagesEach: "1",
  callRingTimeoutSeconds: "60",
  liveKitTokenTtlSeconds: "30",
} as const;

export type PhoneCallTestOptions =
  | { mode: "stop" }
  | { mode: "run"; proof: "a" | "b"; apkPath: string };

export interface MeasureContext {
  proof: "a" | "b";
  phones: PhoneInfo[];
  backendBase: URL;
  signal: AbortSignal;
}

export interface PhoneCallTestDeps {
  env: NodeJS.ProcessEnv;
  nowMs: () => number;
  notePath: string;
  metroLogPath?: string;
  expectedApkSha256: string;
  print: (line: string) => void;
  resolveAdb: () => string | null;
  execAdb: ExecAdb;
  execLiveKit: (cmd: "start" | "stop", signal?: AbortSignal) => Promise<ExecResult>;
  checkPort: (port: number) => Promise<boolean>;
  runWithBackend: (run: (base: URL) => Promise<void>, opts?: WithBackendOptions) => Promise<void>;
  startMetro: (opts?: StartMetroOptions) => Promise<MetroHandle>;
  readFileSha256: (path: string) => Promise<string>;
  fileExists: (path: string) => boolean;
  readProcessStartTime: (pid: number) => string | null;
  processExists: (pid: number) => boolean;
  killProcess: (pid: number, signal?: NodeJS.Signals) => boolean;
  dropDatabase: (dbName: string) => Promise<void>;
  onSigint: (handler: () => void) => () => void;
  measureStep: (ctx: MeasureContext) => Promise<"not_measured" | "pass" | "fail">;
  sleep?: (ms: number) => Promise<void>;
}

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
  if (options.mode === "stop") return stopFromNote(deps);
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
      deps.print(`Refused: a phone-test run (pid ${existing.note.runner.pid}) is still running in another window. End it there with Ctrl-C.`);
    } else {
      deps.print(`Refused: a previous phone-test run has not finished stopping. Run: ${STOP_CMD}`);
    }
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
  let innerCleaned = false;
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

  const unsubscribeSigint = deps.onSigint(() => {
    if (!interrupted) {
      interrupted = true;
      say("Stopping on Ctrl-C ...");
      abortController.abort();
    } else {
      say("Already stopping; please wait for clean-up to finish.");
    }
  });

  let exitCode = 1;
  const allLeftovers: Leftover[] = [];
  const logPath = deps.metroLogPath ?? METRO_LOG_PATH;
  const stepErrorText = (_step: StepDef, err: unknown) => formatMetroStepFailure(err, logPath);
  try {
    const adb = deps.resolveAdb();
    if (!adb) {
      say("Step 1: check phones ... failed: adb not found. Add platform-tools to PATH or set ANDROID_HOME.");
      return 1;
    }
    let phones: PhoneInfo[] = [];
    const phoneRecords = new Map<string, PhoneNoteRecord>();

    const preBackendOk = await runSteps([
      {
        num: 1,
        name: "check phones",
        run: async () => {
          const check = await checkPhones(adb, options.proof === "a" ? 1 : 2, deps.execAdb, deps.nowMs());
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
          outerCleanup.push("Stop LiveKit", async () => {
            if (alreadyActive) return;
            const res = await deps.execLiveKit("stop");
            if (!res.ok) throw new Error("LiveKit stop failed");
            const warned = /WARNING:.*token/i.exec(`${res.stdout}\n${res.stderr}`);
            if (warned) say(warned[0]);
            say("Step 8: stop LiveKit ... done");
          }, "Start Docker if it is stopped, then run: bash scripts/phone-test-livekit.sh stop", LIVEKIT_CLEANUP_TIMEOUT_MS);
          note.livekitStarted = true;
          if (!saveNote()) return "could not write the run note before starting LiveKit.";
          const lk = await deps.execLiveKit("start", abortController.signal);
          if (lk.code === 3) {
            alreadyActive = true;
            note.livekitStarted = false;
            saveNote();
            return "another LiveKit run is active (another window or manual start). Stop it there with Ctrl-C or run: bash scripts/phone-test-livekit.sh stop";
          }
          return lk.ok ? null : "check Docker and ports 17880/17881.";
        },
      },
    ], say, abortController.signal, () => "unexpected error before starting the backend.");
    if (!preBackendOk) return 1;

    if (!(await deps.checkPort(5432))) {
      say("Step 3: start backend ... failed: shared Postgres is not listening on 127.0.0.1:5432.");
      return 1;
    }
    if (!(await deps.checkPort(6379))) {
      say("Step 3: start backend ... failed: shared Redis is not listening on 127.0.0.1:6379.");
      return 1;
    }

    await deps.runWithBackend(
      async (backendBase) => {
        try {
          say("Step 3: start backend ... done");
          const ok = await runSteps([
            {
              num: 4,
              name: "start Metro",
              run: async () => {
                if (await deps.checkPort(8081)) return "port 8081 is already in use.";
                let metro: MetroHandle | null = null;
                innerCleanup.push("Stop Metro", async () => {
                  if (!metro) return;
                  await metro.stop();
                  say("Step 8: stop Metro ... done");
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
            {
              num: 5,
              name: "map ports",
              run: async () => {
                if (!note.phoneSalt) note.phoneSalt = randomBytes(16).toString("hex");
                for (const phone of phones) {
                  const busy = await verifyReversePortsFree(adb, phone, deps.execAdb);
                  if (busy) return busy;
                  const fp = phoneFingerprint(note.phoneSalt, phone.serial);
                  const record: PhoneNoteRecord = { fingerprint: fp, reversePorts: [], appOpened: false };
                  phoneRecords.set(phone.serial, record);
                  note.phones = [...phoneRecords.values()];
                  saveNote();
                  for (const phonePort of PHONE_PORTS) {
                    const hostPort = phonePort === 3000 ? Number(backendBase.port) : phonePort;
                    let added = false;
                    let uncertain = false;
                    innerCleanup.push(`Remove port ${phonePort} on phone ${phone.index}`, async () => {
                      if (added) {
                        await removeReverseMapping(adb, phone, phonePort, deps.execAdb);
                      } else if (uncertain) {
                        const mappings = await readReverseMappings(adb, phone.serial, deps.execAdb);
                        if (mappings === null) {
                          throw new Error(`Could not confirm port ${phonePort} on phone ${phone.index}.`);
                        }
                        if (hasReverseMapping(mappings, phonePort, hostPort)) {
                          await removeReverseMapping(adb, phone, phonePort, deps.execAdb);
                        }
                      }
                    }, STOP_CMD, ADB_CLEANUP_TIMEOUT_MS);
                    record.reversePorts.push({ phonePort, hostPort });
                    note.phones = [...phoneRecords.values()];
                    saveNote();
                    added = await addReverseMapping(adb, phone, phonePort, hostPort, deps.execAdb);
                    if (!added) {
                      uncertain = true;
                      return `could not map port ${phonePort} on phone ${phone.index}.`;
                    }
                  }
                  if (!(await checkPhoneHealth(adb, phone, deps.execAdb))) {
                    return `phone ${phone.index} could not reach /health.`;
                  }
                }
                return null;
              },
            },
            {
              num: 6,
              name: "prepare app",
              run: async () => {
                if (!deps.fileExists(options.apkPath)) return "APK file not found.";
                if ((await deps.readFileSha256(options.apkPath)) !== deps.expectedApkSha256) {
                  say("Warning: APK SHA-256 differs from the recorded build.");
                }
                for (const phone of phones) {
                  const record = phoneRecords.get(phone.serial);
                  if (record) {
                    record.appOpened = true;
                    note.phones = [...phoneRecords.values()];
                    saveNote();
                  }
                  innerCleanup.push(`Force-stop app on phone ${phone.index}`, async () => {
                    await forceStopAppOnPhone(adb, phone, deps.execAdb);
                  }, STOP_CMD, ADB_CLEANUP_TIMEOUT_MS);
                  const err = await prepareAppOnPhone(adb, phone, options.apkPath, deps.execAdb);
                  if (err) return err;
                }
                return null;
              },
            },
          ], say, abortController.signal, stepErrorText);
          if (!ok) return;

          say("Step 7: watch and measure ... waiting for Ctrl-C (not measured yet)");
          const result = await deps.measureStep({ proof: options.proof, phones, backendBase, signal: abortController.signal });
          if (result === "not_measured") {
            say("Step 7: not measured yet (exiting non-zero so it is not read as PASS).");
            exitCode = 2;
          } else {
            exitCode = result === "pass" ? 0 : 1;
          }
        } finally {
          innerCleaned = true;
          allLeftovers.push(...(await innerCleanup.runAll()));
        }
      },
      {
        ...DEFAULT_PHONE_CALL_TEST_BACKEND_OPTIONS,
        onDatabasePlanned: (database) => { plannedDb = database; note.database = database; saveNote(); },
        onProcessStarted: (pid) => { backendPid = pid; recordProcess("backend", "Backend", pid, 0); },
      },
    );
    say("Step 8: stop backend and drop database ... done");
  } catch (error) {
    const backendLeftovers = backendLeftoversFromError(error, plannedDb, backendPid);
    allLeftovers.push(...backendLeftovers);
    if (backendLeftovers.length === 0 && !interrupted) {
      say(`Step 3: start backend ... failed: ${formatBackendStepFailure(error)}`);
    }
    exitCode = 1;
  } finally {
    if (!innerCleaned) {
      allLeftovers.push(...(await innerCleanup.runAll()));
    }
    allLeftovers.push(...(await outerCleanup.runAll()));
    if (allLeftovers.length > 0) {
      for (const item of allLeftovers) say(`Leftover: ${item.label}. Run: ${item.command}`);
      if (noteWritten && !noteWriteFailed) {
        delete note.runner;
        saveNote();
      }
      exitCode = 1;
    } else if (noteWritten && !noteWriteFailed) {
      try {
        writeRunNote(deps.notePath, { version: 1, startedAt: note.startedAt, stopped: true });
      } catch {
        say("Could not update the phone-test run note. Check permissions on data/ and run --stop.");
        exitCode = 1;
      }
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
