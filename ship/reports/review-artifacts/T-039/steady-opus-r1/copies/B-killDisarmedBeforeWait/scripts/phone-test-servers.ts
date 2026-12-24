import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { dropIsolatedDatabase, sanitizeText } from "./phone-test-cleanup.js";
import type { ExecResult } from "./phone-test-phones.js";
import { stopFromNote, type StopDeps } from "./phone-test-stop.js";

export { dropIsolatedDatabase, stopFromNote, type StopDeps };

const yaarianDir = fileURLToPath(new URL("../", import.meta.url));
const livekitScript = fileURLToPath(new URL("./phone-test-livekit.sh", import.meta.url));
const host = "127.0.0.1";
export const METRO_LOG_PATH = join(yaarianDir, "data", "phone-test-metro.log");
export const METRO_LOG_MAX_LINES = 200;

export interface MetroHandle {
  pid: number;
  port: number;
  stop: () => Promise<void>;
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
  const filtered = lines.map((line) => sanitizeText(line, secrets)).join("\n");
  mkdirSync(dirname(logPath), { recursive: true });
  writeFileSync(logPath, `${filtered}\n`, { encoding: "utf8", mode: 0o600, flag: "w" });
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

/** How long a signalled group is watched until it has no member left; SIGKILL falls within it. */
const GROUP_GONE_LIMIT_MS = 10_000;

/** A member that has ended counts until it is collected. */
function groupExists(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitForGroupGone(pid: number): Promise<boolean> {
  const deadline = performance.now() + GROUP_GONE_LIMIT_MS;
  while (groupExists(pid)) {
    if (performance.now() >= deadline) return false;
    await delay(20);
  }
  return true;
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
    child.stdout?.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr?.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      stderr += text;
      const waiting = /^LiveKit is still starting.*$/m.exec(text);
      if (waiting) onNotice?.(waiting[0]);
    });

    let killTimer: NodeJS.Timeout | undefined;
    const stopGroup = (sig: NodeJS.Signals) => {
      killGroup(child.pid, sig);
      if (killTimer === undefined && child.pid !== undefined) {
        killTimer = setTimeout(() => killGroup(child.pid, "SIGKILL"), 2_000);
        killTimer.unref();
      }
    };

    const onAbort = () => stopGroup("SIGINT");
    if (signal?.aborted) onAbort();
    signal?.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => stopGroup("SIGTERM"), limitMs);
    timer.unref();

    const finish = async (code: number | null) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      let gone = true;
      // After a signal the whole group must be gone, not only the pipes closed: a member may hold no pipe.
      if (killTimer !== undefined) {
        clearTimeout(killTimer); gone = await waitForGroupGone(child.pid!);
        clearTimeout(killTimer);
      }
      if (!gone) stderr += "ERROR: processes of the script are still there.\n";
      resolve({ ok: gone && code === 0, stdout, stderr, code });
    };
    child.once("error", () => void finish(1));
    child.once("close", (code) => void finish(code));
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

  const flushLog = () => {
    try {
      writeFilteredMetroLog(outputTail, secrets, logPath);
    } catch {
      // Best-effort log write on failure.
    }
  };

  const stop = async (): Promise<void> => {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, "exit");
    child.kill("SIGTERM");
    const timeout = Symbol("timeout");
    if (await Promise.race([exited, delay(2_000, timeout, { ref: false })]) === timeout) {
      child.kill("SIGKILL");
      await exited;
    }
  };

  let exitedEarly = false;
  child.once("exit", () => { exitedEarly = true; });
  child.once("error", () => { exitedEarly = true; });

  const deadline = performance.now() + (options.readyTimeoutMs ?? 30_000);
  while (performance.now() < deadline) {
    if (exitedEarly) {
      flushLog();
      throw new Error("Metro exited before listening on 127.0.0.1:8081.");
    }
    if (await isPortInUse(port)) {
      if (child.pid === undefined) {
        flushLog();
        await stop();
        throw new Error("Metro started without a process id.");
      }
      return { pid: child.pid, port, stop };
    }
    await delay(150);
  }
  flushLog();
  await stop();
  throw new Error("Metro did not become ready on 127.0.0.1:8081.");
}
