// Review probe, T-041 S4a round 1: what 028 does to a full accounts table (rewrite, lock, time). Copy into services/backend/src/.
import { readFile } from "node:fs/promises";

import { expect, it } from "vitest";

import { isolatedDatabase } from "./test-db.js";

it("028 on 200,000 accounts rewrites nothing", async () => {
  const db = await isolatedDatabase();
  try {
    await db.pool.query("ALTER TABLE accounts DROP COLUMN email_confirmed_at");
    await db.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
      SELECT 'acct_' || i, 'h_' || i, '2026-12-16', true FROM generate_series(1, 200000) i`);
    const node = async () => (await db.pool.query(
      "SELECT pg_relation_filenode('accounts')::text AS n, pg_relation_size('accounts')::text AS s")).rows[0];
    const before = await node();
    const client = await db.pool.connect();
    const start = performance.now();
    await client.query("BEGIN");
    await client.query(await readFile(new URL("../migrations/028_email_confirmed_at.sql", import.meta.url), "utf8"));
    const ms = performance.now() - start;
    const locks = await client.query(
      "SELECT DISTINCT mode FROM pg_locks WHERE relation = 'accounts'::regclass AND pid = pg_backend_pid()");
    await client.query("COMMIT");
    client.release();
    const after = await node();
    console.log(JSON.stringify({ ms, before, after, locks: locks.rows }));
    expect(after).toEqual(before);
  } finally {
    await db.close();
  }
}, 60_000);
