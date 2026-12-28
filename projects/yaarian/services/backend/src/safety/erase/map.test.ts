import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Pool, type PoolClient } from "pg";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { migrationFiles } from "../../db.js";
import { isolatedDatabase, skipDbTests, testDatabaseName, testDatabaseUrl } from "../../test-db.js";
import { eraseMap, type SampleKind, type Statistics, type Step } from "./map.js";

const mapPath = "safety/erase/map.ts";
type Queryable = Pick<Pool, "query">;
const privateColumns = new Set([
  "accounts.handle", "accounts.bio", "accounts.install_hash", "messages.text", "reports.text", "reports.evidence_text",
  "reports.note", "reports.bio", "sessions.token_hash", "invitations.code_hash", "account_erasures.sign_in_hash", "calls.accept_session_digest",
  "files.upload_key", "files.digest", "file_bytes.bytes", "report_copies.bytes",
]);
const sampleKinds: readonly SampleKind[] = ["vocabulary", "opaque-id", "staff-code", "number-time", "external-id", "empty"];
const eraseOrder: readonly Step[] = ["closing", "receipts", "chat", "profile", "consent", "calls", "requests", "practice", "files", "final"];

function checkStatistics(name: string, statistics: Statistics | undefined, reason: string, target: number | undefined) {
  expect(statistics === "off" || (statistics?.[0] === "sampled" && sampleKinds.includes(statistics[1])),
    `Give ${name} a statistics word in ${mapPath}: off or sampled with a sampling category`).toBe(true);
  expect(reason.trim(), `Explain the statistics decision for ${name} in ${mapPath}`).not.toBe("");
  if (statistics === "off") expect(target, `Disable statistics for ${name} in a migration per ${mapPath}`).toBe(0);
}

function checkSource(text: string) {
  expect(text, "Keep SQL out of the erasure map").not.toMatch(/\b(?:SELECT|UPDATE|DELETE|INSERT|WHERE)\b/);
  const source = ts.createSourceFile(mapPath, text, ts.ScriptTarget.Latest);
  function check(node: ts.Node): void {
    if (ts.isStringLiteral(node) && new Set(node.text.toLowerCase().match(/\b(?:removed_at|closed_at|asked_at|barred_at)\b/g)).size > 1) {
      throw new Error("Keep the end condition out of the erasure map");
    }
    if (ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node) || ts.isImportTypeNode(node)
        || ts.isFunctionLike(node) || ts.isCallExpression(node) || ts.isNewExpression(node)
        || ts.isTemplateExpression(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      throw new Error(`Keep ${ts.SyntaxKind[node.kind]} out of the erasure map`);
    }
    ts.forEachChild(node, check);
  }
  check(source);
  function literal(node: ts.Expression): boolean {
    if (ts.isObjectLiteralExpression(node)) return node.properties.every((property) => ts.isPropertyAssignment(property)
      && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) && literal(property.initializer));
    if (ts.isArrayLiteralExpression(node)) return node.elements.every(literal);
    return ts.isStringLiteral(node) || ts.isNumericLiteral(node) || (ts.isIdentifier(node) && node.text === "undefined")
      || [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword].includes(node.kind);
  }
  const [statement, ...other] = source.statements.filter((node) => !ts.isTypeAliasDeclaration(node));
  const declaration = statement && ts.isVariableStatement(statement) && statement.declarationList.declarations.length === 1
    && (statement.declarationList.flags & ts.NodeFlags.Const) !== 0
    && statement.modifiers?.length === 1 && statement.modifiers[0]?.kind === ts.SyntaxKind.ExportKeyword
    && statement.declarationList.declarations[0];
  expect(Boolean(!other.length && declaration && ts.isIdentifier(declaration.name) && declaration.name.text === "eraseMap"
    && declaration.initializer && ts.isObjectLiteralExpression(declaration.initializer) && literal(declaration.initializer)),
  "Export only literal eraseMap data and its types").toBe(true);
}

it("keeps the erasure map as plain data", async () => checkSource(await readFile(new URL("./map.ts", import.meta.url), "utf8")));

function checkSteps(map = eraseMap) {
  for (const [table, entry] of Object.entries(map)) {
    expect(entry.reason.trim(), `Give table ${table} a reason in ${mapPath}`).not.toBe("");
    for (const [key, [, , reason]] of Object.entries(entry.foreignKeys ?? {})) {
      expect(reason.trim(), `Give foreign key ${table}.${key} a reason in ${mapPath}`).not.toBe("");
    }
    if (entry.disposition === "goes") {
      expect(entry.emptiedBy, `Give table ${table} an erasure step in ${mapPath}`).not.toBeNull();
    }
    for (const [names, disposition, reason, , step] of entry.columns) {
      expect(reason.trim(), `Give ${table}.${names.join(", ")} a reason in ${mapPath}`).not.toBe("");
      if (entry.disposition === "goes") {
        const earlier = step ? eraseOrder.indexOf(step) : -1;
        const removal = entry.emptiedBy ? eraseOrder.indexOf(entry.emptiedBy) : -1;
        expect(disposition === "goes" || ((disposition === "emptied" || disposition === "reset") && earlier >= 0 && earlier < removal),
          `${table}.${names.join(", ")} in a table that goes must go or be cleared in an earlier step`).toBe(true);
      }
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

type Migration = readonly [file: string, sql: string];

// The guard's own database: nothing is committed there, so IF NOT EXISTS and OR REPLACE always make their object.
function guardDatabaseName(test = testDatabaseName()) {
  const name = test.replace(/_test$/, "_guard_test");
  // PostgreSQL would cut a longer name, and two runs would then meet.
  if (name.length > 63) throw new Error(`Guard database name ${name} is longer than 63 characters: shorten YAARIAN_TEST_DATABASE`);
  return name;
}

async function outsideObjects(db: Queryable, own: string) {
  const { rows } = await db.query<{ name: string }>(`
    SELECT nspname AS name FROM pg_namespace
      WHERE nspname NOT IN ($1, 'public', 'information_schema') AND nspname !~ '^pg_'
    UNION ALL
    SELECT n.nspname || '.' || c.relname FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname NOT IN ($1, 'pg_catalog', 'information_schema') AND n.nspname !~ '^pg_toast'
        AND c.relkind IN ('r','p','m','f','v','S','i','I')
    ORDER BY name
  `, [own]);
  return rows.map(({ name }) => name);
}

// One guard at a time in a database: what a migration commits can be seen until it is dropped again.
async function alone<T>(pool: Pool, run: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query("SELECT pg_advisory_lock(786195052)");
    return await run(db);
  } finally { db.release(true); }
}

async function checkMigrationScope(pool: Pool, migrations: readonly Migration[]) {
  const schema = `guard_${randomUUID().replaceAll("-", "")}`;
  await alone(pool, async (db) => {
    const transaction = async () => (await db.query<{ id: string }>("SELECT pg_current_xact_id()::text AS id")).rows[0]!.id;
    try {
      await db.query("BEGIN");
      const found = await outsideObjects(db, "");
      if (found.length) {
        const database = (await db.query<{ name: string }>("SELECT current_database() AS name")).rows[0]!.name;
        const rest = found.length > 5 ? ` and ${found.length - 5} more` : "";
        throw new Error(`Database ${database} is not empty: it holds ${found.slice(0, 5).join(", ")}${rest}. `
          + "It belongs to the guard alone and may be dropped; it is then made again.");
      }
      await db.query(`CREATE SCHEMA ${schema}`);
      await db.query("SELECT set_config('search_path', $1, true)", [schema]);
      const started = await transaction();
      for (const [file, sql] of migrations) {
        try {
          await db.query(sql);
        } catch (error) {
          throw new Error(`${file} (the guard runs all migrations in one transaction): ${(error as Error).message}`, { cause: error });
        }
        if (await transaction() !== started) throw new Error(`${file}: a migration must not commit or roll back`);
      }
      const made = await outsideObjects(db, schema);
      expect(made, `Extend the map for migration objects outside the test schema: ${made.join(", ")}`).toEqual([]);
      const path = await db.query<{ search_path: string }>("SHOW search_path");
      expect(path.rows[0]?.search_path, "Migrations must leave search_path set to the test schema").toBe(schema);
    } finally {
      await db.query("ROLLBACK");
      // Finds something only if a migration committed.
      await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    }
  });
}

describe.skipIf(skipDbTests)("migration schema isolation", () => {
  let pool: Pool;
  let shared: Pool; // the ordinary test database, where other suites commit
  let migrations: Migration[];
  const outside = `guard_fault_${randomUUID().replaceAll("-", "")}`;
  const after = (sql: string) => [...migrations, ["900_fault.sql", sql] as const];
  beforeAll(async () => {
    pool = new Pool({ connectionString: (await testDatabaseUrl(guardDatabaseName())).href, max: 2 });
    shared = new Pool({ connectionString: (await testDatabaseUrl()).href, max: 2 });
    const directory = new URL("../../../migrations/", import.meta.url);
    migrations = await Promise.all((await migrationFiles(directory))
      .map(async (file) => [file, await readFile(new URL(file, directory), "utf8")] as const));
  });
  afterAll(async () => { await pool?.end(); await shared?.end(); });
  it("keeps migrations inside the active schema", () => checkMigrationScope(pool, migrations));
  it.each([
    ["CREATE TABLE IF NOT EXISTS", "CREATE TABLE IF NOT EXISTS public.guard_fault (id int)", "TABLE public.guard_fault"],
    ["CREATE SCHEMA IF NOT EXISTS", "CREATE SCHEMA IF NOT EXISTS guard_fault", "SCHEMA guard_fault"],
    ["CREATE OR REPLACE VIEW", "CREATE OR REPLACE VIEW public.guard_fault AS SELECT 1 AS id", "VIEW public.guard_fault"],
  ])("rejects %s although another suite has saved the object", async (_label, text, object) => {
    const sql = text.replaceAll("guard_fault", outside);
    await shared.query(sql);
    try {
      await expect(checkMigrationScope(pool, after(sql))).rejects.toThrow(new RegExp(`Extend the map.*${outside}`));
    } finally {
      await shared.query(`DROP ${object.replaceAll("guard_fault", outside)}`);
    }
  });
  it("refuses a database that is not empty, naming five objects", async () => {
    await shared.query([`CREATE SCHEMA ${outside}`, ...[1, 2, 3, 4, 5, 6].map((i) => `CREATE TABLE ${outside}.t${i} ()`)].join("; "));
    try {
      await expect(checkMigrationScope(shared, migrations)).rejects.toThrow(new RegExp(
        `^Database ${testDatabaseName()} is not empty: it holds ([^ ]+, ){4}[^ ]+ and \\d+ more\\. It belongs to the guard alone`));
    } finally { await shared.query(`DROP SCHEMA ${outside} CASCADE`); }
  });
  it("names the file of a migration that fails", () => expect(checkMigrationScope(pool, after("SELECT 1/0")))
    .rejects.toThrow(/^900_fault\.sql \(the guard runs all migrations in one transaction\): division by zero/));
  it.each([
    ["SELECT INTO", "SELECT 1 AS id INTO public.guard_fault"],
    ["nested comment", "/* outer /* inner */ not a string ' */ SELECT 1 AS id INTO public.guard_fault"],
    ["dynamic name", "DO $$ BEGIN EXECUTE format('CREATE %s public.%I (id int)', 'TABLE', 'guard_fault'); END $$"],
    ["subtransaction", "DO $$ BEGIN EXECUTE format('CREATE %s public.%I (id int)', 'TABLE', 'guard_fault'); EXCEPTION WHEN OTHERS THEN RAISE; END $$"],
    ["extra schema", "CREATE SCHEMA guard_fault"],
    ["search path", "SET search_path TO public; CREATE TABLE guard_fault (id int)"],
    ["only search path", "SET search_path TO public"],
    ["a view", "CREATE VIEW public.guard_fault AS SELECT 1 AS id"],
    ["a partitioned table", "CREATE TABLE public.guard_fault (id int) PARTITION BY RANGE (id)"],
    ["a temporary table that stays", "CREATE TEMP TABLE guard_fault (id int)"],
    ["a temporary table dropped on commit", "CREATE TEMP TABLE guard_fault (id int) ON COMMIT DROP"],
  ])("rejects %s and leaves no object behind", async (_label, sql) => {
    const diagnostic = sql.includes("guard_fault") ? outside : "search_path";
    await expect(checkMigrationScope(pool, after(sql.replaceAll("guard_fault", outside)))).rejects.toThrow(diagnostic);
    expect((await pool.query("SELECT to_regnamespace($1) AS schema, to_regclass('public.' || $1) AS relation", [outside])).rows)
      .toEqual([{ schema: null, relation: null }]);
  });
  it.each([
    "COMMENT ON TABLE accounts IS 'CREATE SCHEMA harmless'",
    "CREATE FUNCTION guard_helper() RETURNS int LANGUAGE SQL SET search_path TO pg_catalog AS $$ SELECT 1 $$",
    "CREATE TEMP TABLE todo (id int); DROP TABLE todo",
  ])("allows harmless migration text: %s", (sql) => checkMigrationScope(pool, after(sql)));
  it("stops at a migration that commits, and drops its own schema", async () => {
    // Without the real migrations: the COMMIT here would also save whatever they had made outside the guard's schema.
    await expect(checkMigrationScope(pool, [
      ["900_commit.sql", "BEGIN; CREATE TABLE IF NOT EXISTS t052_commit (id int); COMMIT;"],
      ["901_next.sql", `CREATE TABLE ${outside}_next (id int)`]])).rejects.toThrow(/^900_commit\.sql: a migration must not commit/);
    expect(await alone(pool, (db) => outsideObjects(db, ""))).toEqual([]);
  });
});

it("names the guard's database, and refuses a name that PostgreSQL would cut", () => {
  expect(guardDatabaseName("yaarian_t009_test")).toBe("yaarian_t009_guard_test");
  expect(guardDatabaseName(`yaarian_${"a".repeat(44)}_test`)).toHaveLength(63);
  expect(() => guardDatabaseName(`yaarian_${"a".repeat(45)}_test`)).toThrow("longer than 63 characters");
});

it.each([
  ["table", { reason: " " }, "Give table messages a reason"],
  ["foreign key", { foreignKeys: { messages_sender_fkey: ["sender → accounts(id)", "goes", " "] as const } },
    "Give foreign key messages.messages_sender_fkey a reason"],
])("rejects a blank %s reason", (_label, entry, diagnostic) => {
  expect(() => checkSteps({ ...eraseMap, messages: { ...eraseMap.messages!, ...entry } })).toThrow(diagnostic);
});

it.each([
  ["a blank reason", [[["sent_at"], "goes", " "]]],
  ["a later clearing step", [[["text"], "emptied", "Too late.", "off", "final"]]],
] as const)("rejects %s on a disappearing table's column", (_label, columns) => {
  expect(() => checkSteps({ ...eraseMap, messages: { ...eraseMap.messages!, columns } })).toThrow(/reason|earlier step/);
});

describe.skipIf(skipDbTests)("erase map against fresh migrations", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { suite = await isolatedDatabase(); });
  afterAll(async () => { await suite?.close(); });

  async function checkTables(db: Queryable) {
    const unsupported = await db.query<{ name: string }>(`
      SELECT relname AS name FROM pg_class WHERE relnamespace = current_schema()::regnamespace
        AND relkind NOT IN ('r', 'p', 'v', 'S', 'i', 'I')
      UNION ALL SELECT s.stxname FROM pg_statistic_ext s JOIN pg_class c ON c.oid = s.stxrelid
        WHERE current_schema()::regnamespace IN (s.stxnamespace, c.relnamespace)
    `);
    for (const { name } of unsupported.rows) throw new Error(`${name}: extend the map first for this schema object`);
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
      SELECT c.relname || '.' || a.attname AS name, a.attstattarget AS target,
             a.atttypid NOT IN ('bool'::regtype, 'int2'::regtype, 'int4'::regtype, 'int8'::regtype,
                               'date'::regtype, 'timestamp'::regtype, 'timestamptz'::regtype) AS sampleable
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p')
        AND a.attnum > 0 AND NOT a.attisdropped
    `);
    const actual = new Map(rows.map((row) => [row.name, row]));
    for (const name of privateColumns) {
      expect(actual.has(name), `Protected column ${name} is missing. Carry its statistics protection over to the new name.`).toBe(true);
    }
    for (const [table, entry] of Object.entries(map)) {
      for (const [names, , reason, statistics] of entry.columns) {
        for (const column of names) {
          const name = `${table}.${column}`;
          const row = actual.get(name);
          if (!row) throw new Error(`Remove absent or duplicate column ${name} from ${mapPath}`);
          actual.delete(name);
          if (privateColumns.has(name)) expect(statistics, `${name} statistics must be off`).toBe("off");
          if (row.sampleable || statistics !== undefined) checkStatistics(name, statistics, reason, row.target);
        }
      }
    }
    expect([...actual.keys()].sort(), `Add the missing columns to ${mapPath}`).toEqual([]);
  }

  async function checkForeignKeys(db: Queryable) {
    const { rows } = await db.query<{ name: string; link: string; action: string }>(`
      SELECT src.relname || '.' || f.conname AS name,
        string_agg(a.attname, ', ' ORDER BY k.position) || ' → ' || dst.relname || '(' ||
        string_agg(b.attname, ', ' ORDER BY k.position) || ')' AS link,
        CASE f.confdeltype WHEN 'a' THEN 'no action' WHEN 'r' THEN 'restrict' WHEN 'c' THEN 'cascade'
          WHEN 'n' THEN 'set null' WHEN 'd' THEN 'set default' END AS action
      FROM pg_constraint f JOIN pg_class src ON src.oid = f.conrelid
      JOIN pg_class dst ON dst.oid = f.confrelid
      JOIN pg_namespace n ON n.oid = src.relnamespace
      CROSS JOIN LATERAL unnest(f.conkey, f.confkey) WITH ORDINALITY AS k(source, target, position)
      JOIN pg_attribute a ON a.attrelid = src.oid AND a.attnum = k.source
      JOIN pg_attribute b ON b.attrelid = dst.oid AND b.attnum = k.target
      WHERE f.contype = 'f' AND n.nspname = current_schema()
      GROUP BY src.relname, f.conname, dst.relname, f.confdeltype
    `);
    const actual = new Map(rows.map(({ name, link, action }) => [name, { link, action }]));
    for (const [table, entry] of Object.entries(eraseMap)) {
      for (const [key, [link, , , action = "no action"]] of Object.entries(entry.foreignKeys ?? {})) {
        const name = `${table}.${key}`;
        expect(actual.get(name), `Correct or remove foreign key ${name} in ${mapPath}`).toEqual({ link, action });
        actual.delete(name);
      }
    }
    expect(Object.fromEntries(actual), `Add the missing foreign keys to ${mapPath}`).toEqual({});
  }

  async function checkExpressions(db: Queryable) {
    const { rows } = await db.query<{ name: string; target: number; expression: string }>(`
      SELECT t.relname || '.' || i.relname || '.' || k.position AS name, a.attstattarget AS target,
             pg_get_indexdef(i.oid, k.position::int, false) AS expression
      FROM pg_index x JOIN pg_class t ON t.oid = x.indrelid JOIN pg_class i ON i.oid = x.indexrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      CROSS JOIN LATERAL unnest(x.indkey) WITH ORDINALITY AS k(column_number, position)
      JOIN pg_attribute a ON a.attrelid = i.oid AND a.attnum = k.position
      WHERE n.nspname = current_schema() AND k.column_number = 0
    `);
    const actual = new Map(rows.map((row) => [row.name, row]));
    expect(eraseMap.accounts?.expressions?.["accounts_handle.1"]?.[0], "lower(handle) statistics must be off").toBe("off");
    for (const [table, entry] of Object.entries(eraseMap)) {
      for (const [slot, [statistics, reason, expression]] of Object.entries(entry.expressions ?? {})) {
        const name = `${table}.${slot}`;
        expect(actual.has(name), `Correct or remove absent index expression ${name} in ${mapPath}`).toBe(true);
        expect(actual.get(name)?.expression, `Review the changed expression ${name} in ${mapPath}`).toBe(expression);
        checkStatistics(name, statistics, reason, actual.get(name)?.target);
        actual.delete(name);
      }
    }
    expect([...actual.keys()].sort(), `Add statistics words for the missing index expressions to ${mapPath}`).toEqual([]);
  }

  it("names exactly the migrated tables", () => checkTables(suite.pool));
  it("names exactly the migrated columns and prevents sensitive text samples", () => checkColumns(suite.pool));
  it("names exactly the migrated foreign keys and their ordered links", () => checkForeignKeys(suite.pool));
  it("names exactly the migrated index expressions and checks their statistics", () => checkExpressions(suite.pool));
  it("checks the friend request erasure index across all statuses", async () => {
    const { rows } = await suite.pool.query(`SELECT indexname, split_part(indexdef, ' USING ', 2) AS definition
      FROM pg_indexes WHERE schemaname = current_schema() AND tablename = 'friend_requests'
      AND indexname = 'friend_requests_erase_order'`);
    expect(Object.fromEntries(rows.map(({ indexname, definition }) => [indexname, definition])))
      .toEqual(eraseMap.friend_requests?.indexes);
  });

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
        group[0].includes("bio") ? [["bio"], "emptied", "Private text.", ["sampled", "vocabulary"]] : group) } });
    }, /accounts\.bio.*must be off/],
    ["changed expression", "DROP INDEX active_call_pair; CREATE INDEX active_call_pair ON calls (lower(caller), greatest(caller, callee))",
      checkExpressions, /active_call_pair\.1/],
    ["changed delete action", "ALTER TABLE messages DROP CONSTRAINT messages_sender_fkey, ADD CONSTRAINT messages_sender_fkey"
      + " FOREIGN KEY (sender) REFERENCES accounts(id) ON DELETE CASCADE", checkForeignKeys, /messages_sender_fkey/],
    ["renamed protected column", "ALTER TABLE accounts RENAME COLUMN handle TO fault_handle", async (db) => {
      const accounts = eraseMap.accounts!;
      await checkColumns(db, { ...eraseMap, accounts: { ...accounts, columns: accounts.columns.map((group) =>
        group[0].includes("handle") ? [["fault_handle"], "stays", group[2], "off"] : group) } });
    }, /accounts\.handle.*carry.*protection/i],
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
