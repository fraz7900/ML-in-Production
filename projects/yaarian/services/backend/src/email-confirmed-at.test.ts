// T-041 S4a (D-252): `accounts.email_confirmed_at` is a time, NULL for every account, and nothing under src/ writes it
// before the email task.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { migrate } from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const MIGRATION = "028_email_confirmed_at.sql";
// The erasure map inventories the column and is held to plain data by map.test.ts.
// s7-verdicts.json is a test's table of expected verdicts: data only, no running code reads or writes with it.
const MAY_NAME_IT: string[] = ["safety/erase/map.ts", "safety/erase/s7-verdicts.json"];

// The two reads: whether both accounts of a practice call have a time (T-041 S4b), and whether each of two people has one
// when somebody asks to talk (S6a1a). Only these exact forms, only in these files.
// A plain string replaces its first occurrence only.
// S2b also clears the column in the profile erasure UPDATE.
const READS: Record<string, string> = {
  "rooms/eligibility.ts": "a.email_confirmed_at IS NOT NULL AND b.email_confirmed_at IS NOT NULL AS emails_confirmed",
  "talk/facts.ts": "email_confirmed_at IS NOT NULL AS confirmed",
  "safety/erase/profile-step.ts": "terms_version = NULL, email_confirmed_at = NULL,",
};

// The bare name, in any script, SQL or JSON file under src/ but a test, however a statement is broken into lines.
// Limits (F-T-041-543): a name built from parts at run time passes, and nothing outside src/ is read (scripts/, migrations).
const SCANNED = /\.(ts|mts|cts|js|mjs|cjs|sql|json)$/;
const naming = (sources: Record<string, string>) => Object.keys(sources).filter((file) =>
  !file.endsWith(".test.ts") && !MAY_NAME_IT.includes(file)
  && /email_confirmed_at/i.test(sources[file]!.replace(READS[file] ?? "", "")));

describe("nothing under src/ names email_confirmed_at", () => {
  it("finds no writer in the sources", async () => {
    const root = new URL("./", import.meta.url);
    const files = (await readdir(root, { recursive: true })).filter((file) => SCANNED.test(file));
    const sources = Object.fromEntries(await Promise.all(files.map(async (file) =>
      [file, await readFile(new URL(file, root), "utf8")] as const)));
    expect(Object.keys(sources)).toEqual(expect.arrayContaining(["db.ts", "auth/routes.ts"]));
    expect(naming(sources)).toEqual([]);
  });

  it("reads every script ending", () => {
    for (const file of ["a.ts", "a.mts", "a.cts", "a.js", "a.mjs", "a.cjs", "a.sql", "a.json"]) expect(file).toMatch(SCANNED);
  });

  it("finds a planted writer, also in a template string and across line breaks", () => {
    expect(naming({
      "plain.ts": 'await db.query("UPDATE accounts SET email_confirmed_at = now()");',
      "auth/template.ts": "await db.query(`UPDATE accounts\n  SET\n    EMAIL_CONFIRMED_AT\n    = now() WHERE id = $1`);",
      "planted.test.ts": "UPDATE accounts SET email_confirmed_at = now()",
      "clean.ts": "UPDATE accounts SET created_at = now()",
      "rooms/eligibility.ts": "SELECT a.email_confirmed_at IS NOT NULL; UPDATE accounts SET email_confirmed_at = now()",
      "elsewhere.ts": "SELECT a.email_confirmed_at IS NOT NULL",
    })).toEqual(["plain.ts", "auth/template.ts", "rooms/eligibility.ts", "elsewhere.ts"]);
  });

  it("passes the one combined read, once, and no other form of it", () => {
    const read = "a.email_confirmed_at IS NOT NULL AND b.email_confirmed_at IS NOT NULL AS emails_confirmed";
    const found = (text: string) => naming({ "rooms/eligibility.ts": text });
    expect(found(`SELECT ${read}`)).toEqual([]);
    expect(found(`SELECT ${read}; SELECT ${read}`)).toEqual(["rooms/eligibility.ts"]);
    expect(found(`SELECT ${read}; SELECT a.id, a.email_confirmed_at IS NOT NULL`)).toEqual(["rooms/eligibility.ts"]);
  });
});

describe.skipIf(skipDbTests)("migration 028 upgrade", () => {
  it("leaves old accounts and a newly registered one NULL, with no default", async () => {
    const db = await isolatedDatabase();
    const url = new URL(db.config.DATABASE_URL);
    url.searchParams.delete("options");
    const owner = new Pool({ connectionString: url.href });
    const schema = `migration_${randomUUID().replaceAll("-", "")}`;
    const pool = new Pool({ connectionString: url.href, options: `-c search_path=${schema}` });
    const app = buildApp({ ...db, pool });
    try {
      await owner.query(`CREATE SCHEMA ${schema}`);
      await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
      const directory = new URL("../migrations/", import.meta.url);
      const files = (await readdir(directory)).sort();
      expect(files, "028 migration must exist").toContain(MIGRATION);
      for (const file of files.filter((name) => name < MIGRATION)) {
        await pool.query(await readFile(new URL(file, directory), "utf8"));
        await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
      }
      await pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
        ('acct_old_a', 'old_a', '2026-12-16', true), ('acct_old_b', 'old_b', '2026-12-16', true)`);
      await migrate(pool);
      await migrate(pool);
      const column = await pool.query(`SELECT data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'accounts' AND column_name = 'email_confirmed_at'`);
      expect(column.rows).toEqual([{ data_type: "timestamp with time zone", is_nullable: "YES", column_default: null }]);
      const registered = await app.inject({ method: "POST", url: "/v1/accounts", payload: {
        installId: randomUUID(), handle: "new_one", clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true,
      } });
      expect(registered.statusCode).toBe(201);
      const accounts = await pool.query("SELECT handle, email_confirmed_at FROM accounts ORDER BY handle");
      expect(accounts.rows).toEqual(["new_one", "old_a", "old_b"].map((handle) => ({ handle, email_confirmed_at: null })));
    } finally {
      await app.close();
      await pool.end();
      await owner.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await owner.end();
      await db.close();
    }
  }, 40_000);
});
