import { readFile } from "node:fs/promises";
import type { Pool, PoolClient } from "pg";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { eraseMap } from "./map.js";

const mapPath = "safety/erase/map.ts";
type Queryable = Pick<Pool, "query">;

function checkSource(text: string) {
  expect(text, "Keep SQL out of the erasure map").not.toMatch(/\b(?:SELECT|UPDATE|DELETE|INSERT|WHERE)\b/);
  const source = ts.createSourceFile(mapPath, text, ts.ScriptTarget.Latest);
  function check(node: ts.Node): void {
    if (ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node) || ts.isImportTypeNode(node)
        || ts.isFunctionLike(node) || ts.isCallExpression(node) || ts.isNewExpression(node)
        || ts.isTemplateExpression(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      throw new Error(`Keep ${ts.SyntaxKind[node.kind]} out of the erasure map`);
    }
    ts.forEachChild(node, check);
  }
  check(source);
}

it("keeps the erasure map as plain data", async () => checkSource(await readFile(new URL("./map.ts", import.meta.url), "utf8")));

function checkSteps(map = eraseMap) {
  for (const [table, entry] of Object.entries(map)) {
    if (entry.disposition === "goes") {
      expect(entry.emptiedBy, `Give table ${table} an erasure step in ${mapPath}`).not.toBeNull();
      expect(entry.countBeforeFinish || Boolean(entry.countExemption?.trim()),
        `Count ${table} before completion or explain its countExemption in ${mapPath}`).toBe(true);
    }
    for (const [names, disposition, , , step] of entry.columns) {
      // A retained row can inherit its table's in-place cleanup. A disappearing row's
      // fields go with the row unless a different step clears them ahead of time.
      const inherits = entry.disposition === "stays" && entry.emptiedBy !== null
        && (disposition === "emptied" || disposition === "reset");
      if (disposition !== entry.disposition && !inherits) {
        expect(step, `Give ${table}.${names.join(", ")} its own erasure step in ${mapPath}`).toBeDefined();
      }
    }
  }
}

it("gives disappearing rows and separately cleared columns a step", () => checkSteps());
it("rejects the end condition disguised as a string", () => {
  expect(() => checkSource('const ended = "LEAST(f.removed_at, a.closed_at, e.asked_at)";')).toThrow(/end condition/);
});
it("rejects a column marked stays in a disappearing table", () => {
  const messages = eraseMap.messages!;
  const map = { ...eraseMap, messages: { ...messages, columns: [[["text"], "stays", "Keep.", "off", "chat"]] as const } };
  expect(() => checkSteps(map)).toThrow(/messages\.text.*goes/);
});

describe.skipIf(skipDbTests)("erase map against fresh migrations", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { suite = await isolatedDatabase(); });
  afterAll(async () => { await suite?.close(); });

  async function checkTables(db: Queryable) {
    const { rows } = await db.query<{ name: string }>(`
      SELECT c.relname AS name FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p')
    `);
    const actual = new Set(rows.map(({ name }) => name));
    for (const name of actual) {
      expect(Object.hasOwn(eraseMap, name), `Add table ${name} to ${mapPath}`).toBe(true);
    }
    for (const name of Object.keys(eraseMap)) {
      expect(actual.has(name), `Remove absent table ${name} from ${mapPath}`).toBe(true);
    }
  }

  async function checkColumns(db: Queryable, map = eraseMap) {
    const { rows } = await db.query<{ name: string; sampleable: boolean; target: number }>(`
      SELECT c.relname || '.' || a.attname AS name,
             coalesce(element.typcategory, t.typcategory) = 'S'
               OR coalesce(element.typname, t.typname) IN ('json', 'jsonb', 'bytea') AS sampleable,
             a.attstattarget AS target
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_type t ON t.oid = a.atttypid
      LEFT JOIN pg_type element ON t.typcategory = 'A' AND element.oid = t.typelem
      WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p')
        AND a.attnum > 0 AND NOT a.attisdropped
    `);
    const actual = new Map(rows.map((row) => [row.name, row]));
    for (const [table, entry] of Object.entries(map)) {
      for (const [names, , reason, statistics] of entry.columns) {
        for (const column of names) {
          const name = `${table}.${column}`;
          const row = actual.get(name);
          if (!row) throw new Error(`Remove absent or duplicate column ${name} from ${mapPath}`);
          actual.delete(name);
          if (row.sampleable) {
            expect(statistics, `Give ${name} a statistics word in ${mapPath}: off or sampled with a reason`).toBeDefined();
            expect(reason.trim(), `Explain the statistics decision for ${name} in ${mapPath}`).not.toBe("");
          }
          if (statistics === "off") {
            expect(row.target, `Disable statistics for ${name} in a migration per ${mapPath}`).toBe(0);
          }
        }
      }
    }
    expect([...actual.keys()].sort(), `Add the missing columns to ${mapPath}`).toEqual([]);
  }

  async function checkForeignKeys(db: Queryable) {
    const { rows } = await db.query<{ name: string; link: string }>(`
      SELECT src.relname || '.' || f.conname AS name,
        string_agg(a.attname, ', ' ORDER BY k.position) || ' → ' || dst.relname || '(' ||
        string_agg(b.attname, ', ' ORDER BY k.position) || ')' AS link
      FROM pg_constraint f JOIN pg_class src ON src.oid = f.conrelid
      JOIN pg_class dst ON dst.oid = f.confrelid
      JOIN pg_namespace n ON n.oid = src.relnamespace
      CROSS JOIN LATERAL unnest(f.conkey, f.confkey) WITH ORDINALITY AS k(source, target, position)
      JOIN pg_attribute a ON a.attrelid = src.oid AND a.attnum = k.source
      JOIN pg_attribute b ON b.attrelid = dst.oid AND b.attnum = k.target
      WHERE f.contype = 'f' AND n.nspname = current_schema()
      GROUP BY src.relname, f.conname, dst.relname
    `);
    const actual = new Map(rows.map(({ name, link }) => [name, link]));
    for (const [table, entry] of Object.entries(eraseMap)) {
      for (const [key, [link]] of Object.entries(entry.foreignKeys ?? {})) {
        const name = `${table}.${key}`;
        expect(actual.get(name), `Correct or remove foreign key ${name} in ${mapPath}`).toBe(link);
        actual.delete(name);
      }
    }
    expect(Object.fromEntries(actual), `Add the missing foreign keys to ${mapPath}`).toEqual({});
  }

  async function checkExpressions(db: Queryable) {
    const { rows } = await db.query<{ name: string; target: number }>(`
      SELECT t.relname || '.' || i.relname || '.' || k.position AS name, a.attstattarget AS target
      FROM pg_index x JOIN pg_class t ON t.oid = x.indrelid JOIN pg_class i ON i.oid = x.indexrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      CROSS JOIN LATERAL unnest(x.indkey) WITH ORDINALITY AS k(column_number, position)
      JOIN pg_attribute a ON a.attrelid = i.oid AND a.attnum = k.position
      WHERE n.nspname = current_schema() AND k.column_number = 0
    `);
    const actual = new Map(rows.map(({ name, target }) => [name, target]));
    for (const [table, entry] of Object.entries(eraseMap)) {
      for (const [expression, [statistics, reason]] of Object.entries(entry.expressions ?? {})) {
        const name = `${table}.${expression}`;
        expect(actual.has(name), `Correct or remove absent index expression ${name} in ${mapPath}`).toBe(true);
        expect(reason.trim(), `Explain the statistics decision for ${name} in ${mapPath}`).not.toBe("");
        if (statistics === "off") {
          expect(actual.get(name), `Disable statistics for index expression ${name} in a migration`).toBe(0);
        }
        actual.delete(name);
      }
    }
    expect([...actual.keys()].sort(), `Add statistics words for the missing index expressions to ${mapPath}`).toEqual([]);
  }

  it("names exactly the migrated tables", () => checkTables(suite.pool));
  it("names exactly the migrated columns and prevents sensitive text samples", () => checkColumns(suite.pool));
  it("names exactly the migrated foreign keys and their ordered links", () => checkForeignKeys(suite.pool));
  it("names exactly the migrated index expressions and checks their statistics", () => checkExpressions(suite.pool));

  async function withoutStatisticsWord(db: PoolClient) {
    const accounts = eraseMap.accounts!;
    await checkColumns(db, { ...eraseMap, accounts: {
      ...accounts, columns: [...accounts.columns, [["fault_column"], "emptied", "Personal data."]],
    } });
  }

  const faults: readonly (readonly [string, string, (db: PoolClient) => Promise<void>, RegExp])[] = [
    ["materialized view", "CREATE MATERIALIZED VIEW fault_archive AS SELECT bio FROM accounts", checkTables, /fault_archive.*extend the map/i],
    ["extended statistics", "CREATE STATISTICS fault_stats ON (lower(bio)) FROM accounts", checkTables, /fault_stats.*extend the map/i],
    ["inet", "ALTER TABLE accounts ADD COLUMN fault_column inet", withoutStatisticsWord, /accounts\.fault_column.*statistics word/],
    ["domain over jsonb", "CREATE DOMAIN fault_json AS jsonb; ALTER TABLE accounts ADD COLUMN fault_column fault_json",
      withoutStatisticsWord, /accounts\.fault_column.*statistics word/],
    ["bio sampled", "ALTER TABLE accounts ALTER COLUMN bio SET STATISTICS 100", async (db) => {
      const accounts = eraseMap.accounts!;
      await checkColumns(db, { ...eraseMap, accounts: { ...accounts, columns: accounts.columns.map((group) =>
        group[0].includes("bio") ? [["bio"], "emptied", "Private text.", "sampled"] : group) } });
    }, /accounts\.bio.*must be off/],
    ["changed expression", "DROP INDEX active_call_pair; CREATE INDEX active_call_pair ON calls (lower(caller), greatest(caller, callee))",
      checkExpressions, /active_call_pair\.1/],
    ["changed delete action", "ALTER TABLE messages DROP CONSTRAINT messages_sender_fkey, ADD CONSTRAINT messages_sender_fkey"
      + " FOREIGN KEY (sender) REFERENCES accounts(id) ON DELETE CASCADE", checkForeignKeys, /messages_sender_fkey/],
  ];
  it.each(faults)("rejects %s", async (_name, sql, guard, diagnostic) => {
    const db = await suite.pool.connect();
    try {
      await db.query("BEGIN");
      await db.query(sql);
      await expect(guard(db)).rejects.toThrow(diagnostic);
    } finally {
      try { await db.query("ROLLBACK"); } finally { db.release(); }
    }
  });
});
