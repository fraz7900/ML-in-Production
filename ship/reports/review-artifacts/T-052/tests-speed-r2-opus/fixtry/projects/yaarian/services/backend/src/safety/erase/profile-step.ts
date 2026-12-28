// S2b has no caller in src; S6 wires the step into the loop, check and dry-run.
import type { Pool } from "pg";

import { observedUseRankSql } from "../../auth/replace.js";
import { lockAccountForStatus, transact } from "../../db.js";
import { CHAT_ERASE_BUDGET_MS, CHAT_ERASE_LOCK_TIMEOUT_MS } from "./chat-step.js";
import { dueForProfileEraseSql } from "./ended.js";

export async function eraseProfileStep(pool: Pool, accountId: string): Promise<boolean> {
  return transact(pool, async (db) => {
    await db.query(`SET LOCAL lock_timeout = ${CHAT_ERASE_LOCK_TIMEOUT_MS}`);
    if (!await lockAccountForStatus(db, accountId)) return false;
    // All right-hand expressions see the old row, including profile_set.
    const changed = await db.query(
      `UPDATE accounts a SET
        used = (ARRAY['no', 'answered', 'reached'])[GREATEST(
          array_position(ARRAY['no', 'answered', 'reached'], a.used), (${observedUseRankSql}))],
        terms_version = NULL, email_confirmed_at = NULL, client_version = NULL, quiet_hours = NULL,
        interests = '{}', languages = '{}', bio = '',
        declared_adult = false, age_assurance = 'declared', receive_calls = false,
        practice_requests = false, call_settings_revision = 1, profile_set = false,
        profile_erased_at = statement_timestamp()
      WHERE a.id = $1 AND a.profile_erased_at IS NULL AND ${dueForProfileEraseSql("a")}`,
      [accountId],
    );
    return changed.rowCount === 1;
  }, { statementTimeoutMs: CHAT_ERASE_BUDGET_MS, transactionTimeoutMs: CHAT_ERASE_BUDGET_MS });
}
