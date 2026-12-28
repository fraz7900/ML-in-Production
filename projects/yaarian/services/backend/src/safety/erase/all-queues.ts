// T-052 S6b1: the kinds of work that only the mode `all` does, after the chats, in the order of a minute. What is left to
// do is asked of the rows, each minute anew: no step's word ever says that a pair or an account is finished.
import type { Pool } from "pg";

import { callEraseWorkSql, eraseCallStep } from "./call-step.js";
import { consentEraseWorkSql, eraseConsentStep } from "./consent-step.js";
import {
  deletedAtSql, dueForChatEraseSql, dueForProfileEraseSql, dueForRequestEraseSql, endableAccountSql, endableFriendshipSql,
  endedForGoodAtSql, friendshipsOfSql,
} from "./ended.js";
import { accountEraseWorkSql, bareEraseWorkSql, eraseBarePairStep, finishAccountStep } from "./last-step.js";
import { eraseProfileStep } from "./profile-step.js";
import type { EraseQueue, Mark } from "./queue.js";
import { eraseRequestStep } from "./request-step.js";

/** For a list that is ordered by its ids alone. */
const NO_TIME = "'epoch'::timestamptz";

export function allQueues(pool: Pool, options: { consentEra: number; limit: number; failed: () => void }): EraseQueue[] {
  const list = (from: string, where: string, at: string, id: string) => async (after: Mark | undefined) =>
    (await pool.query<Mark>(
      `SELECT ${id} AS id, to_char((${at}) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ended
       FROM ${from} WHERE ${where}
       ORDER BY CASE WHEN (${at}, ${id}) > ($1::timestamptz, $2::text) THEN 0 ELSE 1 END, ${at}, ${id}
       LIMIT $3`,
      [after?.ended ?? null, after?.id ?? null, options.limit],
    )).rows;
  const ofPairs = (work: string) => list("friendships f",
    `${endableFriendshipSql("f")} AND ${dueForChatEraseSql("f")} AND ${work}`, endedForGoodAtSql("f"), "f.id");
  const erasedProfiles = "SELECT id FROM accounts WHERE profile_erased_at IS NOT NULL";

  return [
    { // friend requests
      list: list("friend_requests r", dueForRequestEraseSql("r"), "r.expires_at", "r.id"),
      step: async (id) => {
        const result = await eraseRequestStep(pool, id);
        if (result === "try_again") options.failed();
        return result === "erased" ? "did" : "idle";
      },
    },
    { // consents of ended pairs
      list: ofPairs(consentEraseWorkSql("f")),
      step: async (id) => {
        const { status } = await eraseConsentStep(pool, id, options.consentEra);
        return status === "deleted_batch" ? "more" : status === "erased" ? "did" : "idle";
      },
    },
    { // calls of ended pairs
      list: ofPairs(callEraseWorkSql("f")),
      step: async (id) => {
        const { status } = await eraseCallStep(pool, id);
        if (status === "retry_later") options.failed();
        return status === "deleted_batch" ? "more" : "idle";
      },
    },
    { // profiles
      list: list("accounts a", `${endableAccountSql("a")} AND a.profile_erased_at IS NULL AND ${dueForProfileEraseSql("a")}`,
        deletedAtSql("a"), "a.id"),
      step: async (id) => await eraseProfileStep(pool, id) ? "did" : "idle",
    },
    { // bare friendship rows
      list: list("friendships f", `f.id = ANY(ARRAY(${friendshipsOfSql(erasedProfiles)})) AND ${bareEraseWorkSql("f")}`,
        NO_TIME, "f.id"),
      step: async (id) => await eraseBarePairStep(pool, id) === "deleted" ? "did" : "idle",
    },
    { // the last stamp
      list: list("accounts a", accountEraseWorkSql("a"), NO_TIME, "a.id"),
      step: async (id) => await finishAccountStep(pool, id) === "erased" ? "did" : "idle",
    },
  ];
}
