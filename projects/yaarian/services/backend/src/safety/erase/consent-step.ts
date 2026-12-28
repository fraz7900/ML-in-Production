// T-052 S4: the consent step of erasing an ended pair. No caller in src/ yet: ERASING=all stays refused (S6 wires it up).
import type { Pool } from "pg";

import { readServingEra } from "../../consent/era.js";
import { lockPairKeys, one, transact } from "../../db.js";
import { dueForChatEraseSql } from "./ended.js";

export const CONSENT_ERASE_BATCH_SIZE = 500;
export const CONSENT_ERASE_BUDGET_MS = 1_000;
export const CONSENT_ERASE_LOCK_TIMEOUT_MS = 250;

/** What the step takes from an ended pair: the rows of these tables and these columns of its friendship row. */
export const consentEraseList = {
  tables: ["consent_ops", "consent_writers", "consent_owners", "consents", "pair_notice"],
  emptied: ["consent_confirmed_revision_a", "consent_confirmed_revision_b", "consent_confirmed_value_a",
    "consent_confirmed_value_b", "warmed_up_at"],
  zeroed: ["consent_generation_a", "consent_generation_b", "consent_write_stamp_a", "consent_write_stamp_b"],
} as const;

const columnsLeftSql = (friendship: string): string => [
  ...consentEraseList.emptied.map((column) => `${friendship}.${column} IS NOT NULL`),
  ...consentEraseList.zeroed.map((column) => `${friendship}.${column} <> 0`),
].join(" OR ");

/** True while the friendship still has something for the step, due or not. */
export const consentEraseWorkSql = (friendship: string): string => `(${[
  ...consentEraseList.tables.map((table) => `EXISTS (SELECT 1 FROM ${table} consent_erase_row WHERE consent_erase_row.friendship_id = ${friendship}.id)`),
  columnsLeftSql(friendship),
].join(" OR ")})`;

// The first two tables of the list, in batches: operations, then writers. A writer goes only when it has no operation
// left, because deleting it would delete them all with it.
const BATCHES = [
  { table: "consent_ops", key: "friendship_id, account_id, writer, op", only: "" },
  { table: "consent_writers", key: "friendship_id, account_id, writer", only: `AND NOT EXISTS (SELECT 1 FROM consent_ops o
    WHERE o.friendship_id = t.friendship_id AND o.account_id = t.account_id AND o.writer = t.writer)` },
];

export interface ConsentStepResult {
  status: "deleted_batch" | "erased" | "nothing_left" | "not_due";
  deleted: number;
}

class Recheck extends Error {}

/**
 * One transaction for one friendship: a batch of operations, else a batch of writers, else everything that is left at
 * once. Safe to run again and to be stopped anywhere. A wait past the limits throws; so does an era other than the
 * served one (503).
 */
export function eraseConsentStep(pool: Pool, friendshipId: string, processEra: number): Promise<ConsentStepResult> {
  return transact(pool, async (db): Promise<ConsentStepResult> => {
    await db.query(`SET LOCAL lock_timeout = ${CONSENT_ERASE_LOCK_TIMEOUT_MS}`);
    // The era row first, as every consent write takes it: a raise of the era and this step then wait for each other
    // in one order.
    await readServingEra(db, processEra);
    const pair = await one<{ account_a: string; account_b: string }>(db,
      "SELECT account_a, account_b FROM friendships WHERE id = $1", [friendshipId]);
    if (!pair) return { status: "nothing_left", deleted: 0 };
    await lockPairKeys(db, [pair.account_a, pair.account_b], "exclusive");
    // Asked before anything goes, so the line cannot pass the pair between two statements below. Each still asks again.
    const due = `EXISTS (SELECT 1 FROM friendships f WHERE f.id = $1 AND ${dueForChatEraseSql("f")})`;
    if (!await one(db, `SELECT 1 WHERE ${due}`, [friendshipId])) return { status: "not_due", deleted: 0 };

    for (const { table, key, only } of BATCHES) {
      const { rowCount } = await db.query(`WITH victim AS MATERIALIZED (
          SELECT ${key} FROM ${table} t JOIN friendships f ON f.id = t.friendship_id
          WHERE t.friendship_id = $1 AND ${dueForChatEraseSql("f")} ${only} LIMIT $2)
        DELETE FROM ${table} WHERE (${key}) IN (SELECT ${key} FROM victim)`, [friendshipId, CONSENT_ERASE_BATCH_SIZE]);
      if (rowCount) return { status: "deleted_batch", deleted: rowCount };
    }

    let changed = 0;
    for (const table of consentEraseList.tables.slice(BATCHES.length)) {
      changed += (await db.query(`DELETE FROM ${table} WHERE friendship_id = $1 AND ${due}`, [friendshipId])).rowCount ?? 0;
    }
    const empty = [...consentEraseList.emptied.map((column) => `${column} = NULL`),
      ...consentEraseList.zeroed.map((column) => `${column} = 0`)].join(", ");
    changed += (await db.query(`UPDATE friendships f SET ${empty}
      WHERE f.id = $1 AND ${dueForChatEraseSql("f")} AND (${columnsLeftSql("f")})`, [friendshipId])).rowCount ?? 0;
    if (await one(db, `SELECT 1 FROM friendships f WHERE f.id = $1 AND ${consentEraseWorkSql("f")}`, [friendshipId])) throw new Recheck();
    return { status: changed ? "erased" : "nothing_left", deleted: 0 };
  }, { statementTimeoutMs: CONSENT_ERASE_BUDGET_MS, transactionTimeoutMs: CONSENT_ERASE_BUDGET_MS }).catch<ConsentStepResult>(
    (error: unknown) => error instanceof Recheck ? { status: "not_due", deleted: 0 } : Promise.reject(error));
}
