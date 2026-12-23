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
export async function openRunDatabase(database: string): Promise<RunDatabase> {
  const client = new Client({
    connectionString: isolatedStorage(database).DATABASE_URL,
    connectionTimeoutMillis: 2_500,
    query_timeout: 2_500,
    options: "-c default_transaction_read_only=on",
  });
  client.on("error", () => {});
  await client.connect();
  return {
    query: async (sql) => (await client.query(sql)).rows,
    end: () => client.end(),
  };
}

function commit(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: yaarianDir, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "unknown";
  }
}

export function defaultRecordDeps(): RecordDeps {
  return {
    now: () => performance.now(),
    wallMs: () => Date.now(),
    sleep: (ms, signal) => delay(ms, undefined, { signal }).catch(() => {}),
    follow: followAdb,
    openDatabase: openRunDatabase,
    write: writeRecord,
    dir: `${yaarianDir}data/phone-runs`,
    commit,
  };
}
