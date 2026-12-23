import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import {
  DB_NAME_RE,
  dropIsolatedDatabase,
  isSameProcess,
  readRunNote,
  sanitizeText,
  writeRunNote,
} from "./phone-test-cleanup.js";
import type { ExecResult } from "./phone-test-phones.js";

export { dropIsolatedDatabase };

const yaarianDir = fileURLToPath(new URL("../", import.meta.url));
const livekitScript = fileURLToPath(new URL("./phone-test-livekit.sh", import.meta.url));
const host = "127.0.0.1";

export interface MetroHandle {
  pid: number;
  port: number;
  stop: () => Promise<void>;
}

export interface StopDeps {
  notePath: string;
  print: (line: string) => void;
  execLiveKit: (cmd: "start" | "stop", signal?: AbortSignal) => Promise<ExecResult>;
  readProcessStartTime: (pid: number) => string | null;
  processExists: (pid: number) => boolean;
  killProcess: (pid: number) => boolean;
  dropDatabase: (dbName: string) => Promise<void>;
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

export async function execLiveKitScript(cmd: "start" | "stop", signal?: AbortSignal): Promise<ExecResult> {
  return new Promise<ExecResult>((resolve) => {
    const child = spawn("/bin/bash", [livekitScript, cmd], {
      cwd: yaarianDir,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (chunk: Buffer) => { stdout += chunk.toString("utf8"); });
    child.stderr?.on("data", (chunk: Buffer) => { stderr += chunk.toString("utf8"); });

    const onAbort = () => {
      if (child.pid !== undefined) {
        try { process.kill(-child.pid, "SIGINT"); } catch { /* already exited */ }
      }
    };
    if (signal?.aborted) onAbort();
    signal?.addEventListener("abort", onAbort, { once: true });

    const timer = setTimeout(() => {
      if (child.pid !== undefined) {
        try { process.kill(-child.pid, "SIGTERM"); } catch { /* already exited */ }
      }
    }, 90_000);
    timer.unref();

    const finish = (code: number | null) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve({ ok: code === 0, stdout, stderr, code });
    };
    child.once("error", () => finish(1));
    child.once("close", (code) => finish(code));
  });
}

export async function startMetroProcess(port = 8081): Promise<MetroHandle> {
  const expoBin = fileURLToPath(new URL("../node_modules/.bin/expo", import.meta.url));
  const child = spawn(expoBin, ["start", "--dev-client", "--localhost", "--clear", "--port", String(port)], {
    cwd: fileURLToPath(new URL("../apps/mobile", import.meta.url)),
    env: {
      ...process.env,
      EXPO_PUBLIC_CALL_HARNESS: "1",
    },
    stdio: "ignore",
  });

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

  const deadline = performance.now() + 30_000;
  while (performance.now() < deadline) {
    if (exitedEarly) {
      throw new Error("Metro exited before listening on 127.0.0.1:8081.");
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
  await stop();
  throw new Error("Metro did not become ready on 127.0.0.1:8081.");
}

export async function stopFromNote(deps: StopDeps): Promise<number> {
  const result = readRunNote(deps.notePath);
  if (result.status === "missing") {
    deps.print("No previous phone-test run to stop.");
    return 0;
  }
  if (result.status === "unreadable") {
    deps.print("Cannot read the phone-test run note. Check or remove data/phone-call-test.json manually after confirming no test process, database, or LiveKit container is still running.");
    return 1;
  }
  const note = result.note;
  if (note.stopped === true) {
    deps.print("No previous phone-test run to stop.");
    return 0;
  }

  const leftovers: string[] = [];
  let backendStillRunning = false;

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

  if (note.metro) {
    if (isSameProcess(note.metro, deps.readProcessStartTime)) {
      const killed = deps.killProcess(note.metro.pid);
      if (!killed) {
        leftovers.push(`Metro (pid ${note.metro.pid}): stop it manually.`);
      } else {
        deps.print("Stop Metro ... done");
      }
    } else {
      deps.print("Stop Metro ... skipped (process already gone or id reused)");
    }
  }

  if (note.backend) {
    if (isSameProcess(note.backend, deps.readProcessStartTime)) {
      const killed = deps.killProcess(note.backend.pid);
      if (!killed) {
        backendStillRunning = true;
        leftovers.push(`Backend (pid ${note.backend.pid}): stop it manually before dropping the database.`);
      } else {
        deps.print("Stop backend ... done");
      }
    } else {
      deps.print("Stop backend ... skipped (process already gone or id reused)");
    }
  }

  if (note.database) {
    if (!DB_NAME_RE.test(note.database)) {
      deps.print("Drop database ... failed: recorded name does not match a phone-test database.");
      leftovers.push("Database: refused to drop unexpected name.");
    } else if (backendStillRunning) {
      deps.print("Drop database ... skipped: backend process is still running.");
      leftovers.push(`Database ${note.database}: drop only after stopping the backend.`);
    } else {
      try {
        await deps.dropDatabase(note.database);
        deps.print("Drop database ... done");
      } catch {
        leftovers.push(`Database ${note.database}: drop failed; drop it manually.`);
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
      leftovers.push("LiveKit: run bash scripts/phone-test-livekit.sh stop");
    }
  }

  if (note.reversePorts && note.reversePorts.length > 0) {
    deps.print(`Note: phone reverse ports recorded (${note.reversePorts.join(", ")}). Remove manually if still mapped.`);
  }

  if (leftovers.length === 0) {
    writeRunNote(deps.notePath, { version: 1, startedAt: note.startedAt, stopped: true });
    return 0;
  }
  for (const item of leftovers) {
    deps.print(`Leftover: ${sanitizeText(item)}`);
  }
  return 1;
}
