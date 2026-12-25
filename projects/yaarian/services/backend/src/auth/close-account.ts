// T-052 E2: the one way to close an account. It runs in the caller's transaction and takes no advisory key: the caller
// holds what its row says before the call. Every caller holds the account key exclusive: it hands over the proof that
// lockAccountForStatus gave it in this transaction.
//
//   Caller                                              also holds (0, 0)   heldCall
//   Registration that replaces (auth/replace.ts)        yes                 "skip"
//   Recovery, for the account on this phone (later)     yes                 "skip"
//   Deletion by the person (later)                      no                  "wait"
//   Staff command (later)                               no                  "wait"
//   End of a suspension of a deleted person (later)     no                  "skip", onlyIf "suspension-over"
//
// The end of a suspension MUST roll back when nothing was closed: the sign-ins are deleted before the row is judged, and
// somebody whose suspension was just lifted or prolonged would be signed out everywhere (F-T-052-83).
//
// Lock order: (0, 0) if at all, account keys ascending by lock_seq, sign-ins, account rows, friend requests, talk
// requests, call. lock-sites.ts refuses (0, 0) in this file.
import type { PoolClient } from "pg";

import { endLiveCall } from "../calls/end.js";
import type { CallRow } from "../calls/routes.js";
import { hasLockBudget } from "../budget.js";
import { dbNow, keyHolds, one, type AccountKey } from "../db.js";
import type { Deliver } from "../delivery.js";
import { endRequestsOf } from "../friends.js";
import { HttpError } from "../http.js";
import type { Services } from "../services.js";
import { endTalkRequestsOf } from "../talk/end.js";

// The longest wait for a call row that another holds.
export const CALL_WAIT_MS = 5_000;
// Lock not available, query canceled: lock_timeout and statement_timeout.
const WAIT_OVER = new Set(["55P03", "57014"]);

export interface ClosingTransaction { db: PoolClient; deliver: Deliver; services: Services }

export interface Closing {
  // Which row is closed. The first: only an active one whose profile_set is still what the caller judged; a value that
  // is missing matches none. "suspension-over": only one still suspended whose end has passed, by the database's clock.
  onlyIf: { activeWithProfileSet: boolean } | "not-closed" | "suspension-over";
  // Runs after the row is closed, with its line, and before anything is ended. What it throws goes up unchanged.
  between: ((lineId: string) => Promise<void>) | "nothing";
  // A live call whose row another holds: left to the must-end loop and the ring sweep, or waited for. "wait" gives 503
  // after CALL_WAIT_MS. Under a lock budget it is refused on entry: budget.ts sets its own limits before every statement.
  heldCall: "skip" | "wait";
  // There is no table for marks and nothing erases contents yet: the slices that add them widen these two types.
  mark: "none";
  erase: "nothing";
}

/**
 * Closes the account, ends its sign-ins, open friend and talk requests and live call, and returns its line.
 *
 * `undefined`: no row matched `onlyIf`, so this call closed nothing and ended no request or call. The caller must decide
 * what that means (another closed it first, or it changed meanwhile). The sign-ins are deleted all the same: they go
 * before the account row in the lock order. A caller that must keep them rolls back.
 */
export async function closeAccount(tx: ClosingTransaction, key: AccountKey,
  { onlyIf, between, heldCall }: Closing): Promise<{ lineId: string } | undefined> {
  const { db, deliver, services: { delivery } } = tx;
  // What the compiler cannot say: a real key, this transaction's, and the transaction not yet ended.
  if (!keyHolds(key, db)) throw new Error("an account key closes only in the transaction that took it");
  const { accountId } = key;
  if (heldCall === "wait" && hasLockBudget(db)) throw new Error("a closing that waits for a call runs without a lock budget");
  await db.query("DELETE FROM sessions WHERE account_id = $1", [accountId]);
  // A closed account has a line and no detail of a suspension (029, 035). A first account has no line yet.
  const closed = await one<{ line_id: string }>(db, `
    UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(), install_hash = NULL,
      line_id = COALESCE(line_id, gen_random_uuid()), suspended_until = NULL, status_reason = NULL
    WHERE id = $1 AND CASE $2::text WHEN 'not-closed' THEN status <> 'closed'
      WHEN 'suspension-over' THEN status = 'suspended' AND suspended_until <= clock_timestamp()
      ELSE status = 'active' AND profile_set::text = $2 END RETURNING line_id
  `, [accountId, typeof onlyIf === "string" ? onlyIf : String(onlyIf.activeWithProfileSet)]);
  if (!closed) return undefined;
  if (between !== "nothing") await between(closed.line_id);
  await endRequestsOf(db, deliver, delivery, accountId);
  await endTalkRequestsOf(db, deliver, delivery, accountId);
  await endCallOf(tx, accountId, heldCall); // the last step that can wait (design of S6)
  return { lineId: closed.line_id };
}

// The closed account's one live call ends as by its own hang-up, cancel or decline (D-364 (a)). No pair key: its account
// key is held exclusive, and a pair's act on the call holds it shared. With "skip", a writer that holds the row without a
// key is not waited for: after a room repair the must-end loop ends the call, and the ring sweep ends it itself, as
// expired.
async function endCallOf({ db, deliver, services }: ClosingTransaction, accountId: string,
  heldCall: Closing["heldCall"]): Promise<void> {
  const select = `SELECT * FROM calls WHERE state IN ('ringing', 'accepted') AND (caller = $1 OR callee = $1) FOR UPDATE`;
  const call = heldCall === "skip" ? await one<CallRow>(db, `${select} SKIP LOCKED`, [accountId])
    : await withinCallWait(db, () => one<CallRow>(db, select, [accountId]));
  // The time after the row is locked: a ring that ran out meanwhile is `expired`, not cancelled or declined.
  if (call) await endLiveCall(db, deliver, services, call, await dbNow(db), { cause: "hangup", by: accountId, closeRoom: "later" });
}

// Both limits are lowered to CALL_WAIT_MS for `statement`, never raised, and put back after it. statement_timeout too:
// lock_timeout starts again for every holder that is waited for (F-T-030-1141). pg_settings gives milliseconds, 0 for none.
const limit = (name: "lock_timeout" | "statement_timeout") =>
  `set_config('${name}', LEAST(NULLIF((SELECT setting::int FROM pg_settings WHERE name = '${name}'), 0), $1::int)::text, true)`;

async function withinCallWait<T>(db: PoolClient, statement: () => Promise<T>): Promise<T> {
  const before = (await one<{ lock: string; statement: string }>(db,
    "SELECT current_setting('lock_timeout') AS lock, current_setting('statement_timeout') AS statement"))!;
  await db.query(`SELECT ${limit("lock_timeout")}, ${limit("statement_timeout")}`, [CALL_WAIT_MS]);
  let result: T;
  try {
    result = await statement();
  } catch (error) {
    if (WAIT_OVER.has(String((error as { code?: unknown } | null)?.code))) throw new HttpError(503, "internal");
    throw error;
  }
  await db.query("SELECT set_config('lock_timeout', $1, true), set_config('statement_timeout', $2, true)",
    [before.lock, before.statement]);
  return result;
}
