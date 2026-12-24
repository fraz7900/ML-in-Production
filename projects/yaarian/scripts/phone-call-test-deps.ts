import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { join } from "node:path";

import { withBackend } from "./e2e-backend.js";
import type { PhoneCallTestDeps, PhoneCallTestOptions } from "./phone-call-test.js";
import { recordCall } from "./phone-recorder.js";
import { defaultRecordDeps } from "./phone-record-io.js";
import { showRecord } from "./phone-show.js";
import { dropIsolatedDatabase, readProcessStartTime } from "./phone-test-cleanup.js";
import { ADB_INSTALL_TIMEOUT_MS, resolveAdb, type ExecResult }from "./phone-test-phones.js";
import {
  METRO_LOG_PATH,
  execLiveKitScript,
  isPortInUse,
  startMetroProcess,
} from "./phone-test-servers.js";

export function defaultExecAdb(
  adb: string,
  args: string[],
  timeoutMs: number = 60_000,
): Promise<ExecResult> {
  return new Promise((resolve) => {
    const child = spawn(adb, args, {
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });

    let killTimer: NodeJS.Timeout | undefined;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid !== undefined) {
        try { process.kill(-child.pid, "SIGTERM"); } catch { /* already exited */ }
        killTimer = setTimeout(() => {
          try { process.kill(-child.pid!, "SIGKILL"); } catch { /* already exited */ }
        }, 2_000);
        killTimer.unref();
      }
    }, timeoutMs);
    timer.unref();

    const finish = (code: number | null) => {
      clearTimeout(timer);
      if (killTimer !== undefined) clearTimeout(killTimer);
      resolve({ ok: code === 0, stdout, stderr, code: code ?? 1, ...(timedOut && code !== 0 ? { timedOut } : {}) });
    };
    child.once("error", () => finish(1));
    child.once("close", (code) => finish(code));
  });
}

function findAdbOnPath(): string | null {
  for (const dir of (process.env.PATH ?? "").split(":")) {
    const candidate = dir ? join(dir, "adb") : "";
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

async function computeFileSha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

const ignore = () => {};
/** Printing to a terminal that is gone fails later, as an event; unheard, it would end the program mid-way. */
function outliveTheTerminal(): void {
  for (const stream of [process.stdout, process.stderr]) {
    if (!stream.listeners("error").includes(ignore)) stream.on("error", ignore);
  }
}

export function createDefaultDeps(defaults: {
  notePath: string;
  expectedApkSha256: string;
  adbCallTimeoutMs: number;
  /** Where the records of runs are written; tests give their own. */
  recordDir?: string;
}): PhoneCallTestDeps {
  return {
    env: process.env,
    nowMs: () => Date.now(),
    notePath: defaults.notePath,
    // One for all folders of this computer: two runs would use the same phones.
    lockName: "computer",
    metroLogPath: METRO_LOG_PATH,
    expectedApkSha256: defaults.expectedApkSha256,
    print: (line) => process.stdout.write(`${line}\n`),
    resolveAdb: () => resolveAdb(process.env, existsSync, findAdbOnPath),
    // Only the install gets the longer limit; a shorter one is for the caller to ask.
    execAdb: (adb, args, limitMs = defaults.adbCallTimeoutMs) =>
      defaultExecAdb(adb, args, args[2] === "install" ? ADB_INSTALL_TIMEOUT_MS : Math.min(limitMs, defaults.adbCallTimeoutMs)),
    execLiveKit: (cmd, signal, owner, onNotice) => execLiveKitScript(cmd, signal, undefined, undefined, owner, onNotice),
    checkPort: isPortInUse,
    runWithBackend: withBackend,
    startMetro: (opts) => startMetroProcess(8081, opts),
    readFileSha256: computeFileSha256,
    fileExists: existsSync,
    readProcessStartTime,
    processExists: (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch (error: unknown) {
        return (error as NodeJS.ErrnoException)?.code === "EPERM";
      }
    },
    killProcess: (pid, sig = "SIGTERM") => {
      try { process.kill(pid, sig); return true; } catch { return false; }
    },
    dropDatabase: dropIsolatedDatabase,
    // Also a closed terminal window (SIGHUP) and a plain kill (SIGTERM): all of them mean "tidy up and end".
    onSigint: (handler) => {
      outliveTheTerminal();
      for (const signal of STOP_SIGNALS) process.on(signal, handler);
      return () => { for (const signal of STOP_SIGNALS) process.off(signal, handler); };
    },
    // Records until Ctrl-C. Two people judge the record, so the program itself measures nothing (D-450).
    measureStep: async (ctx) => {
      const { file, text } = await recordCall(ctx, defaultRecordDeps(defaults.recordDir));
      try {
        for (const line of showRecord(text)) ctx.say(line);
      } catch {
        ctx.say("The table could not be made from this record.");
      }
      ctx.say(`Give the orchestrator the file data/phone-runs/${file}`);
      return "not_measured";
    },
  };
}

export function parseCliArgs(argv: string[], defaultApkPath: string): PhoneCallTestOptions | { error: string } {
  const usage = "Usage: phone-call-test.ts --proof a|b [--apk <path>] | --stop | --show <record file>";
  if (argv.includes("--stop")) return argv.length === 1 ? { mode: "stop" } : { error: usage };
  if (argv[0] === "--show") return argv.length === 2 ? { mode: "show", file: argv[1]! } : { error: usage };
  let proof: "a" | "b" | undefined;
  let apkPath = defaultApkPath;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--proof") {
      const val = argv[++i];
      if (val !== "a" && val !== "b") return { error: "Use --proof a or --proof b." };
      proof = val;
    } else if (argv[i] === "--apk") {
      const val = argv[++i];
      if (!val) return { error: "Missing path after --apk." };
      apkPath = val;
    } else {
      return { error: usage };
    }
  }
  return proof ? { mode: "run", proof, apkPath } : { error: usage };
}
