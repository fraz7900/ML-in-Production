/** What the recorder touches outside: a following adb command, the run's database, the record's folder. */
import { execFileSync, spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { Client } from "pg";

import { isolatedStorage } from "./e2e-backend.js";
import { writeRecord } from "./phone-record.js";
import type { RecordDeps, RunDatabase } from "./phone-recorder.js";

const yaarianDir = fileURLToPath(new URL("../", import.meta.url));
const MAX_PARTIAL = 100_000;

export const followAdb: RecordDeps["follow"] = (adb, args, onLine) => {
  // Its own process group: the Ctrl-C of the terminal does not reach it, the recorder ends it.
  const child = spawn(adb, args, { detached: true, stdio: ["ignore", "pipe", "ignore"] });
  let partial = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    const lines = (partial + chunk).split("\n");
    partial = lines.pop()!.slice(-MAX_PARTIAL);
    for (const line of lines) onLine(line.replace(/\r$/, ""));
  });
  const kill = (signal: NodeJS.Signals) => {
    try { if (child.pid !== undefined) process.kill(-child.pid, signal); } catch { /* already gone */ }
  };
  let last: NodeJS.Timeout | undefined;
  const done = new Promise<void>((resolve) => {
    const gone = () => { clearTimeout(last); resolve(); };
    child.once("error", gone);
    child.once("close", gone);
  });
  return {
    done,
    stop: () => {
      kill("SIGTERM");
      last = setTimeout(() => kill("SIGKILL"), 2_000);
    },
  };
};

/** The run's own database, read only, with the connection data of its backend. */
export const runDatabaseConfig = (database: string) => ({
  connectionString: isolatedStorage(database).DATABASE_URL,
  connectionTimeoutMillis: 2_500,
  query_timeout: 2_500,
  options: "-c default_transaction_read_only=on",
});

export async function openRunDatabase(database: string): Promise<RunDatabase> {
  const client = new Client(runDatabaseConfig(database));
  client.on("error", () => {});
  await client.connect();
  return {
    query: async (sql) => (await client.query(sql)).rows,
    // A server that has stopped answering never says goodbye: the connection is then cut.
    end: async () => {
      const cut = setTimeout(() => (client as unknown as { connection: { stream: { destroy: () => void } } }).connection.stream.destroy(), 1_500);
      try {
        await client.end();
      } finally {
        clearTimeout(cut);
      }
    },
  };
}

/** Metro serves the app from the working files, so a record says when they differ from the commit. */
export function commitOf(dir: string): string {
  const git = (...args: string[]) => execFileSync("git", ["--no-optional-locks", ...args], { cwd: dir, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  try {
    return `${git("rev-parse", "--short", "HEAD")}${git("status", "--porcelain", "--", ".") ? " with local changes" : ""}`;
  } catch {
    return "unknown";
  }
}

export function defaultRecordDeps(dir = `${yaarianDir}data/phone-runs`): RecordDeps {
  return {
    now: () => performance.now(),
    wallMs: () => Date.now(),
    sleep: (ms, signal) => delay(ms, undefined, { signal }).catch(() => {}),
    follow: followAdb,
    openDatabase: openRunDatabase,
    write: writeRecord,
    dir,
    commit: () => commitOf(yaarianDir),
  };
}
