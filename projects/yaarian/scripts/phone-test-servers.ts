import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { dropIsolatedDatabase } from "./phone-test-cleanup.js";
import { filterLogLine } from "./phone-test-filter.js";
import type { ExecResult } from "./phone-test-phones.js";
import { stopFromNote, type StopDeps } from "./phone-test-stop.js";

export { dropIsolatedDatabase, stopFromNote, type StopDeps };

const yaarianDir = fileURLToPath(new URL("../", import.meta.url));
const livekitScript = fileURLToPath(new URL("./phone-test-livekit.sh", import.meta.url));
const host = "127.0.0.1";
export const METRO_LOG_PATH = join(yaarianDir, "data", "phone-test-metro.log");
export const METRO_LOG_MAX_LINES = 200;
export const METRO_LOG_HEADER = "Made for the person who runs the test. Do not pass it on without looking through it.";

export interface MetroHandle {
  pid: number;
  port: number;
  /** False: its last lines could not be written to the log file. */
  stop: () => Promise<boolean | void>;
}

export interface StartMetroOptions {
  onProcessStarted?: (pid: number) => void;
  secrets?: readonly string[];
  metroBin?: string;
  logPath?: string;
  readyTimeoutMs?: number;
}

export function writeFilteredMetroLog(
  rawText: string,
  secrets: readonly string[] = [],
  logPath: string = METRO_LOG_PATH,
): void {
  const lines = rawText.split(/\r?\n/).slice(-METRO_LOG_MAX_LINES);
  const kept = lines.map((line) => filterLogLine(line, secrets)).filter((line) => line !== null);
  const dropped = lines.length - kept.length;
  const filtered = [...kept, ...(dropped ? [`${dropped} line(s) left out`] : [])].join("\n");
  mkdirSync(dirname(logPath), { recursive: true });
  writeFileSync(logPath, `${METRO_LOG_HEADER}\n${filtered}\n`, { encoding: "utf8", mode: 0o600, flag: "w" });
  chmodSync(logPath, 0o600);
}

export async function isPortInUse(port: number): Promise<boolean> {
  const server = createServer();
  return new Promise<boolean>((resolve) => {
    server.once("error", (err: NodeJS.ErrnoException) => {
      resolve(err.code === "EADDRINUSE");
    });
    server.once("listening", () => {
      server.close(() => resolve(false));
    });
    server.listen(port, host);
  });
}

function killGroup(pid: number | undefined, signal: NodeJS.Signals): void {
  if (pid === undefined) return;
  try {
    process.kill(-pid, signal);
  } catch {
    // Group already exited.
  }
}

export async function execLiveKitScript(
  cmd: "start" | "stop",
  signal?: AbortSignal,
  scriptPath: string = livekitScript,
  timeoutMs?: number,
  owner?: string,
  onNotice?: (line: string) => void,
): Promise<ExecResult> {
  // A stop with an owner may first wait for a running start.
  const limitMs = timeoutMs ?? (cmd === "stop" && owner ? 180_000 : 90_000);
  return new Promise<ExecResult>((resolve) => {
    const child = spawn("/bin/bash", [scriptPath, cmd, ...(owner ? [owner] : [])], {
      cwd: yaarianDir,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let waiting = false;
    let interrupted = false;
    child.stdout?.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr?.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      stderr += text;
      const sentence = "LiveKit is still starting; waiting for it to finish ...";
      if (text.includes(sentence)) {
        waiting = true;
        onNotice?.(sentence);
        // A press before the wait began counts now.
        if (signal?.aborted) stopGroup("SIGINT");
      }
      if (text.includes("LiveKit start has finished.")) waiting = false;
    });

    let killTimer: NodeJS.Timeout | undefined;
    const stopGroup = (sig: NodeJS.Signals) => {
      if (sig === "SIGINT") interrupted = true;
      killGroup(child.pid, sig);
      if (killTimer === undefined && child.pid !== undefined) {
        killTimer = setTimeout(() => killGroup(child.pid, "SIGKILL"), 2_000);
        killTimer.unref();
      }
    };

    // A stop that has begun finishes; Ctrl-C ends it only while it waits for a running start.
    const onAbort = () => {
      if (cmd === "start" || waiting) stopGroup("SIGINT");
    };
    if (signal?.aborted) onAbort();
    signal?.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => stopGroup("SIGTERM"), limitMs);
    timer.unref();

    const finish = (code: number | null) => {
      clearTimeout(timer);
      if (killTimer !== undefined) clearTimeout(killTimer);
      signal?.removeEventListener("abort", onAbort);
      resolve({ ok: code === 0, stdout, stderr, code, ...(interrupted && code !== 0 ? { interrupted } : {}) });
    };
    child.once("error", () => finish(1));
    child.once("close", (code) => finish(code));
  });
}

export async function startMetroProcess(
  port = 8081,
  options: StartMetroOptions = {},
): Promise<MetroHandle> {
  const expoBin = options.metroBin ?? fileURLToPath(new URL("../node_modules/.bin/expo", import.meta.url));
  const logPath = options.logPath ?? METRO_LOG_PATH;
  const secrets = options.secrets ?? [];
  const child = spawn(expoBin, ["start", "--dev-client", "--localhost", "--clear", "--port", String(port)], {
    cwd: fileURLToPath(new URL("../apps/mobile", import.meta.url)),
    env: {
      ...process.env,
      EXPO_PUBLIC_CALL_HARNESS: "1",
      // Else Expo announces the app's name and the signed-in account by mDNS on every network.
      EXPO_UNSTABLE_BONJOUR: "0",
      // The app's Android microphone and audio bridges stay off unless the build names its environment.
      EXPO_PUBLIC_APP_ENV: "development",
      // F-T-039-1081: the harness talks to this run's backend (port 3000 on the phone), not to one from the shell.
      EXPO_PUBLIC_API_URL: "http://127.0.0.1:3000",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  if (child.pid !== undefined) {
    options.onProcessStarted?.(child.pid);
  }

  let outputTail = "";
  const appendOutput = (chunk: Buffer) => {
    outputTail += chunk.toString("utf8");
    const lines = outputTail.split(/\r?\n/);
    if (lines.length > METRO_LOG_MAX_LINES) {
      outputTail = lines.slice(-METRO_LOG_MAX_LINES).join("\n");
    }
  };
  child.stdout?.on("data", appendOutput);
  child.stderr?.on("data", appendOutput);

  const flushLog = (): boolean => {
    try {
      writeFilteredMetroLog(outputTail, secrets, logPath);
      return true;
    } catch {
      // The caller says that there is no file of this run.
      return false;
    }
  };
  const notWritten = (written: boolean) => (written ? "" : " (no log written)");

  const stop = async (): Promise<boolean> => {
    // Kept at every end, also a good one: an app that fails while running leaves its reason only here.
    const written = flushLog();
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return written;
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    const timeout = Symbol("timeout");
    if (await Promise.race([exited, delay(2_000, timeout, { ref: false })]) === timeout) {
      child.kill("SIGKILL");
      await exited;
    }
    return written;
  };

  let exitedEarly = false;
  child.once("exit", () => { exitedEarly = true; });
  child.once("error", () => { exitedEarly = true; });

  const deadline = performance.now() + (options.readyTimeoutMs ?? 30_000);
  while (performance.now() < deadline) {
    if (exitedEarly) {
      throw new Error(`Metro exited before listening on 127.0.0.1:8081.${notWritten(flushLog())}`);
    }
    if (await isPortInUse(port)) {
      if (child.pid === undefined) {
        await stop();
        throw new Error("Metro started without a process id.");
      }
      return { pid: child.pid, port, stop };
    }
    await delay(150);
  }
  throw new Error(`Metro did not become ready on 127.0.0.1:8081.${notWritten(await stop())}`);
}
