// T-052 S6b1: the kinds of work that only the mode `all` does, after the chats, in the order of a minute. What is left to
// do is asked of the rows, each minute anew: no step's word ever says that a pair or an account is finished.
import type { Pool } from "pg";

import type { EraseLogWord } from "../../logging.js";
import { callEraseWorkSql, callNotHeldSql, callWaitsForRoomSql, eraseCallStep } from "./call-step.js";
import { consentEraseWorkSql, eraseConsentStep } from "./consent-step.js";
import {
  deletedAtSql, dueForChatEraseSql, dueForProfileEraseSql, dueForRequestEraseSql, endableAccountSql, endableFriendshipSql,
  endedForGoodAtSql, friendshipsOfSql,
} from "./ended.js";
import { accountEraseWorkSql, bareEraseWorkSql, eraseBarePairStep, finishAccountStep } from "./last-step.js";
import { eraseProfileStep } from "./profile-step.js";
import type { EraseQueue, Mark } from "./queue.js";
import { eraseRequestStep, requestEraseLateSql } from "./request-step.js";

// What is due and what is late: the lists and the words here, and `erase check | dry-run` (report.ts), read these.
export const duePairSql = (friendship: string, work: string, line?: string): string =>
  `${endableFriendshipSql(friendship)} AND ${dueForChatEraseSql(friendship, line)} AND ${work}`;
export const dueProfileSql = (account: string, line?: string): string =>
  `${endableAccountSql(account)} AND ${account}.profile_erased_at IS NULL AND ${dueForProfileEraseSql(account, line)}`;
const lateSince = (at: string, hours: number) => `${at} <= statement_timestamp() - interval '${hours} hours'`;
export const latePairSql = (friendship: string, work: string, hours: number): string =>
  `${endableFriendshipSql(friendship)} AND ${lateSince(endedForGoodAtSql(friendship), hours)} AND ${work}`;
/** 24 hours before the account's day, which is 720 hours after the earlier of asked and closed. */
export const lateAccountSql = (account: string): string =>
  `${endableAccountSql(account)} AND ${account}.erased_at IS NULL AND ${lateSince(deletedAtSql(account), 720 - 24)}`;

/**
 * The questions behind the words of the mode `all`, each true when its word is due. They ask the rows, whatever a step
 * answered, and hold while the clock waits. Chats have their own question in loop.ts.
 */
export function allTroubles(lateHours: number): readonly (readonly [EraseLogWord, string])[] {
  // What only a room holds is not late: it has a word of its own.
  const work = `(${consentEraseWorkSql("f")} OR ${callNotHeldSql("f")})`;
  const pairs = `EXISTS (SELECT 1 FROM friendships f WHERE ${latePairSql("f", work, lateHours)})`;
  const accounts = `EXISTS (SELECT 1 FROM accounts a WHERE ${lateAccountSql("a")})`;
  return [["erase_late", requestEraseLateSql], ["erase_late", pairs], ["erase_late", accounts],
    ["erase_waits_for_room", callWaitsForRoomSql]];
}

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
  const ofPairs = (work: string) => list("friendships f", duePairSql("f", work), endedForGoodAtSql("f"), "f.id");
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
      list: list("accounts a", dueProfileSql("a"), deletedAtSql("a"), "a.id"),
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
