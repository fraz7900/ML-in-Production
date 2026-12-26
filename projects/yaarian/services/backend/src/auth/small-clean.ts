// T-052 F4: periodic small cleaning of expired account_erasures sign-in hashes (after 24 h)
// and expired invitations (1 day after expires_at, including linked codes). Independent of ERASING.
import type { Pool } from "pg";

import { transact } from "../db.js";
import type { NoticeCode } from "../logging.js";
import { deleteExpiredInvitations } from "./invitations.js";

export const SMALL_CLEAN_INTERVAL_MS = 5 * 60_000;
export const SMALL_CLEAN_FIRST_DELAY_MS = 60_000;
export const SMALL_CLEAN_BATCH_SIZE = 500;
export const SMALL_CLEAN_BUDGET_MS = 1_000;
export const SMALL_CLEAN_LOCK_TIMEOUT_MS = 250;

/**
 * Empties `sign_in_hash` and `sign_in_kept_until` on up to `limit` rows whose 24 h window has ended
 * by the database clock. The row and all other columns stay intact.
 */
export async function cleanExpiredErasureHashes(
  pool: Pool,
  limit = SMALL_CLEAN_BATCH_SIZE,
  lockTimeoutMs = SMALL_CLEAN_LOCK_TIMEOUT_MS,
  budgetMs = SMALL_CLEAN_BUDGET_MS,
): Promise<number> {
  return transact(pool, async (db) => {
    await db.query(`SET LOCAL lock_timeout = ${lockTimeoutMs}`);
    const updated = await db.query(
      `WITH victim AS (
         SELECT account_id
         FROM account_erasures
         WHERE sign_in_kept_until IS NOT NULL
           AND sign_in_kept_until <= clock_timestamp()
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE account_erasures e
       SET sign_in_hash = NULL, sign_in_kept_until = NULL
       FROM victim
       WHERE e.account_id = victim.account_id`,
      [limit],
    );
    return updated.rowCount ?? 0;
  }, { statementTimeoutMs: budgetMs });
}

/** Runs both steps independently: a failure to get a connection stops the pass (F-T-052-622); any other failure logs and continues. */
export async function runSmallCleanOnce(pool: Pool, warn: (code: NoticeCode) => void): Promise<void> {
  let connectFailed = false;
  const checked = {
    connect: async () => {
      try {
        return await pool.connect();
      } catch (error) {
        connectFailed = true;
        throw error;
      }
    },
  } as Pool;
  try {
    await cleanExpiredErasureHashes(checked);
  } catch {
    warn("small_clean_failed");
  }
  if (connectFailed) return;
  try {
    await deleteExpiredInvitations(pool, SMALL_CLEAN_BATCH_SIZE, SMALL_CLEAN_LOCK_TIMEOUT_MS, SMALL_CLEAN_BUDGET_MS);
  } catch {
    warn("small_clean_failed");
  }
}

/** Starts the periodic timer with an initial delay so it never runs in the same second as server start. */
export function startSmallClean(pool: Pool, warn: (code: NoticeCode) => void) {
  let stopped = false;
  let inFlight: Promise<void> | undefined;
  let interval: NodeJS.Timeout | undefined;

  const trigger = () => {
    if (stopped || inFlight) return;
    inFlight = runSmallCleanOnce(pool, warn).finally(() => { inFlight = undefined; });
  };

  const first = setTimeout(() => {
    if (stopped) return;
    trigger();
    interval = setInterval(trigger, SMALL_CLEAN_INTERVAL_MS);
    interval.unref();
  }, SMALL_CLEAN_FIRST_DELAY_MS);
  first.unref();

  return {
    async close() {
      stopped = true;
      clearTimeout(first);
      clearInterval(interval);
      interval = undefined;
      await inFlight;
    },
  };
}
