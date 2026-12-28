// Called by the erasing loop in the mode `all` (all-queues.ts); ERASING=all stays refused at the start.
import type { Pool } from "pg";

import { isQueryExpiry, one, transact } from "../../db.js";
import { CHAT_ERASE_BUDGET_MS, CHAT_ERASE_LOCK_TIMEOUT_MS } from "./chat-step.js";
import { dueForRequestEraseSql } from "./ended.js";
import { raisedUseMarkSql, useMarkNeedsRaiseSql } from "./use-mark.js";

const due = dueForRequestEraseSql("r");
export const requestEraseWorkSql = `EXISTS (SELECT 1 FROM friend_requests r WHERE ${due})`;
export const lateRequestSql = (request: string): string =>
  `${request}.expires_at <= statement_timestamp() - interval '60 hours'`;
export const requestEraseLateSql = `EXISTS (SELECT 1 FROM friend_requests r WHERE ${lateRequestSql("r")})`;

const noDeletion = Symbol("request no longer due");
const retryCodes = new Set(["55P03", "40P01", "57014"]);

/** The oldest due request, or with an id exactly that one: the loop so passes over one that cannot go just now. */
export async function eraseRequestStep(pool: Pool, requestId?: string): Promise<"erased" | "nothing_due" | "try_again"> {
  const [chosen, values] = requestId === undefined ? ["", []] : [" AND r.id = $1", [requestId]];
  try {
    return await transact(pool, async (db) => {
      await db.query(`SET LOCAL lock_timeout = ${CHAT_ERASE_LOCK_TIMEOUT_MS}`);
      const row = await one<{ id: string; sender: string; recipient: string; status: string }>(db, `
        SELECT id, sender, recipient, status FROM friend_requests r WHERE ${due}${chosen} ORDER BY expires_at, id LIMIT 1`,
      values);
      if (!row) return "nothing_due";
      const { rows } = await db.query<{ id: string }>(`
        SELECT id FROM accounts a WHERE id = ANY($1) AND ${useMarkNeedsRaiseSql}`, [[row.sender, row.recipient]]);
      const ids = rows.map(({ id }) => id);
      if (ids.length) await db.query("SELECT id FROM accounts WHERE id = ANY($1) ORDER BY id FOR NO KEY UPDATE NOWAIT", [ids]);

      // A saved mark still covers the same evidence after a profile reset, another erasure, or closing.
      // A change to this request's status could add evidence, so retry before raising from a new snapshot.
      if (!await one(db, "SELECT id FROM friend_requests WHERE id = $1 AND status = $2 FOR UPDATE NOWAIT",
        [row.id, row.status])) return "try_again";
      if (ids.length) await db.query(`UPDATE accounts a SET used = ${raisedUseMarkSql}
        WHERE id = ANY($1) AND ${useMarkNeedsRaiseSql}`, [ids]);
      const deleted = await db.query(`DELETE FROM friend_requests r WHERE id = $1 AND ${due}`, [row.id]);
      if (!deleted.rowCount) throw noDeletion;
      return "erased";
    }, { statementTimeoutMs: CHAT_ERASE_BUDGET_MS, transactionTimeoutMs: CHAT_ERASE_BUDGET_MS });
  } catch (error) {
    if (error === noDeletion) return "nothing_due";
    if (isQueryExpiry(error) || retryCodes.has(String((error as { code?: unknown } | null)?.code))) return "try_again";
    throw error;
  }
}
