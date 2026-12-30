// T-052 S6a1: the bare row of a friendship, the last thing of a pair. No caller in src/ yet: S6b wires it, and ERASING=all
// stays refused until then. Nothing can be undone after it, so each condition stands in the statement that deletes.
import type { Pool } from "pg";

import { lockPairKeys, one, transact } from "../../db.js";
import { callEraseWorkSql } from "./call-step.js";
import { CHAT_ERASE_BUDGET_MS, CHAT_ERASE_LOCK_TIMEOUT_MS } from "./chat-step.js";
import { consentEraseWorkSql } from "./consent-step.js";

const LIMITS = { statementTimeoutMs: CHAT_ERASE_BUDGET_MS, transactionTimeoutMs: CHAT_ERASE_BUDGET_MS };
const SET_LOCK_TIMEOUT = `SET LOCAL lock_timeout = ${CHAT_ERASE_LOCK_TIMEOUT_MS}`;

/** This friendship has work for the bare step, now or once the earlier steps are done. */
export const bareEraseWorkSql = (friendship: string): string => `EXISTS (SELECT 1 FROM accounts a
  WHERE a.id IN (${friendship}.account_a, ${friendship}.account_b) AND a.profile_erased_at IS NOT NULL)`;

export type BarePairResult = "deleted" | "nothing_left" | "waits";

/** Deletes the bare row of one friendship when the profile of one of the two is erased and nothing hangs on the row. */
export async function eraseBarePairStep(pool: Pool, friendshipId: string): Promise<BarePairResult> {
  return transact(pool, async (db) => {
    await db.query(SET_LOCK_TIMEOUT);
    const pair = await one<{ account_a: string; account_b: string }>(db,
      "SELECT account_a, account_b FROM friendships WHERE id = $1", [friendshipId]);
    if (!pair) return "nothing_left";
    // No consent era lock: this writes no consent state, and every writer of it holds these keys, so none is in flight.
    await lockPairKeys(db, [pair.account_a, pair.account_b], "exclusive");
    // The work of each step is asked of the rows, not of a step's word (F-T-052-1320). Nothing goes by a cascade.
    const deleted = await db.query(`DELETE FROM friendships f WHERE f.id = $1 AND ${bareEraseWorkSql("f")}
      AND f.chat_erased_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.friendship_id = f.id)
      AND NOT ${consentEraseWorkSql("f")} AND NOT ${callEraseWorkSql("f")}`, [friendshipId]);
    if (deleted.rowCount) return "deleted";
    return await one(db, "SELECT 1 FROM friendships WHERE id = $1", [friendshipId]) ? "waits" : "nothing_left";
  }, LIMITS);
}
