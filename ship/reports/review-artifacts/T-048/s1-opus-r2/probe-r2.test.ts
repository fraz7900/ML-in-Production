// Round 2 probes of 029 at 47455062. Lies in <copy>/services/backend/src/auth/; the server of 8b8ba26e is in <copy>/services/base-backend/.
// R_LATER = folder with migrations 026 to 028 (b006ea5a).
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp as buildOldApp } from "../../../base-backend/src/app.js";
import { buildApp } from "../app.js";
import { migrate } from "../db.js";
import { isolatedDatabase } from "../test-db.js";

const HERE = new URL("../../migrations/", import.meta.url);
const LATER = pathToFileURL(`${process.env.R_LATER}/`);
const FILE = "029_account_lines.sql";
const sha = (value: string) => createHash("sha256").update(value.toLowerCase()).digest("hex");
const say = (label: string, value: unknown) => process.stderr.write(`PROBE ${label}: ${JSON.stringify(value)}\n`);
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

describe("029, round 2", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let owner: Pool;
  let base: string;
  let before: URL; // 001 to 025
  let both: URL; // 001 to 029
  const schemas: string[] = [];
  const closers: (() => Promise<unknown>)[] = [];

  async function folder(change: (name: string, text: string) => string | undefined, later: boolean) {
    const directory = await mkdtemp(new URL("../../../probe-", import.meta.url).pathname);
    const files = [...(await readdir(HERE)).map((name) => [name, HERE] as const),
      ...(later ? ["026_talk_requests.sql", "027_one_live_call.sql", "028_email_confirmed_at.sql"].map((name) => [name, LATER] as const) : [])];
    for (const [name, from] of files) {
      const text = change(name, await readFile(new URL(name, from), "utf8"));
      if (text !== undefined) await writeFile(`${directory}/${name}`, text);
    }
    return pathToFileURL(`${directory}/`);
  }
  async function schema(directory: URL) {
    const name = `r2_${randomUUID().replaceAll("-", "")}`;
    schemas.push(name);
    await owner.query(`CREATE SCHEMA ${name}`);
    const url = new URL(base);
    url.searchParams.set("options", `-c search_path=${name}`);
    const pool = new Pool({ connectionString: url.href, max: 12 });
    closers.push(() => pool.end());
    await migrate(pool, directory);
    return { name, pool, url: url.href };
  }
  const fill = (pool: Pool, ids: string[]) => pool.query(`INSERT INTO accounts (id, install_id, handle, terms_version, declared_adult)
    SELECT 'acct_' || n, id::uuid, 'fill_' || n, '2026-12-16', true FROM unnest($1::text[]) WITH ORDINALITY t(id, n)`, [ids]);

  beforeAll(async () => {
    db = await isolatedDatabase();
    const url = new URL(db.config.DATABASE_URL);
    url.searchParams.delete("options");
    base = url.href;
    owner = new Pool({ connectionString: base });
    before = await folder((name, text) => name < FILE ? text : undefined, false);
    both = await folder((_name, text) => text, true);
  }, 30_000);
  afterAll(async () => {
    for (const close of closers.reverse()) await close();
    for (const name of schemas) await owner.query(`DROP SCHEMA ${name} CASCADE`);
    await owner.end();
    await db.close();
  }, 30_000);

  it("A. gives the same result before and after 026 to 028, twice, and after a stop halfway; loses no row", async () => {
    const withLater = await folder((name, text) => name < FILE ? text : undefined, true);
    const broken = await folder((name, text) => name === FILE ? `${text}\nSELECT 1/0;` : text, true);
    const shape = async (s: { name: string; pool: Pool }) => ({
      columns: (await s.pool.query(`SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_schema = $1 ORDER BY 1, 2`, [s.name])).rows.map((row) => JSON.stringify(row).replaceAll(s.name, "S")),
      indexes: (await s.pool.query("SELECT indexdef AS d FROM pg_indexes WHERE schemaname = $1 ORDER BY indexname", [s.name])).rows.map((row) => row.d.replaceAll(s.name, "S")),
      constraints: (await s.pool.query(`SELECT conrelid::regclass::text || conname || convalidated || pg_get_constraintdef(oid) AS d FROM pg_constraint
        WHERE connamespace = $1::regnamespace ORDER BY 1`, [s.name])).rows.map((row) => row.d.replaceAll(s.name, "S")),
      triggers: (await s.pool.query(`SELECT pg_get_triggerdef(t.oid) AS d FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
        WHERE c.relnamespace = $1::regnamespace AND NOT tgisinternal ORDER BY 1`, [s.name])).rows.map((row) => row.d.replaceAll(s.name, "S")),
    });
    const upper = "ABCDEF01-2345-4ABC-8DEF-ABCDEFABCDEF";
    const ids = [upper, ...Array.from({ length: 5 }, () => randomUUID())];
    const rows = async (pool: Pool) => {
      await fill(pool, ids);
      await pool.query(`UPDATE accounts SET status = 'banned' WHERE id = 'acct_2'; UPDATE accounts SET status = 'suspended' WHERE id = 'acct_3';
        INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ('acct_null', 'nobody', '2026-12-16', false);
        INSERT INTO sessions SELECT 'h_' || id, id, now() + interval '30 days' FROM accounts;
        INSERT INTO blocks (blocker, target) VALUES ('acct_1', 'acct_2')`);
      return (await pool.query("SELECT id, handle, status, declared_adult, lock_seq, created_at FROM accounts ORDER BY id")).rows;
    };
    const shapes = [];
    for (const [first, second] of [[before, both], [withLater, both], [before, broken]] as const) {
      const s = await schema(first);
      const old = await rows(s.pool);
      if (second === broken) {
        await expect(migrate(s.pool, broken)).rejects.toMatchObject({ code: "22012" });
        expect((await s.pool.query("SELECT count(*)::int AS n FROM accounts WHERE install_id IS NOT NULL")).rows[0].n).toBe(6);
      }
      await migrate(s.pool, both);
      await migrate(s.pool, both);
      expect((await s.pool.query("SELECT id, handle, status, declared_adult, lock_seq, created_at FROM accounts ORDER BY id")).rows).toEqual(old);
      const hashes = (await s.pool.query("SELECT install_id, install_hash FROM accounts ORDER BY id")).rows;
      expect(hashes).toEqual([...ids.map((id) => ({ install_id: null, install_hash: sha(id) })), { install_id: null, install_hash: null }]);
      expect((await s.pool.query("SELECT count(*)::int AS n FROM sessions JOIN accounts ON accounts.id = account_id")).rows[0].n).toBe(7);
      shapes.push(await shape(s));
    }
    expect(shapes[1]).toEqual(shapes[0]);
    expect(shapes[2]).toEqual(shapes[0]);
    say("A constraints", shapes[0]!.constraints.length);
  }, 60_000);

  it("B. registrations of an old server held by 029: known 409, banned 409, new 201 and only as a hash", async () => {
    const s = await schema(before);
    const [known, banned, fresh] = [randomUUID(), randomUUID(), randomUUID()];
    await fill(s.pool, [known, banned]);
    await s.pool.query("UPDATE accounts SET status = 'banned' WHERE id = 'acct_2'");
    const app = buildOldApp({ config: { ...db.config, DATABASE_URL: s.url }, pool: s.pool, redisPrefix: `${db.redisPrefix}:b`, log: () => undefined });
    await app.ready();
    const holder = await s.pool.connect();
    try {
      await holder.query("BEGIN; LOCK TABLE sessions IN ROW EXCLUSIVE MODE");
      const upgrade = migrate(s.pool);
      const waiting = (table: string, n: number) => vi.waitFor(async () => {
        expect((await owner.query("SELECT 1 FROM pg_locks WHERE NOT granted AND relation = to_regclass($1)", [`${s.name}.${table}`])).rowCount).toBe(n);
      }, { timeout: 8_000, interval: 10 });
      await waiting("sessions", 1);
      const replies = [known, banned, fresh].map((installId, index) => app.inject({ method: "POST", url: "/v1/accounts", payload: { installId,
        handle: `held_${"abc"[index]}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } }));
      await waiting("accounts", 3);
      await holder.query("COMMIT");
      await upgrade;
      const statuses = (await Promise.all(replies)).map((reply) => reply.statusCode);
      say("B held registrations", statuses);
      expect(statuses).toEqual([409, 409, 201]);
      expect((await s.pool.query("SELECT install_id, install_hash FROM accounts WHERE handle = 'held_c'")).rows)
        .toEqual([{ install_id: null, install_hash: sha(fresh) }]);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
      await app.close();
    }
  }, 30_000);

  it("C. a snapshot older than 029 still finds every account, by scan and by index", async () => {
    const s = await schema(before);
    await fill(s.pool, Array.from({ length: 300 }, () => randomUUID()));
    await s.pool.query("INSERT INTO sessions SELECT 'h_' || id, id, now() + interval '30 days' FROM accounts");
    const reader = await s.pool.connect();
    try {
      await reader.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await reader.query("SELECT 1");
      await migrate(s.pool);
      const n = async (sql: string) => (await reader.query(sql)).rows[0].n;
      const seen: Record<string, number> = { scan: await n("SELECT count(*)::int AS n FROM accounts") };
      await reader.query("SET LOCAL enable_seqscan = off");
      seen.byId = await n("SELECT count(*)::int AS n FROM unnest(ARRAY(SELECT 'acct_' || g FROM generate_series(1, 300) g)) k JOIN LATERAL (SELECT 1 FROM accounts WHERE id = k) a ON true");
      seen.byHash = await n("SELECT count(*)::int AS n FROM accounts WHERE install_hash IS NOT NULL"); // 0 is right: the old state had no hash
      seen.sessions = await n("SELECT count(*)::int AS n FROM sessions s JOIN accounts a ON a.id = s.account_id");
      say("C old snapshot", seen);
      expect(seen).toMatchObject({ scan: 300, byId: 300, sessions: 300 });
    } finally {
      await reader.query("ROLLBACK");
      reader.release();
    }
  }, 30_000);

  it("D. where the raw ids remain in the files: after 029, after VACUUM, after VACUUM FULL", async () => {
    const report: Record<string, unknown> = {};
    for (const size of [10, 300]) {
      const s = await schema(before);
      const ids = Array.from({ length: size }, () => randomUUID());
      const raw = ids.map((id) => Buffer.from(id.replaceAll("-", ""), "hex"));
      await fill(s.pool, ids);
      await s.pool.query("ANALYZE accounts");
      const count = async () => {
        await owner.query("CHECKPOINT");
        const held: Record<string, number> = {};
        for (const [label, relation] of Object.entries({ table: `${s.name}.accounts`, oldIndex: `${s.name}.accounts_install_id_key`,
          pg_statistic: "pg_catalog.pg_statistic", statisticToast: "pg_toast.pg_toast_2619" })) {
          const { rows } = await owner.query("SELECT pg_read_binary_file(pg_relation_filepath($1::regclass)) AS bytes", [relation]);
          held[label] = raw.filter((id) => (rows[0].bytes as Buffer).includes(id)).length;
        }
        return held;
      };
      const steps: Record<string, unknown> = { before029: await count() };
      await migrate(s.pool);
      steps.after029 = await count();
      const dead = async () => (await owner.query("SELECT pg_stat_force_next_flush(), n_dead_tup::int AS n FROM pg_stat_all_tables WHERE relid = $1::regclass", [`${s.name}.accounts`])).rows[0].n;
      steps.deadRows = await dead();
      steps.autovacuumStartsAbove = 50 + 0.2 * size;
      await s.pool.query("VACUUM accounts");
      steps.afterVacuum = await count();
      await s.pool.query("VACUUM FULL accounts");
      steps.afterVacuumFull = await count();
      report[`accounts_${size}`] = steps;
    }
    say("D raw ids in files", report);
  }, 60_000);

  it("E. VACUUM succeeds and removes nothing while an older snapshot is open", async () => {
    const s = await schema(before);
    await fill(s.pool, Array.from({ length: 300 }, () => randomUUID()));
    const reader = await s.pool.connect();
    const notices: string[] = [];
    const vacuum = await s.pool.connect();
    vacuum.on("notice", (notice) => notices.push(notice.message ?? ""));
    try {
      await reader.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await reader.query("SELECT 1");
      await migrate(s.pool);
      await vacuum.query("VACUUM (VERBOSE) accounts");
      const line = () => notices.splice(0).join("\n").split("\n").find((text) => text.startsWith("tuples:"));
      say("E with an open snapshot", line());
      await reader.query("ROLLBACK");
      await vacuum.query("VACUUM (VERBOSE) accounts");
      say("E afterwards", line());
    } finally {
      await reader.query("ROLLBACK");
      reader.release();
      vacuum.release();
    }
  }, 30_000);

  it("G. VACUUM FULL hides no account from an older snapshot, unlike a rewriting ALTER TABLE", async () => {
    const s = await schema(HERE);
    await s.pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) SELECT 'acct_' || n, 'g_' || n, '2026-12-16', true FROM generate_series(1, 300) n");
    const seen: Record<string, number> = {};
    for (const [label, sql] of [["vacuumFull", "VACUUM FULL accounts"],
      ["rewrite", "ALTER TABLE accounts ALTER COLUMN client_version TYPE text USING NULL::text || 'x'"]] as const) {
      const reader = await s.pool.connect();
      try {
        await reader.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        await reader.query("SELECT 1");
        await s.pool.query(sql);
        seen[label] = (await reader.query("SELECT count(*)::int AS n FROM accounts")).rows[0].n;
      } finally {
        await reader.query("ROLLBACK");
        reader.release();
      }
    }
    say("G accounts of 300 in the older snapshot", seen);
    expect(seen).toEqual({ vacuumFull: 300, rewrite: 0 });
  }, 30_000);

  it("F. the 409 of a known phone: same status, body, headers and time as on the old server", async () => {
    const result: Record<string, unknown> = {};
    const servers = [];
    for (const [label, build, directory] of [["old", buildOldApp, before], ["new", buildApp, HERE]] as const) {
      const s = await schema(directory);
      const ids = Array.from({ length: 50 }, () => randomUUID());
      await fill(s.pool, ids);
      const app = build({ config: { ...db.config, DATABASE_URL: s.url }, pool: s.pool, redisPrefix: `${db.redisPrefix}:f${label}`, log: () => undefined });
      await app.ready();
      closers.push(() => app.close());
      servers.push({ label, app, ids, times: { phone: [] as number[], handle: [] as number[] }, replies: new Set<string>() });
    }
    for (let index = 0; index < 50; index++) {
      for (const server of servers) {
        for (const kind of ["phone", "handle"] as const) {
          const installId = kind === "phone" ? server.ids[index]! : randomUUID();
          const letters = `${"abcdefghij"[Math.floor(index / 10)]}${"abcdefghij"[index % 10]}`;
          const started = performance.now();
          const reply = await server.app.inject({ method: "POST", url: "/v1/accounts", payload: { installId,
            handle: kind === "phone" ? `owl_${letters}` : `fill_${index + 1}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
          server.times[kind].push(performance.now() - started);
          const { date: _date, "x-request-id": _id, ...headers } = reply.headers;
          server.replies.add(JSON.stringify([reply.statusCode, reply.body, headers]));
        }
      }
    }
    for (const { label, times, replies } of servers) {
      result[label] = { phoneMs: median(times.phone).toFixed(2), handleMs: median(times.handle).toFixed(2), replies: [...replies] };
    }
    say("F 409", result);
    expect([...servers[1]!.replies]).toEqual([...servers[0]!.replies]);
  }, 40_000);
});
