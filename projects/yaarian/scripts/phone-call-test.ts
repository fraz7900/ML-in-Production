import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { withBackend, type WithBackendOptions } from "./e2e-backend.js";
import {
  CleanupStack,
  readProcessStartTime,
  sanitizeText,
  writeRunNote,
  type RunNote,
} from "./phone-test-cleanup.js";
import {
  PHONE_PORTS,
  addReverseMapping,
  checkPhoneHealth,
  checkPhones,
  forceStopAppOnPhone,
  prepareAppOnPhone,
  removeReverseMapping,
  resolveAdb,
  verifyReversePortsFree,
  type ExecAdb,
  type ExecResult,
  type PhoneInfo,
} from "./phone-test-phones.js";
import {
  dropIsolatedDatabase,
  execLiveKitScript,
  isPortInUse,
  startMetroProcess,
  stopFromNote,
  type MetroHandle,
} from "./phone-test-servers.js";

const yaarianDir = fileURLToPath(new URL("../", import.meta.url));
export const EXPECTED_APK_SHA256 = "d16199b9a8896b4a63be4dc1408e320ca82b4176b2697f91ae618d80c38be5c7"; // pragma: allowlist secret
export const DEFAULT_NOTE_PATH = join(yaarianDir, "data", "phone-call-test.json");
export const DEFAULT_APK_PATH = join(yaarianDir, "data", "yaarian-debug.apk");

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
  expectedApkSha256: string;
  print: (line: string) => void;
  resolveAdb: () => string | null;
  execAdb: ExecAdb;
  execLiveKit: (cmd: "start" | "stop") => Promise<ExecResult>;
  checkPort: (port: number) => Promise<boolean>;
  runWithBackend: (run: (base: URL) => Promise<void>, opts?: WithBackendOptions) => Promise<void>;
  startMetro: () => Promise<MetroHandle>;
  readFileSha256: (path: string) => Promise<string>;
  fileExists: (path: string) => boolean;
  readProcessStartTime: (pid: number) => string | null;
  killProcess: (pid: number) => boolean;
  dropDatabase: (dbName: string) => Promise<void>;
  onSigint: (handler: () => void) => () => void;
  measureStep: (ctx: MeasureContext) => Promise<"not_measured" | "pass" | "fail">;
}

function defaultExecAdb(adb: string, args: string[]): Promise<ExecResult> {
  return new Promise<ExecResult>((resolve) => {
    execFile(adb, args, { timeout: 60_000 }, (error, stdout, stderr) => {
      resolve({
        ok: error === null,
        stdout: String(stdout ?? ""),
        stderr: String(stderr ?? ""),
        code: error ? (typeof error.code === "number" ? error.code : 1) : 0,
      });
    });
  });
}

function findAdbOnPath(): string | null {
  for (const dir of (process.env.PATH ?? "").split(":")) {
    if (!dir) continue;
    const candidate = join(dir, "adb");
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

async function computeFileSha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  const stream = createReadStream(path);
  for await (const chunk of stream) {
    hash.update(chunk);
  }
  return hash.digest("hex");
}

function waitForAbort(signal: AbortSignal): Promise<"not_measured"> {
  if (signal.aborted) return Promise.resolve("not_measured");
  return new Promise((resolve) => {
    signal.addEventListener("abort", () => resolve("not_measured"), { once: true });
  });
}

export function createDefaultDeps(): PhoneCallTestDeps {
  return {
    env: process.env,
    nowMs: () => Date.now(),
    notePath: DEFAULT_NOTE_PATH,
    expectedApkSha256: EXPECTED_APK_SHA256,
    print: (line: string) => process.stdout.write(`${line}\n`),
    resolveAdb: () => resolveAdb(process.env, existsSync, findAdbOnPath),
    execAdb: defaultExecAdb,
    execLiveKit: execLiveKitScript,
    checkPort: isPortInUse,
    runWithBackend: withBackend,
    startMetro: () => startMetroProcess(8081),
    readFileSha256: computeFileSha256,
    fileExists: existsSync,
    readProcessStartTime,
    killProcess: (pid: number) => {
      try {
        process.kill(pid, "SIGTERM");
        return true;
      } catch {
        return false;
      }
    },
    dropDatabase: dropIsolatedDatabase,
    onSigint: (handler: () => void) => {
      process.on("SIGINT", handler);
      return () => { process.off("SIGINT", handler); };
    },
    measureStep: (ctx) => waitForAbort(ctx.signal),
  };
}

export function parseCliArgs(argv: string[]): PhoneCallTestOptions | { error: string } {
  if (argv.includes("--stop")) {
    if (argv.length !== 1) return { error: "Usage: phone-call-test.ts --proof a|b [--apk <path>] | --stop" };
    return { mode: "stop" };
  }
  let proof: "a" | "b" | undefined;
  let apkPath = DEFAULT_APK_PATH;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--proof") {
      const val = argv[++i];
      if (val !== "a" && val !== "b") return { error: "Use --proof a or --proof b." };
      proof = val;
    } else if (arg === "--apk") {
      const val = argv[++i];
      if (!val) return { error: "Missing path after --apk." };
      apkPath = val;
    } else {
      return { error: "Usage: phone-call-test.ts --proof a|b [--apk <path>] | --stop" };
    }
  }
  if (!proof) return { error: "Usage: phone-call-test.ts --proof a|b [--apk <path>] | --stop" };
  return { mode: "run", proof, apkPath };
}

export async function runPhoneCallTest(
  options: PhoneCallTestOptions,
  deps: PhoneCallTestDeps = createDefaultDeps(),
): Promise<number> {
  if (options.mode === "stop") {
    return stopFromNote(deps);
  }
  if (deps.env.YAARIAN_E2E_BASE_URL !== undefined) {
    deps.print("Refused: unset YAARIAN_E2E_BASE_URL before running phone-call-test.");
    return 1;
  }

  const secrets: string[] = [];
  const say = (line: string) => deps.print(sanitizeText(line, secrets));
  const outerCleanup = new CleanupStack();
  const innerCleanup = new CleanupStack();
  const abortController = new AbortController();
  const note: RunNote = { version: 1, startedAt: new Date(deps.nowMs()).toISOString() };
  let interrupted = false;
  let releaseBackend!: () => void;
  const backendDone = new Promise<void>((resolve) => { releaseBackend = resolve; });

  const unsubscribeSigint = deps.onSigint(() => {
    if (!interrupted) {
      interrupted = true;
      say("Stopping on Ctrl-C ...");
      abortController.abort();
      releaseBackend();
    } else {
      say("Already stopping; please wait for clean-up to finish.");
    }
  });

  const throwIfAborted = () => {
    if (abortController.signal.aborted) throw new Error("Interrupted by Ctrl-C.");
  };

  let exitCode = 1;
  const allLeftovers: Array<{ label: string; command: string }> = [];
  try {
    // Step 1: check phones
    const adb = deps.resolveAdb();
    if (!adb) {
      say("Step 1: check phones ... failed: adb not found. Add platform-tools to PATH or set ANDROID_HOME.");
      return 1;
    }
    const phoneCheck = await checkPhones(adb, options.proof === "a" ? 1 : 2, deps.execAdb, deps.nowMs());
    if ("error" in phoneCheck) {
      say(`Step 1: check phones ... failed: ${phoneCheck.error}`);
      return 1;
    }
    const phones = phoneCheck.phones;
    for (const phone of phones) secrets.push(phone.serial);
    say(`Step 1: check phones ... done (${phones.length} ready)`);
    throwIfAborted();

    // Step 2: start phone-test LiveKit
    let livekitAttempted = false;
    outerCleanup.push("Stop LiveKit", async () => {
      if (!livekitAttempted) return;
      const res = await deps.execLiveKit("stop");
      if (!res.ok) throw new Error("LiveKit stop failed");
      const warned = /WARNING:.*token/i.exec(`${res.stdout}\n${res.stderr}`);
      if (warned) say(warned[0]);
      say("Step 8: stop LiveKit ... done");
    }, "bash scripts/phone-test-livekit.sh stop");
    livekitAttempted = true;
    note.livekitStarted = true;
    writeRunNote(deps.notePath, note);
    const lk = await deps.execLiveKit("start");
    if (!lk.ok) {
      say("Step 2: start LiveKit ... failed: check Docker and ports 17880/17881.");
      return 1;
    }
    say("Step 2: start LiveKit ... done");
    throwIfAborted();

    // Step 3: check shared Postgres/Redis and start backend via withBackend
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
          throwIfAborted();

          // Step 4: start Metro
          if (await deps.checkPort(8081)) {
            say("Step 4: start Metro ... failed: port 8081 is already in use.");
            return;
          }
          let metro: MetroHandle | null = null;
          innerCleanup.push("Stop Metro", async () => {
            if (!metro) return;
            await metro.stop();
            say("Step 8: stop Metro ... done");
          }, "npx tsx scripts/phone-call-test.ts --stop");
          metro = await deps.startMetro();
          note.metro = {
            pid: metro.pid,
            startTime: deps.readProcessStartTime(metro.pid) ?? "",
            port: metro.port,
          };
          writeRunNote(deps.notePath, note);
          say("Step 4: start Metro ... done");
          throwIfAborted();

          // Step 5: adb reverse and /health check
          const addedPorts = new Set<number>();
          for (const phone of phones) {
            const busy = await verifyReversePortsFree(adb, phone, deps.execAdb);
            if (busy) {
              say(`Step 5: map ports ... failed: ${busy}`);
              return;
            }
            for (const phonePort of PHONE_PORTS) {
              const hostPort = phonePort === 3000 ? Number(backendBase.port) : phonePort;
              let added = false;
              innerCleanup.push(`Remove port ${phonePort} on phone ${phone.index}`, async () => {
                if (!added) return;
                await removeReverseMapping(adb, phone, phonePort, deps.execAdb);
              }, `adb reverse --remove tcp:${phonePort}`);
              added = await addReverseMapping(adb, phone, phonePort, hostPort, deps.execAdb);
              if (!added) {
                say(`Step 5: map ports ... failed: could not map port ${phonePort} on phone ${phone.index}.`);
                return;
              }
              addedPorts.add(phonePort);
              note.reversePorts = [...addedPorts];
              writeRunNote(deps.notePath, note);
            }
            const healthy = await checkPhoneHealth(adb, phone, deps.execAdb);
            if (!healthy) {
              say(`Step 5: map ports ... failed: phone ${phone.index} could not reach /health.`);
              return;
            }
          }
          say("Step 5: map ports ... done");
          throwIfAborted();

          // Step 6: check APK, install if missing, launch harness
          if (!deps.fileExists(options.apkPath)) {
            say("Step 6: prepare app ... failed: APK file not found.");
            return;
          }
          const sha = await deps.readFileSha256(options.apkPath);
          if (sha !== deps.expectedApkSha256) {
            say("Warning: APK SHA-256 differs from the recorded build.");
          }
          for (const phone of phones) {
            innerCleanup.push(`Force-stop app on phone ${phone.index}`, async () => {
              await forceStopAppOnPhone(adb, phone, deps.execAdb);
            }, "adb shell am force-stop com.anonymous.yaarian");
            const err = await prepareAppOnPhone(adb, phone, options.apkPath, deps.execAdb);
            if (err) {
              say(`Step 6: prepare app ... failed: ${err}`);
              return;
            }
          }
          say("Step 6: prepare app ... done");
          throwIfAborted();

          // Step 7: watch and measure (S4.4 replaces this stub)
          say("Step 7: watch and measure ... waiting for Ctrl-C (not measured yet)");
          const result = await deps.measureStep({
            proof: options.proof,
            phones,
            backendBase,
            signal: abortController.signal,
          });
          if (result === "not_measured") {
            say("Step 7: not measured yet (exiting non-zero so it is not read as PASS).");
            exitCode = 2;
          } else if (result === "pass") {
            exitCode = 0;
          } else {
            exitCode = 1;
          }
          void backendDone;
        } finally {
          allLeftovers.push(...(await innerCleanup.runAll()));
        }
      },
      {
        ...DEFAULT_PHONE_CALL_TEST_BACKEND_OPTIONS,
        onDatabasePlanned: (database) => {
          note.database = database;
          writeRunNote(deps.notePath, note);
        },
        onProcessStarted: (pid) => {
          note.backend = {
            pid,
            startTime: deps.readProcessStartTime(pid) ?? "",
            port: 0,
          };
          writeRunNote(deps.notePath, note);
        },
      },
    );
    say("Step 8: stop backend and drop database ... done");
    return exitCode;
  } catch {
    if (!interrupted) {
      say("Stopped after an unexpected error.");
    }
    return 1;
  } finally {
    allLeftovers.push(...(await innerCleanup.runAll()));
    allLeftovers.push(...(await outerCleanup.runAll()));
    if (allLeftovers.length === 0) {
      writeRunNote(deps.notePath, { version: 1, startedAt: note.startedAt, stopped: true });
    } else {
      for (const item of allLeftovers) {
        say(`Leftover: ${item.label}. Run: ${item.command}`);
      }
    }
    unsubscribeSigint();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const parsed = parseCliArgs(process.argv.slice(2));
  if ("error" in parsed) {
    process.stderr.write(`${parsed.error}\n`);
    process.exitCode = 1;
  } else {
    void runPhoneCallTest(parsed).then((code) => {
      process.exitCode = code;
    });
  }
}
