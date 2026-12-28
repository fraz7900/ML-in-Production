// T-034 S1, acceptance tests 1 and 2: `accounts.created_at` (NULL for accounts that already exist, set for new ones) and
// the four indexes on the second column of each social pair.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { migrate } from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const MIGRATIONS = ["023_account_created_at.sql", "024_social_indexes.sql"];

describe.skipIf(skipDbTests)("account creation date and social index migrations", () => {
  it("takes a database at 022 to 024: old accounts keep NULL and a new account gets a date", async () => {
    const db = await isolatedDatabase();
    const url = new URL(db.config.DATABASE_URL);
    url.searchParams.delete("options");
    const owner = new Pool({ connectionString: url.href });
    const schema = `migration_${randomUUID().replaceAll("-", "")}`;
    const pool = new Pool({ connectionString: url.href, options: `-c search_path=${schema}` });
    try {
      await owner.query(`CREATE SCHEMA ${schema}`);
      await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
      const directory = new URL("../migrations/", import.meta.url);
      const files = (await readdir(directory)).sort().filter((name) => /^\d{3}_[a-z_]+\.sql$/.test(name));
      expect(files, "both migrations must exist under names the loader accepts").toEqual(expect.arrayContaining(MIGRATIONS));
      for (const file of files.filter((name) => name < "023")) {
        await pool.query(await readFile(new URL(file, directory), "utf8"));
        await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
      }
      await pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
        ('acct_old_a', 'old_a', '2026-12-16', true), ('acct_old_b', 'old_b', '2026-12-16', true)`);

      await migrate(pool);
      await migrate(pool);

      const applied = await pool.query("SELECT filename FROM schema_migrations WHERE filename = ANY($1) ORDER BY filename", [MIGRATIONS]);
      expect(applied.rows.map((row: { filename: string }) => row.filename)).toEqual(MIGRATIONS);
      const column = await pool.query(`SELECT data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'accounts' AND column_name = 'created_at'`);
      expect(column.rows).toEqual([{ data_type: "timestamp with time zone", is_nullable: "YES", column_default: "now()" }]);
      const old = await pool.query("SELECT id, created_at FROM accounts ORDER BY id");
      expect(old.rows).toEqual([{ id: "acct_old_a", created_at: null }, { id: "acct_old_b", created_at: null }]);
      // now() is the transaction's start time, so inside one statement the default must equal it exactly.
      const added = await pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
        VALUES ('acct_new', 'new_one', '2026-12-16', true) RETURNING created_at = now() AS stamped`);
      expect(added.rows).toEqual([{ stamped: true }]);
    } finally {
      await pool.end();
      await owner.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await owner.end();
      await db.close();
    }
  }, 40_000);

  it("has the four pair indexes, read from the catalog", async () => {
    const db = await isolatedDatabase();
    try {
      const indexes = await db.pool.query(`
        SELECT i.relname AS name, t.relname AS table, m.amname AS method, x.indisvalid AS valid, x.indisunique AS unique,
          pg_get_expr(x.indpred, x.indrelid) AS predicate,
          ARRAY(SELECT pg_get_indexdef(x.indexrelid, k, true) FROM generate_series(1, x.indnatts) AS k ORDER BY k) AS columns
        FROM pg_index x
        JOIN pg_class i ON i.oid = x.indexrelid
        JOIN pg_class t ON t.oid = x.indrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        JOIN pg_am m ON m.oid = i.relam
        WHERE n.nspname = current_schema() AND i.relname = ANY($1)
        ORDER BY i.relname`,
      [["blocks_by_target", "friend_requests_by_recipient", "friend_requests_by_sender", "friendships_by_account_b"]]);
      const plain = { method: "btree", valid: true, unique: false, predicate: null };
      expect(indexes.rows).toEqual([
        { ...plain, name: "blocks_by_target", table: "blocks", columns: ["target"] },
        { ...plain, name: "friend_requests_by_recipient", table: "friend_requests", columns: ["recipient"] },
        { ...plain, name: "friend_requests_by_sender", table: "friend_requests", columns: ["sender"] },
        { ...plain, name: "friendships_by_account_b", table: "friendships", columns: ["account_b"], predicate: "(removed_at IS NULL)" },
      ]);
    } finally {
      await db.close();
    }
  }, 40_000);
});
