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
export async function lockWait(connection: PoolClient, going: () => boolean): Promise<number | undefined> {
  while (going()) {
    const { rows } = await connection.query<{ ms: number }>(`SELECT
      COALESCE(EXTRACT(EPOCH FROM clock_timestamp() - waitstart) * 1000, 0)::float8 AS ms
      FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`);
    if (rows[0]) return rows[0].ms;
    await delay(40);
  }
  return undefined;
}

export interface Hold {
  seen: boolean;
  /** The earliest the wait can have begun: when the look that found it was asked, less the age that look gave. */
  began: number;
  letGo: number;
  /** Just before COMMIT was sent: nothing that waited for the lock went on before this, however late the reply. */
  commitAsked: number;
  /** The longest time between two looks: a wait shorter than this can have been missed. */
  gapMs: number;
}

/** Looks for the wait, holds it until it is at least `holdMs` old, however late it is seen, and commits. */
export async function holdWait(connection: PoolClient, holdMs: number, going: () => boolean, since = Date.now()): Promise<Hold> {
  let asked = since;
  let gapMs = 0;
  const waited = await lockWait(connection, () => {
    const now = Date.now();
    gapMs = Math.max(gapMs, now - asked);
    asked = now;
    return going();
  });
  const R = (globalThis as any).review ?? {};
  if (R.lookLate) await delay(R.lookLate);
  if (waited !== undefined) await delay(Math.max(0, holdMs - waited));
  const commitAsked = Date.now() - (R.back ?? 0);
  await connection.query("COMMIT");
  return { seen: waited !== undefined, began: asked - (waited ?? 0), commitAsked, letGo: Date.now(), gapMs };
}

// A child's barrier has 5 s for all its waits. A look gap of 5 - 1 = 4 s can have skipped the first wait.
const FIRST_GAP_MS = 4_000;
// The second wait is what is left of the 5 s once the first is let go: 5 - 1.5 = 3.5 s at the latest, so that 1.5 s
// are left to see it, with looks at most 1.5 s apart.
const FIRST_LET_GO_MS = 3_500;
const SECOND_GAP_MS = 1_500;

/**
 * Holds the first two waits of a child's barrier, 2.6 and 3.5 s from their starts: the first leaves 2.4 s of the 5 s
 * budget to see the second, and the two plus a third budget would pass Fastify's 10 s. `late` says why a wait that was
 * not seen may have been missed for lateness alone.
 */
export async function holdTwoWaits(first: PoolClient, second: PoolClient, going: () => boolean) {
  const one = await holdWait(first, 2_600, going);
  const two = await holdWait(second, 3_500, going, one.letGo);
  const firstHeldMs = Math.round(one.letGo - one.began);
  const late = !one.seen
    ? (one.gapMs > FIRST_GAP_MS ? `${one.gapMs} ms without a look for the first wait` : undefined)
    : two.seen ? undefined
    : firstHeldMs > FIRST_LET_GO_MS ? `the first lock was let go ${firstHeldMs} ms after the wait began`
    : two.gapMs > SECOND_GAP_MS ? `${two.gapMs} ms without a look for the second wait` : undefined;
  return { seen: [one.seen, two.seen], began: one.began, late };
}
