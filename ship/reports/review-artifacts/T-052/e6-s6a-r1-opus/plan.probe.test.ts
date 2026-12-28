// T-052 S6a, fresh Opus (O), round 1: 046 of S3 before and after 047; the plans of the count with small tables, with statistics
// taken while the tables were empty, with a generic plan, and after ANALYZE; the real step measured once at 1x.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool, PoolClient } from "pg";
import { migrate } from "@src/db.ts";
import { eraseBarePairStep, finishAccountStep } from "@src/safety/erase/last-step.ts";
import { isolatedDatabase } from "@src/test-db.ts";

const say = (text: string) => process.stdout.write(`${text}\n`);
const HERE = new URL(".", import.meta.url).pathname;
const S3 = "e13a4d430c691c2344f47c76db593d96b5b54cc6:projects/yaarian/services/backend/migrations/046_request_expiry.sql";

describe("S6a: migration 047 and the plans", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  const sql = async <T = Record<string, unknown>>(text: string, values: unknown[] = []) => (await suite.pool.query(text, values)).rows as T[];
  beforeAll(async () => { suite = await isolatedDatabase(); }, 60_000);
  afterAll(async () => { await suite?.close(); }, 120_000);

  it("046 is applied after 047, and each stands without the other", async () => {
    const source = new URL("../../projects/yaarian/services/backend/migrations/", import.meta.url);
    const both = `${HERE}migrations-both`;
    if (!existsSync(both)) mkdirSync(both);
    for (const file of readdirSync(source)) copyFileSync(new URL(file, source), `${both}/${file}`);
    writeFileSync(`${both}/046_request_expiry.sql`, execFileSync("git", ["show", S3], { cwd: HERE }));
    const files = () => sql<{ filename: string }>("SELECT filename FROM schema_migrations ORDER BY filename");
    const last = async () => (await files()).slice(-3).map((row) => row.filename);
    say(`before: ${(await last()).join(", ")}`);
    await migrate(suite.pool, pathToFileURL(`${both}/`)); // a database that has 047 and now meets 046
    say(`after: ${(await last()).join(", ")}`);
    await migrate(suite.pool, pathToFileURL(`${both}/`));
    const indexes = (schema: string) => sql(`SELECT tablename, indexname, replace(indexdef, schemaname || '.', '') AS def FROM pg_indexes
      WHERE schemaname = ${schema} ORDER BY 1, 2`);
    const late = await indexes("current_schema()");
    // The same files in their own order, in a schema of its own.
    const { Pool: Made } = await import("pg");
    await sql("DROP SCHEMA IF EXISTS s6ao_in_order CASCADE"); await sql("CREATE SCHEMA s6ao_in_order");
    const url = new URL(suite.config.DATABASE_URL); url.searchParams.set("options", "-c search_path=s6ao_in_order");
    const pool = new Made({ connectionString: url.href });
    try {
      await migrate(pool, pathToFileURL(`${both}/`));
      expect(late).toEqual(await indexes("'s6ao_in_order'"));
    } finally { await pool.end(); await sql("DROP SCHEMA s6ao_in_order CASCADE"); }
  });

  // The statements as the steps send them.
  async function statement(at: RegExp, run: (pool: Pool) => Promise<unknown>) {
    let found: [string, unknown[]] | undefined;
    const pool = Object.create(suite.pool, { connect: { value: () => suite.pool.connect().then((db) => Object.create(db, {
      release: { value: (error?: Error) => db.release(error) },
      query: { writable: true, value: (...args: [string | { text: string; values?: unknown[] }, unknown[]?]) => {
        const text = typeof args[0] === "string" ? args[0] : args[0].text;
        if (at.test(text)) found = [text, args[1] ?? (typeof args[0] === "string" ? [] : args[0].values ?? [])];
        return db.query(...args as [string]);
      } } })) } }) as Pool;
    await run(pool);
    return found!;
  }
  interface Node { "Node Type": string; "Relation Name"?: string; "Index Name"?: string; "Actual Rows"?: number; "Rows Removed by Filter"?: number; "Actual Loops"?: number; Plans?: Node[] }
  const scans = (node: Node): string[] => [...(node["Relation Name"] ?? node["Index Name"] ? [`${node["Node Type"].replace(" Scan", "")} ${node["Relation Name"] ?? ""}${node["Index Name"] ? `(${node["Index Name"]})` : ""}`] : []), ...(node.Plans ?? []).flatMap(scans)];
  async function explain(what: string, [text, values]: [string, unknown[]], prepare: (db: PoolClient) => Promise<unknown> = async () => undefined, generic = false) {
    const db = await suite.pool.connect();
    try {
      await db.query("BEGIN"); await prepare(db);
      let rows;
      if (generic) {
        await db.query("SET LOCAL plan_cache_mode = force_generic_plan");
        await db.query(`PREPARE s6ao (text) AS ${text}`);
        rows = (await db.query(`EXPLAIN (ANALYZE, FORMAT JSON) EXECUTE s6ao ('${String(values[0])}')`)).rows;
        await db.query("DEALLOCATE s6ao");
      } else rows = (await db.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${text}`, values)).rows;
      if (!rows[0]?.["QUERY PLAN"]) throw new Error(`no plan: ${JSON.stringify(rows).slice(0, 300)} for ${text.slice(0, 80)}`);
      const [plan] = rows[0]["QUERY PLAN"] as [{ Plan: Node; "Planning Time": number; "Execution Time": number }];
      const slow = (node: Node & Record<string, unknown>): string[] => [
        ...(Number(node["Actual Total Time"]) * Number(node["Actual Loops"]) > 1 && !node.Plans?.length ? [`${node["Node Type"]} ${node["Relation Name"]} ${node["Index Name"] ?? ""} cond=${node["Index Cond"] ?? "none"} filter=${node["Filter"] ?? "none"} rows=${node["Actual Rows"]} removed=${node["Rows Removed by Filter"] ?? 0} heap=${node["Heap Fetches"] ?? "-"} ${node["Actual Total Time"]} ms, subplan ${node["Subplan Name"] ?? "-"}`] : []),
        ...((node.Plans ?? []) as Array<Node & Record<string, unknown>>).flatMap(slow)];
      for (const line of slow(plan.Plan as Node & Record<string, unknown>)) say(`   slow: ${line}`);
      const all = scans(plan.Plan);
      say(`${what}: planning ${plan["Planning Time"].toFixed(1)} ms, execution ${plan["Execution Time"].toFixed(1)} ms`);
      say(`   whole reads: ${all.filter((line) => line.startsWith("Seq")).join(", ") || "none"}`);
      return all;
    } finally { await db.query("ROLLBACK"); db.release(); }
  }
  const BIG = ["messages", "calls", "call_participants", "consents", "consent_owners"];
  const whole = (all: string[]) => BIG.filter((table) => all.some((line) => line === `Seq ${table}`));

  it("reads none of the large tables whole, also with statistics taken while they were empty and with a generic plan", { timeout: 900_000 }, async () => {
    const accounts = `INSERT INTO accounts (id, handle, terms_version, declared_adult) SELECT 'acct_' || lpad(n::text, 24, '0'), 'p' || n, '2026-12-16', true FROM generate_series($1::int, $2::int) n`;
    await sql(accounts, [1, 50]);
    const id = (n: number) => `acct_${String(n).padStart(24, "0")}`;
    const D = id(1);
    // D: closed and with an erased profile; nothing of theirs is left.
    await sql("UPDATE accounts SET status = 'closed', closed_at = now() - interval '700 hours', line_id = gen_random_uuid() WHERE id = $1", [D]);
    await sql(`UPDATE accounts SET profile_erased_at = now(), terms_version = NULL, client_version = NULL, declared_adult = false, receive_calls = false,
      interests = '{}', languages = '{}', bio = '', practice_requests = false, profile_set = false, call_settings_revision = 1 WHERE id = $1`, [D]);
    const reset = () => sql("UPDATE accounts SET erased_at = NULL WHERE id = $1", [D]);
    const count = await statement(/SET erased_at/, async (pool) => expect(await finishAccountStep(pool, D)).toBe("erased"));
    await reset();
    await sql("INSERT INTO friendships (id, account_a, account_b, since) SELECT 'fshp_small' || n, $1, 'acct_' || lpad(n::text, 24, '0'), now() FROM generate_series(2, 12) n", [id(1)]);
    const bare = await statement(/DELETE FROM friendships/, async (pool) => expect(await eraseBarePairStep(pool, "fshp_small2")).toBe("waits"));
    await sql("DELETE FROM pair_notice"); await sql("DELETE FROM consent_owners"); await sql("DELETE FROM friendships");
    for (const table of ["accounts", "friendships", "consent_ops", "consent_writers", ...BIG]) {
      await sql(`ALTER TABLE ${table} SET (autovacuum_enabled = false)`); await sql(`ANALYZE ${table}`);
    }
    await explain("small tables, finish", count);
    const started = Date.now();
    // A connection without the limits of the app's pool.
    const { Client } = await import("pg");
    const loader = new Client({ connectionString: suite.config.DATABASE_URL });
    await loader.connect();
    const load = async (text: string, values: unknown[] = []) => { await loader.query(text, values); };
    await load(accounts, [51, 20_050]);
    await load(`INSERT INTO friendships (id, account_a, account_b, since) SELECT 'fshp_' || k || '_' || n, 'acct_' || lpad(n::text, 24, '0'), 'acct_' || lpad((n + k)::text, 24, '0'), now()
      FROM generate_series(51, ${process.env.SMALL ? 3384 : 16716}) n, generate_series(1, 3) k`);
    await load(`INSERT INTO messages SELECT 'msg_' || row_number() OVER (), f.id, CASE WHEN i % 2 = 0 THEN f.account_a ELSE f.account_b END, 'hello there', now()
      FROM friendships f, generate_series(1, 10) i`);
    await load("INSERT INTO consents SELECT id, account_a FROM friendships UNION ALL SELECT id, account_b FROM friendships");
    await load(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) SELECT 'call_' || f.id || '_' || i, f.id, f.account_a, f.account_b, 'declined', now(), now()
      FROM friendships f, generate_series(1, 2) i`);
    await load("INSERT INTO call_participants SELECT id, caller, 'cp_a' || id FROM calls UNION ALL SELECT id, callee, 'cp_b' || id FROM calls");
    await loader.end();
    say(`loaded in ${Date.now() - started} ms: ${JSON.stringify(await sql(`SELECT (SELECT count(*) FROM messages) AS messages, (SELECT count(*) FROM calls) AS calls,
      (SELECT count(*) FROM call_participants) AS participants, (SELECT count(*) FROM friendships) AS friendships, (SELECT count(*) FROM consent_owners) AS owners`))}`);
    const pairOf = (await sql<{ id: string }>("SELECT id FROM friendships ORDER BY id LIMIT 1"))[0]!.id;
    const pairBare: [string, unknown[]] = [bare[0], [pairOf]];
    const bad: string[] = [];
    const check = async (what: string, ...args: [[string, unknown[]], ((db: PoolClient) => Promise<unknown>)?, boolean?]) => {
      const read = whole(await explain(what, ...args));
      if (read.length) bad.push(`${what}: ${read.join(", ")}`);
    };
    await check("statistics of empty tables, finish", count);
    await check("statistics of empty tables, finish, generic plan", count, undefined, true);
    await check("statistics of empty tables, bare", pairBare);
    const real = async (what: string) => {
      const took: string[] = [];
      for (let i = 0; i < 4; i++) { await reset(); const from = performance.now(); expect(await finishAccountStep(suite.pool, D)).toBe("erased"); took.push((performance.now() - from).toFixed(0)); }
      say(`${what}: the real step took ${took.join(", ")} ms`);
      await reset();
    };
    await real("statistics of empty tables");
    for (const table of ["accounts", "friendships", ...BIG]) await sql(`ANALYZE ${table}`);
    await check("after ANALYZE, finish", count);
    await check("after ANALYZE, finish, generic plan", count, undefined, true);
    await check("after ANALYZE, bare", pairBare);
    await check("after ANALYZE, bare, generic plan", pairBare, undefined, true);
    await real("after ANALYZE");
    // What 047 is for: the same without its six, in a transaction that is rolled back.
    await explain("without the six of 047", count, async (db) => {
      for (const name of ["messages_by_sender", "calls_by_caller", "calls_by_callee", "call_participants_by_account", "consents_by_account", "consent_owners_by_account"]) await db.query(`DROP INDEX ${name}`);
    });
    expect(bad).toEqual([]);
  });
});
