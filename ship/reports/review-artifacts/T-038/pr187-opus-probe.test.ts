// PR #187 (T-038) Opus round 1 probes. Copy under services/backend/src and run this file alone with Vitest.
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findNoticePairs } from "./consent/notice.js";
import { migrate, one, transact } from "./db.js";
import { isolatedDatabase } from "./test-db.js";

const REAL = new URL("../migrations/", import.meta.url);
const SCRATCH = new URL("../../../../../data/pr187-probe/", import.meta.url);
const T = 60_000;
const files = (await readdir(REAL)).sort();

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let owner: Pool;
let base: URL;
const pools: Pool[] = [];
const schemas: string[] = [];
beforeAll(async () => {
  suite = await isolatedDatabase();
  base = new URL(suite.config.DATABASE_URL);
  base.searchParams.delete("options");
  owner = new Pool({ connectionString: base.href });
}, T);
afterAll(async () => {
  await Promise.all(pools.map((p) => p.end()));
  for (const s of schemas) await owner.query(`DROP SCHEMA ${s} CASCADE`);
  await owner.end();
  await suite.close();
}, T);

async function db() {
  const schema = `migration_${randomUUID().replaceAll("-", "")}`;
  await owner.query(`CREATE SCHEMA ${schema}`);
  schemas.push(schema);
  const server = (max = 10) => {
    const pool = new Pool({ connectionString: base.href, options: `-c search_path=${schema}`, application_name: schema, max });
    pools.push(pool);
    return pool;
  };
  return { schema, server, pool: server() };
}
async function folder(content: Record<string, string>): Promise<URL> {
  await mkdir(SCRATCH, { recursive: true });
  const url = pathToFileURL(`${await mkdtemp(fileURLToPath(new URL("case-", SCRATCH)))}/`);
  await Promise.all(Object.entries(content).map(([name, sql]) => writeFile(fileURLToPath(url) + name, sql)));
  return url;
}
const sql = async (name: string) => readFile(new URL(name, REAL), "utf8");
async function prefix(last: string, extra: Record<string, string> = {}): Promise<URL> {
  const content: Record<string, string> = {};
  for (const f of files.filter((f) => f.slice(0, 3) <= last)) content[f] = await sql(f);
  return folder({ ...content, ...extra });
}

// The loader of base 01562026, verbatim except for the directory parameter and a hook after each file.
async function oldMigrate(pool: Pool, directory: URL = REAL, after?: (file: string) => Promise<void>): Promise<void> {
  const names = (await readdir(directory)).filter((name) => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort();
  await transact(pool, async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(786195022)");
    await c.query("CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY)");
    for (const file of names) {
      if (await one(c, "SELECT 1 FROM schema_migrations WHERE filename = $1", [file])) continue;
      await c.query(await readFile(new URL(file, directory), "utf8"));
      await c.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
      await after?.(file);
    }
  }, { statementTimeoutMs: 60_000 });
}

// Rows of every table that a later file alters or backfills.
const SEED_001 = `
  INSERT INTO accounts (id, install_id, handle, terms_version, declared_adult, interests) VALUES
    ('acct_a', gen_random_uuid(), 'ref_a', '2026-12-16', true, '{tea}'), ('acct_b', NULL, 'ref_b', '2026-12-16', true, '{}'),
    ('acct_c', gen_random_uuid(), 'ref_c', '2026-12-16', true, '{}'), ('acct_d', NULL, 'ref_d', '2026-12-16', true, '{}');
  INSERT INTO blocks VALUES ('acct_a', 'acct_d');
  INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at) VALUES
    ('freq_1', 'acct_c', 'acct_d', 'p', 'pending', '2026-12-01', '2026-12-30');
  INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at, removed_at) VALUES
    ('fshp_ab', 'acct_a', 'acct_b', '2026-12-01', '2026-12-02', NULL), ('fshp_ac', 'acct_a', 'acct_c', '2026-12-01', NULL, NULL),
    ('fshp_bc', 'acct_b', 'acct_c', '2026-12-01', '2026-12-02', '2026-12-05'), ('fshp_bd', 'acct_b', 'acct_d', '2026-12-01', '2026-12-02', NULL);
  INSERT INTO consents VALUES ('fshp_ab', 'acct_a'), ('fshp_ab', 'acct_b'), ('fshp_ac', 'acct_a'), ('fshp_bd', 'acct_b');
  INSERT INTO messages VALUES ('msg_1', 'fshp_ab', 'acct_a', 'hi', '2026-12-01');
  INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) VALUES
    ('call_end', 'fshp_ab', 'acct_a', 'acct_b', 'ended', '2026-12-02', '2026-12-02 00:01'),
    ('call_acc', 'fshp_ab', 'acct_a', 'acct_b', 'accepted', '2026-12-03', '2026-12-03 00:01'),
    ('call_ring', 'fshp_ac', 'acct_c', 'acct_a', 'ringing', '2026-12-04', '2026-12-04 00:01');
  INSERT INTO reports (id, reporter, target, context, category, call_id, created_at, preserved, preserved_at, retain_until) VALUES
    ('rpt_1', 'acct_a', 'acct_b', 'call', 'other', 'call_end', '2026-12-02', false, NULL, '2027-01-02'),
    ('rpt_2', 'acct_a', 'acct_b', 'call', 'other', 'call_acc', '2026-12-02', true, '2026-12-02', '2028-01-02');`;
const SEED_004 = `
  UPDATE calls SET room_ready_at = '2026-12-03' WHERE id = 'call_acc';
  INSERT INTO room_cleanup (call_id, recheck_after) VALUES ('call_end', '2026-12-03'), ('call_ring', NULL);`;
const SEED_015 = `
  UPDATE friendships SET consent_write_stamp_a = 3, consent_write_stamp_b = 4, consent_confirmed_revision_a = 7,
    consent_confirmed_value_a = 5, consent_generation_a = 2, consent_generation_b = 9 WHERE id = 'fshp_ab';
  UPDATE friendships SET consent_write_stamp_a = 1 WHERE id = 'fshp_bd';
  UPDATE calls SET accept_session_digest = repeat('a', 64) WHERE id = 'call_acc';
  INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid) VALUES ('ev_1', 'room_started', 1, 'r', 's');`;
const SEEDS: Record<string, string> = { "001": SEED_001, "004": SEED_004, "015": SEED_015 };

const CLOCK = ["room_retry_at", "retry_at", "started_at", "updated_at", "received_at", "changed_at"];
async function dump(pool: Pool, schema: string) {
  const out: Record<string, unknown> = {};
  const tables = (await pool.query<{ t: string }>("SELECT tablename t FROM pg_tables WHERE schemaname = current_schema() ORDER BY 1")).rows;
  for (const { t } of tables) {
    const rows = (await pool.query<{ j: Record<string, unknown> }>(`SELECT to_jsonb(x) j FROM ${t} x`)).rows.map(({ j }) => {
      for (const k of CLOCK) if (k in j) j[k] = j[k] === null ? null : "clock";
      if (t === "room_cleanup") j.created_at = "clock";
      if (t === "accounts") delete j.install_id;
      return JSON.stringify(j, Object.keys(j).sort());
    });
    out[t] = rows.sort();
  }
  const q = async (text: string) => JSON.stringify((await pool.query(text)).rows).replaceAll(schema, "S");
  out.$constraints = await q(`SELECT conname, conrelid::regclass::text t, pg_get_constraintdef(oid) d, convalidated FROM pg_constraint
    WHERE connamespace = current_schema()::regnamespace ORDER BY 2, 1`);
  out.$indexes = await q("SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = current_schema() ORDER BY 1");
  out.$views = await q("SELECT viewname, definition FROM pg_views WHERE schemaname = current_schema() ORDER BY 1");
  out.$triggers = await q(`SELECT tgname, tgenabled, pg_get_triggerdef(t.oid) d FROM pg_trigger t JOIN pg_class c ON c.oid = tgrelid
    WHERE relnamespace = current_schema()::regnamespace AND NOT tgisinternal ORDER BY 1`);
  return out;
}

describe("pr187 probes", () => {
  // Rows go in at the seed level; then (one) everything left in ONE transaction, (stop) a new pool and a stop after EVERY file.
  it.each(["001", "004", "015"])("Q1 stop after each file from seed level %s equals one transaction, rows and catalog", async (level) => {
    const build = async (run: (d: Awaited<ReturnType<typeof db>>) => Promise<void>) => {
      const d = await db();
      const client = await d.pool.connect();
      await client.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
      for (const f of files.filter((f) => f.slice(0, 3) <= level)) {
        await client.query(await sql(f));
        await client.query("INSERT INTO schema_migrations VALUES ($1)", [f]);
        const seed = SEEDS[f.slice(0, 3)];
        if (seed) await client.query(seed);
      }
      client.release();
      await run(d);
      return dump(d.pool, d.schema);
    };
    const together = await build((d) => oldMigrate(d.pool));
    let stops = 0;
    const stopped = await build(async (d) => {
      for (const f of files.filter((f) => f.slice(0, 3) > level)) {
        const server = d.server(1);
        await migrate(server, await prefix(f.slice(0, 3)));
        expect((await d.pool.query("SELECT max(filename) m FROM schema_migrations")).rows[0].m).toBe(f);
        await server.end(); pools.splice(pools.indexOf(server), 1);
        stops++;
      }
      await migrate(d.pool);
    });
    expect(stops).toBeGreaterThan(5);
    expect(Object.keys(together).length).toBeGreaterThan(20);
    expect((together.consent_owners as unknown[]).length).toBe(8);
    expect((together.pair_notice as unknown[]).length).toBe(4);
    expect((together.call_refs as unknown[]).length).toBe(3);
    expect(stopped).toEqual(together);
  }, T);

  // An old server accepts a friend request while the backfill file runs: does the row reach the projection?
  it.each([["018", "consent_owners", 2], ["021", "pair_notice", 1]] as const)(
    "Q1 friendship insert in flight during %s is not missed in %s", async (num, table, expected) => {
      const d = await db();
      await migrate(d.pool, await prefix(String(Number(num) - 1).padStart(3, "0")));
      await d.pool.query(SEED_001.split("INSERT INTO blocks")[0]!);
      const writer = await d.pool.connect();
      await writer.query("BEGIN");
      await writer.query("INSERT INTO friendships (id, account_a, account_b, since) VALUES ('fshp_new', 'acct_a', 'acct_b', now())");
      const migrating = migrate(d.server()).then(() => "ok", (e: Error) => e.message);
      await expect.poll(async () => (await owner.query(`SELECT 1 FROM pg_locks l JOIN pg_class c ON c.oid = l.relation
        JOIN pg_namespace n ON n.oid = c.relnamespace WHERE NOT granted AND relname = 'friendships' AND nspname = $1`, [d.schema])).rowCount,
      { timeout: 10_000 }).toBe(1);
      await writer.query("COMMIT");
      writer.release();
      expect(await migrating).toBe("ok");
      expect((await d.pool.query(`SELECT 1 FROM ${table} WHERE friendship_id = 'fshp_new'`)).rowCount).toBe(expected);
    }, T);

  // 022 fails (as in the documented deadlock) while the 017-level server keeps serving; B turns consent ON through it; the old
  // server is stopped and the new one started again. The README calls that restart safe.
  const interval = async (loader: typeof migrate) => {
    const d = await db();
    await migrate(d.pool, await prefix("017"));
    await d.pool.query(SEED_001.replace(/INSERT INTO consents VALUES[^;]*;/, "INSERT INTO consents VALUES ('fshp_ab', 'acct_a');"));
    await d.pool.query("UPDATE friendships SET consent_write_stamp_a = 1, consent_write_stamp_b = 2 WHERE id = 'fshp_ab'");
    const bad = await prefix("021", { "022_call_refs.sql": `${await sql("022_call_refs.sql")}; SELECT 1 / 0;` });
    await expect(loader(d.server(), bad)).rejects.toMatchObject({ code: "22012" });
    // The 017-level server's ON (its two writes: legacy stamp, consent row); it announces the rise itself.
    await d.pool.query("UPDATE friendships SET consent_write_stamp_b = consent_write_stamp_b + 1 WHERE id = 'fshp_ab'");
    await d.pool.query("INSERT INTO consents VALUES ('fshp_ab', 'acct_b')");
    await loader(d.server());
    const stamps = (await d.pool.query(`SELECT o.write_stamp::int owner_b, f.consent_write_stamp_b::int legacy_b, n.announced_a::int, n.announced_b::int
      FROM friendships f JOIN consent_owners o ON o.friendship_id = f.id AND o.account_id = f.account_b
      JOIN pair_notice n ON n.friendship_id = f.id WHERE f.id = 'fshp_ab'`)).rows[0];
    return { stamps, announceAgain: await findNoticePairs(d.pool) };
  };
  const clean = { stamps: { owner_b: 3, legacy_b: 3, announced_a: 1, announced_b: 3 }, announceAgain: [] };
  it("Q1 control: old loader, failed upgrade with the old server serving, then restart", async () => {
    expect(await interval(oldMigrate as typeof migrate)).toEqual(clean);
  }, T);
  it("F-T-038-1 head: failed upgrade with the old server serving, then restart", async () => {
    expect(await interval(migrate)).toEqual(clean);
  }, T);

  it("Q2 head+head and head+old loader apply every file exactly once, 12 rounds", async () => {
    const content: Record<string, string> = { "001_log.sql": "CREATE TABLE log (n int); INSERT INTO log VALUES (1);" };
    for (let i = 2; i <= 9; i++) content[`00${i}_x.sql`] = `INSERT INTO log VALUES (${i}); SELECT pg_sleep(0.01);`;
    const dir = await folder(content);
    let mixed = 0;
    for (let round = 0; round < 12; round++) {
      const d = await db();
      const by: string[] = [];
      const old = (p: Pool) => oldMigrate(p, dir, async (f) => { by.push(f); });
      const second = round % 3 === 0 ? (p: Pool) => migrate(p, dir) : old;
      const delay = (round % 4) * 25;
      const results = await Promise.allSettled([migrate(d.server(), dir),
        new Promise((r) => setTimeout(r, delay)).then(() => second(d.server()))]);
      expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
      expect((await d.pool.query("SELECT n FROM log ORDER BY n")).rows.map((r) => r.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      if (by.length > 0 && by.length < 9) mixed++;
    }
    expect(mixed, "the old loader took over part-way at least once").toBeGreaterThan(0);
  }, T);

  // The 60 s limit is scaled to 2 s by rewriting only the SET LOCAL text, so the shared advisory key is not held for a minute.
  it("Q2 a waiter past the statement limit fails with 57014, gives its connection back, and the next start continues", async () => {
    const d = await db();
    const dir = await folder({ "001_a.sql": "CREATE TABLE a (n int);", "002_b.sql": "CREATE TABLE b (n int);" });
    const waiter = d.server(1);
    let rewrites = 0;
    waiter.on("connect", (client) => {
      const query = client.query.bind(client) as (...a: unknown[]) => unknown;
      (client as unknown as { query: unknown }).query = (config: unknown, ...rest: unknown[]) => {
        const c = config as { text?: string };
        if (c.text !== "SET LOCAL statement_timeout = 60000") return query(config, ...rest);
        rewrites++;
        return query({ ...c, text: "SET LOCAL statement_timeout = 2000" }, ...rest);
      };
    });
    const holder: PoolClient = await owner.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT pg_advisory_xact_lock(786195022)");
    const outcome = await migrate(waiter, dir).then(() => "ok", (e: { code?: string }) => e.code);
    await holder.query("ROLLBACK");
    holder.release();
    expect(outcome).toBe("57014");
    expect(rewrites).toBe(1);
    expect([waiter.totalCount, waiter.idleCount, waiter.waitingCount]).toEqual([1, 1, 0]);
    await migrate(waiter, dir);
    expect((await d.pool.query("SELECT count(*)::int n FROM schema_migrations")).rows[0].n).toBe(2);
  }, T);

  it("Q3 a failing file leaves nothing, on a pool of one connection, and the connection comes back clean", async () => {
    const d = await db();
    const pool = d.server(1);
    const good = { "001_a.sql": "CREATE TABLE a (n int);", "003_c.sql": "CREATE TABLE c (n int);" };
    const dir = await folder({ ...good, "002_b.sql": "CREATE TABLE b (n int); INSERT INTO a VALUES (1); CREATE INDEX a_n ON a (n); SELECT 1 / 0;" });
    await expect(migrate(pool, dir)).rejects.toMatchObject({ code: "22012" });
    expect([pool.totalCount, pool.idleCount]).toEqual([1, 1]);
    expect((await pool.query("SHOW statement_timeout")).rows[0].statement_timeout).toBe("0");
    expect((await pool.query("SELECT (SELECT count(*)::int FROM a) a, to_regclass('b') b, to_regclass('a_n') i, to_regclass('c') c")).rows[0])
      .toEqual({ a: 0, b: null, i: null, c: null });
    await writeFile(new URL("002_b.sql", dir), "CREATE TABLE b (n int);");
    await migrate(pool, dir);
    expect((await pool.query("SELECT array_agg(filename ORDER BY filename) f FROM schema_migrations")).rows[0].f)
      .toEqual(["001_a.sql", "002_b.sql", "003_c.sql"]);
  }, T);

  it("Q4 names: which are refused, which get past, and CRLF files apply", async () => {
    const verdicts: Record<string, string> = {};
    const names = ["002_x.sql~", ".002_x.sql.swp", "002_x.sql.bak", "#002_x.sql#", ".gitkeep", "Thumbs.db", "README.md", "002_x.sql\n",
      "002_x.SQL", "002-x.sql", "002_é.sql", "002_x.up.sql", "002_x .sql", "000_x.sql", "002__.sql"];
    const d = await db();
    for (const name of names) {
      verdicts[name] = await migrate(d.pool, await folder({ "001_a.sql": "SELECT 1;", [name]: "SELECT 1;" })).then(() => "accepted", (e: Error) => e.message);
    }
    const dirNamed = await folder({ "001_a.sql": "SELECT 1;" });
    await mkdir(new URL("002_folder.sql", dirNamed));
    verdicts["directory 002_folder.sql"] = await migrate((await db()).pool, dirNamed).then(() => "accepted", (e: Error) => e.message);
    verdicts["empty folder"] = await migrate((await db()).pool, await folder({})).then(() => "accepted", (e: Error) => e.message);
    const crlf: Record<string, string> = {};
    for (const f of files) crlf[f] = (await sql(f)).replaceAll("\n", "\r\n");
    verdicts["CRLF real folder"] = await migrate((await db()).pool, await folder(crlf)).then(() => "accepted", (e: Error) => e.message);
    console.log(JSON.stringify(verdicts, null, 1));
    expect(Object.keys(verdicts).filter((k) => verdicts[k] === "accepted").sort())
      .toEqual(["000_x.sql", "002__.sql", "CRLF real folder", "empty folder"].sort());
  }, T);
});
