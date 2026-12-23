import type { ChildProcess } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

import type { PoolClient } from "pg";

// Below the 30 s idle-in-transaction limit of the pool, so the holders are still usable when a hung child is ended.
export const CHILD_TIMEOUT_MS = 25_000;

export const running = (child: ChildProcess) => child.exitCode === null && child.signalCode === null;

/**
 * Looks until a backend waits for a lock of `connection`, and returns how long it has waited by then. Undefined when
 * `going` turns false first: the child has ended (CHILD_TIMEOUT_MS ends a hang), or the call has settled.
 */
const late = (name: string) => (process.env[name] ?? "").split(",").map(Number);
const lateLook = late("LATE_LOOK");
const lateReply = late("LATE_REPLY");
export async function lockWait(connection: PoolClient, going: () => boolean): Promise<number | undefined> {
  let look = lateLook.shift() || 0;
  const reply = lateReply.shift() || 0;
  while (going()) {
    const asked = Date.now();
    const { rows } = await connection.query<{ ms: number }>(`SELECT
      COALESCE(EXTRACT(EPOCH FROM clock_timestamp() - waitstart) * 1000, 0)::float8 AS ms
      FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`);
    if (rows[0] && look) { await delay(look); look = 0; continue; }
    if (rows[0]) { await delay(reply); console.log(`WAITED ${Math.round(rows[0].ms)} reply +${reply}`); return rows[0].ms + (Date.now() - asked); }
    await delay(40);
  }
  return undefined;
}
