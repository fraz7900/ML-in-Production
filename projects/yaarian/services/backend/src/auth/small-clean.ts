// T-052 F4: periodic small cleaning of expired account_erasures sign-in hashes (after 24 h)
// and expired invitations (1 day after expires_at, including linked codes). Independent of ERASING.
// T-056 A4: then the stored files that are due, and old day counters.
import type { Pool, PoolClient } from "pg";

import { transact } from "../db.js";
import type { NoticeCode } from "../logging.js";
import { eraseLineSql } from "../safety/erase/ended.js";
import { deleteExpiredInvitations } from "./invitations.js";

export const SMALL_CLEAN_INTERVAL_MS = 5 * 60_000;
export const SMALL_CLEAN_FIRST_DELAY_MS = 60_000;
export const SMALL_CLEAN_BATCH_SIZE = 500;
export const SMALL_CLEAN_FILE_BATCH_SIZE = 50;
export const SMALL_CLEAN_FILE_RETRY_SIZE = 5;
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

/**
 * True for a row of `files`, named `file`, whose time is over: its mark lies before the erase line (less 24 h for a
 * takedown) and is old enough by the database clock. Each mark stands alone, so that its partial index serves, and one
 * is enough. Without a mark or without a line nothing is true. `lateBy` moves only the clock.
 */
export const fileDueSql = (file: string, lateBy = "0 hours"): string => {
  const due = (mark: string, hours: number, behind = 0) =>
    `(${file}.${mark} < ${eraseLineSql} - interval '${behind} hours'
      AND ${file}.${mark} <= statement_timestamp() - interval '${hours} hours' - interval '${lateBy}')`;
  return `(${due("removed_at", 48)} OR ${due("replaced_at", 48)} OR ${due("taken_down_at", 72, 24)})`;
};

/** One transaction with the lock limit and the time budget of the other steps. */
const inShortTransaction = <T>(pool: Pool, operation: (db: PoolClient) => Promise<T>): Promise<T> =>
  transact(pool, async (db) => {
    await db.query(`SET LOCAL lock_timeout = ${SMALL_CLEAN_LOCK_TIMEOUT_MS}`);
    return operation(db);
  }, { statementTimeoutMs: SMALL_CLEAN_BUDGET_MS });

/** Deletes up to `limit` files that are due, those due longest first. Their bytes go by the foreign key. */
const deleteDueFiles = (pool: Pool, limit: number, answered = () => {}) => inShortTransaction(pool, (db) => db.query(
  `WITH due AS MATERIALIZED (
     SELECT f.id FROM files f
     WHERE ${fileDueSql("f")}
     ORDER BY LEAST(f.removed_at + interval '48 hours', f.replaced_at + interval '48 hours',
       f.taken_down_at + interval '72 hours')
     LIMIT $1
     FOR UPDATE SKIP LOCKED
   )
   DELETE FROM files f USING due WHERE f.id = due.id`,
  [limit],
).then(answered));

/** Says when a file has been due for more than a day, then deletes day counters older than yesterday (UTC). */
const sayLateAndDeleteCounters = (pool: Pool, warn: (code: NoticeCode) => void) => inShortTransaction(pool, async (db) => {
  const late = await db.query(`SELECT 1 FROM files f WHERE ${fileDueSql("f", "24 hours")} LIMIT 1`);
  // Said at once, so that trouble with a counter cannot take the word away.
  if (late.rowCount) warn("files_clean_late");
  await db.query(
    `WITH old AS MATERIALIZED (
       SELECT owner_id, kind, day FROM file_days
       WHERE day < (statement_timestamp() AT TIME ZONE 'UTC')::date - 1
       LIMIT $1
       FOR UPDATE SKIP LOCKED
     )
     DELETE FROM file_days d USING old
     WHERE d.owner_id = old.owner_id AND d.kind = old.kind AND d.day = old.day`,
    [SMALL_CLEAN_BATCH_SIZE],
  );
});

/**
 * Runs the steps independently: a failure to get a connection stops the pass (F-T-052-622); any other failure logs and
 * continues. The file step says `file_clean_failed` at most once a pass. A batch of files that fails is followed by one
 * small try (F-T-056-200), so that slow files do not keep the whole batch; it still stands when the five due longest
 * need more than the time limit, or one of them can never be deleted. No small try once the DELETE has answered: a
 * COMMIT that failed may have gone through, and 5 more would pass the batch size (F-T-056-350). So a COMMIT that the
 * server itself refuses each time (a later table that refers to files with a deferred check) stops the files until that
 * is repaired; `file_clean_failed` says so in each pass.
 */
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
    await deleteExpiredInvitations(checked, SMALL_CLEAN_BATCH_SIZE, SMALL_CLEAN_LOCK_TIMEOUT_MS, SMALL_CLEAN_BUDGET_MS);
  } catch {
    warn("small_clean_failed");
  }
  if (connectFailed) return;
  let filesFailed = false;
  let batchAnswered = false;
  try {
    await deleteDueFiles(checked, SMALL_CLEAN_FILE_BATCH_SIZE, () => { batchAnswered = true; });
  } catch {
    filesFailed = true;
    warn("file_clean_failed");
    // The word is said, also when the small try succeeds; its own failure adds nothing to it.
    if (!connectFailed && !batchAnswered) await deleteDueFiles(checked, SMALL_CLEAN_FILE_RETRY_SIZE).catch(() => {});
  }
  if (connectFailed) return;
  try {
    await sayLateAndDeleteCounters(checked, warn);
  } catch {
    if (!filesFailed) warn("file_clean_failed");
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
