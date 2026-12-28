import type { ChildProcess } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

import type { PoolClient } from "pg";

// Below the 30 s idle-in-transaction limit of the pool, so the holders are still usable when a hung child is ended.
export const CHILD_TIMEOUT_MS = 25_000;

export const running = (child: ChildProcess) => child.exitCode === null && child.signalCode === null;

/**
 * Looks until a backend waits for a lock of `connection`, and returns how long it has waited by then. Undefined when the
 * child has ended first (CHILD_TIMEOUT_MS ends a hang).
 */
export async function lockWait(connection: PoolClient, child: ChildProcess): Promise<number | undefined> {
  while (running(child)) {
    const { rows } = await connection.query<{ ms: number }>(`SELECT
      COALESCE(EXTRACT(EPOCH FROM clock_timestamp() - waitstart) * 1000, 0)::float8 AS ms
      FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`);
    if (rows[0]) return rows[0].ms;
    await delay(40);
  }
  return undefined;
}
