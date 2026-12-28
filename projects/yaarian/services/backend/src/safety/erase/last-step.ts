// T-052 S6a: the last two acts of an account's erasing, called by the loop in the mode `all`, which the start still
// refuses. Nothing can be undone after them, so each condition stands in the statement that writes.
import type { Pool } from "pg";

import { linkedCodeLeftSql } from "../../auth/invitations.js";
import { lockAccountForStatus, lockPairKeys, one, transact } from "../../db.js";
import { callEraseWorkSql } from "./call-step.js";
import { CHAT_ERASE_BUDGET_MS, CHAT_ERASE_LOCK_TIMEOUT_MS } from "./chat-step.js";
import { consentEraseWorkSql } from "./consent-step.js";
import { receiptHashLeftSql } from "./ended.js";
import { eraseMap } from "./map.js";

const LIMITS = { statementTimeoutMs: CHAT_ERASE_BUDGET_MS, transactionTimeoutMs: CHAT_ERASE_BUDGET_MS };
const SET_LOCK_TIMEOUT = `SET LOCAL lock_timeout = ${CHAT_ERASE_LOCK_TIMEOUT_MS}`;

/** This friendship has work for the bare step, now or once the earlier steps are done. */
export const bareEraseWorkSql = (friendship: string): string => `EXISTS (SELECT 1 FROM accounts a
  WHERE a.id IN (${friendship}.account_a, ${friendship}.account_b) AND a.profile_erased_at IS NOT NULL)`;

/** The bare row can go now: the condition the step deletes by. */
export const bareNowSql = (friendship: string): string => `(${bareEraseWorkSql(friendship)}
  AND ${friendship}.chat_erased_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.friendship_id = ${friendship}.id)
  AND NOT ${consentEraseWorkSql(friendship)} AND NOT ${callEraseWorkSql(friendship)})`;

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
    const deleted = await db.query(`DELETE FROM friendships f WHERE f.id = $1 AND ${bareNowSql("f")}`, [friendshipId]);
    if (deleted.rowCount) return "deleted";
    return await one(db, "SELECT 1 FROM friendships WHERE id = $1", [friendshipId]) ? "waits" : "nothing_left";
  }, LIMITS);
}

// Every table that goes, by each of its keys to an account. A table with no such key hangs on one that has one.
const accountKeys = Object.entries(eraseMap).filter(([, entry]) => entry.disposition === "goes")
  .flatMap(([table, entry]) => Object.values(entry.foreignKeys ?? {})
    .filter(([link]) => link.endsWith(" → accounts(id)")).map(([link]) => [table, link.split(" ")[0]!] as const));
// The one exception, by name: invitation codes. auth/invitations.ts says which of them count, and why.
const COUNTED_BY_ITS_OWNER: Readonly<Record<string, (account: string) => string>> = { invitations: linkedCodeLeftSql };

// Room work and inbox rows need no question of their own. Cleanup and provisioning rows hold their call, the call step
// keeps a call with a pending inbox row, and a call that is there counts. A later webhook can name only a dead call id.
const leftSql = (account: string): string => [
  ...accountKeys.map(([table, column]) => COUNTED_BY_ITS_OWNER[table]?.(account)
    ?? `EXISTS (SELECT 1 FROM ${table} x WHERE x.${column} = ${account})`),
  receiptHashLeftSql(account),
].join(" OR ");

/** This account has work for the last step, now or once the earlier steps are done. */
export const accountEraseWorkSql = (account: string): string =>
  `(${account}.profile_erased_at IS NOT NULL AND ${account}.erased_at IS NULL)`;

/** `erased_at` can be stamped now: the condition the step stamps by. */
export const accountDoneSql = (account: string): string =>
  `(${accountEraseWorkSql(account)} AND NOT (${leftSql(`${account}.id`)}))`;

export type FinishResult = "erased" | "waits" | "not_due" | "already_done";

/** Stamps `erased_at`, only when a count in the same statement finds nothing left of the account. */
export async function finishAccountStep(pool: Pool, accountId: string): Promise<FinishResult> {
  return transact(pool, async (db) => {
    await db.query(SET_LOCK_TIMEOUT);
    if (!await lockAccountForStatus(db, accountId)) return "not_due";
    const stamped = await db.query(`UPDATE accounts a SET erased_at = statement_timestamp()
      WHERE a.id = $1 AND ${accountDoneSql("a")}`, [accountId]);
    if (stamped.rowCount) return "erased";
    const account = await one<{ profile: boolean; done: boolean }>(db,
      "SELECT profile_erased_at IS NOT NULL AS profile, erased_at IS NOT NULL AS done FROM accounts WHERE id = $1",
      [accountId]);
    if (account?.done) return "already_done";
    return account?.profile ? "waits" : "not_due";
  }, LIMITS);
}
