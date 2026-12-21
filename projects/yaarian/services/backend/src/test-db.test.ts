import { newOpaqueId } from "@yaarian/shared";
import type { Pool } from "pg";
import { expect, it } from "vitest";

import { transact } from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

async function insertAccounts(pool: Pool) {
  const { rows } = await pool.query<{ lock_seq: number }>(`
    INSERT INTO accounts (id, handle, terms_version, declared_adult)
    VALUES ($1, $1, '2026-12-16', true), ($2, $2, '2026-12-16', true)
    RETURNING lock_seq
  `, [newOpaqueId("acct"), newOpaqueId("acct")]);
  return rows.map(({ lock_seq }) => lock_seq).sort((a, b) => a - b);
}

it.skipIf(skipDbTests)("isolates account lock sequences and pair advisory locks across suites", { timeout: 30_000 }, async ({ onTestFinished }) => {
  const first = await isolatedDatabase();
  onTestFinished(() => first.close());
  const second = await isolatedDatabase();
  onTestFinished(() => second.close());

  const firstKey = await insertAccounts(first.pool);
  const secondKey = await insertAccounts(second.pool);
  const acquired = await transact(first.pool, async (holder) => {
    await holder.query("SELECT pg_advisory_xact_lock($1, $2)", firstKey);
    return transact(second.pool, async (other) => {
      const { rows } = await other.query<{ acquired: boolean }>("SELECT pg_try_advisory_xact_lock($1, $2) AS acquired", secondKey);
      return rows[0]?.acquired;
    });
  });

  expect({ overlap: firstKey.filter((seq) => secondKey.includes(seq)), acquired }).toEqual({ overlap: [], acquired: true });
});
