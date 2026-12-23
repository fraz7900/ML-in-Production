import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { Client } from "pg";

import type { AdminDbClient } from "./e2e-backend.js";
import {
  DB_NAME_RE,
  isSameProcess,
  readRunNote,
  sanitizeText,
  writeRunNote,
} from "./phone-test-cleanup.js";
import type { ExecResult } from "./phone-test-phones.js";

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
  execLiveKit: (cmd: "start" | "stop") => Promise<ExecResult>;
  readProcessStartTime: (pid: number) => string | null;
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

export async function execLiveKitScript(cmd: "start" | "stop"): Promise<ExecResult> {
  return new Promise<ExecResult>((resolve) => {
    execFile("/bin/bash", [livekitScript, cmd], { cwd: yaarianDir, timeout: 90_000 }, (error, stdout, stderr) => {
      resolve({
        ok: error === null,
        stdout: String(stdout ?? ""),
        stderr: String(stderr ?? ""),
        code: error ? (typeof error.code === "number" ? error.code : 1) : 0,
      });
    });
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

export async function dropIsolatedDatabase(
  database: string,
  createAdminClient: (connectionString: string) => AdminDbClient = (connectionString) =>
    new Client({ connectionString, connectionTimeoutMillis: 2_500 }),
): Promise<void> {
  if (!DB_NAME_RE.test(database)) {
    throw new Error("Refusing to drop database with unexpected name.");
  }
  const admin = createAdminClient(`postgresql://yaarian:yaarian_dev_only@${host}:5432/postgres`); // pragma: allowlist secret
  try {
    await admin.connect();
    await admin.query(`DROP DATABASE "${database}"`);
  } finally {
    await admin.end();
  }
}

export async function stopFromNote(deps: StopDeps): Promise<number> {
  const note = readRunNote(deps.notePath);
  if (note === null || note.stopped === true) {
    deps.print("No previous phone-test run to stop.");
    return 0;
  }

  const leftovers: string[] = [];
  let backendStillRunning = false;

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
