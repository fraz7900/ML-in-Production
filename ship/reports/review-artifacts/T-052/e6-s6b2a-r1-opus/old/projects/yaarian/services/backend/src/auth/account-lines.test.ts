import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { newOpaqueId } from "@yaarian/shared";
import { Redis } from "ioredis";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../app.js";
import { DAY_MS } from "../config.js";
import * as database from "../db.js";
import { migrate } from "../db.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";

const FILE = "029_account_lines.sql";
const MIGRATIONS = new URL("../../migrations/", import.meta.url);
const hashOf = (installId: string) => createHash("sha256").update(installId.toLowerCase()).digest("hex");
// The registration INSERT of the server before this file, word for word: it is what a rolled-back server runs.
const OLD_INSERT = `INSERT INTO accounts (id, install_id, handle, client_version, terms_version, declared_adult)
  VALUES ($1, $2, $3, $4, $5, true) ON CONFLICT DO NOTHING RETURNING id`;

describe.skipIf(skipDbTests)("T-048 S1+S2: one year, and the install id only as a hash", () => {
  const known = "abcdef01-2345-4abc-8def-abcdefabcdef";
  const banned = randomUUID();
  const fromOldServer = randomUUID();
  const fresh = randomUUID();
  const logs: string[] = [];
  const replies: string[] = [];
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let old: Awaited<ReturnType<typeof schemaBeforeFile>>;
  let app: ReturnType<typeof buildApp>;
  let statisticsBeforeFile: string;

  // What the planner statistics of `accounts` hold, as text.
  const statistics = async () => (await old.pool.query<{ held: string }>(`
    SELECT coalesce(string_agg(concat_ws(' ', most_common_vals::text, histogram_bounds::text), ' '), '') AS held
    FROM pg_stats WHERE schemaname = $1 AND tablename = 'accounts'`, [old.schema])).rows[0]!.held;

  async function schemaBeforeFile() {
    const url = new URL(db.config.DATABASE_URL);
    url.searchParams.delete("options");
    const owner = new Pool({ connectionString: url.href });
    const schema = `lines_${randomUUID().replaceAll("-", "")}`;
    await owner.query(`CREATE SCHEMA ${schema}`);
    url.searchParams.set("options", `-c search_path=${schema}`);
    const pool = new Pool({ connectionString: url.href });
    await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
    for (const file of (await readdir(MIGRATIONS)).sort().filter((name) => name < FILE)) {
      await pool.query(await readFile(new URL(file, MIGRATIONS), "utf8"));
      await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
    }
    const drop = async () => {
      await pool.end();
      try { await owner.query(`DROP SCHEMA ${schema} CASCADE`); } finally { await owner.end(); }
    };
    return { pool, schema, url: url.href, drop };
  }

  const oldInsert = (id: string, installId: string) =>
    old.pool.query(OLD_INSERT, [id, installId, `h_${id}`, "1.0.0", "2026-12-16"]);

  async function register(installId: string, handle: string) {
    const response = await app.inject({ method: "POST", url: "/v1/accounts", payload: {
      installId, handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    replies.push(response.body, JSON.stringify(response.headers));
    return response;
  }

  beforeAll(async () => {
    db = await isolatedDatabase();
    old = await schemaBeforeFile();
    await oldInsert("acct_known", known.toUpperCase());
    await oldInsert("acct_banned", banned);
    await old.pool.query("UPDATE accounts SET status = 'banned' WHERE id = 'acct_banned'");
    await old.pool.query("ANALYZE accounts");
    statisticsBeforeFile = await statistics();
    await migrate(old.pool);
    app = buildApp({ config: { ...db.config, DATABASE_URL: old.url }, pool: old.pool,
      redisPrefix: `${db.redisPrefix}:lines`, log: (line) => logs.push(line) });
    await app.ready();
  }, 30_000);

  afterAll(async () => {
    await app?.close();
    await old?.drop();
    await db?.close();
  }, 30_000);

  it("backfills the hash of the lower-case id and leaves no plain id", async () => {
    const { rows } = await old.pool.query("SELECT id, install_id, install_hash FROM accounts ORDER BY id");
    expect(rows).toEqual([
      { id: "acct_banned", install_id: null, install_hash: hashOf(banned) },
      { id: "acct_known", install_id: null, install_hash: hashOf(known) },
    ]);
  });

  it("leaves no old id in the table's rows or in its planner statistics", async () => {
    const rows = (await old.pool.query("SELECT accounts::text AS held FROM accounts")).rows.map((row) => row.held);
    const after = `${rows.join(" ")} ${await statistics()}`;
    for (const installId of [known, banned]) {
      expect(statisticsBeforeFile).toContain(installId);
      expect(after).not.toContain(installId);
    }
  });

  it("lets an old server refuse a known and a banned phone, and store a new one only as a hash", async () => {
    expect((await oldInsert("acct_again", known)).rowCount).toBe(0);
    expect((await oldInsert("acct_again", banned.toUpperCase())).rowCount).toBe(0);
    expect((await oldInsert("acct_old_server", fromOldServer.toUpperCase())).rowCount).toBe(1);
    expect((await oldInsert("acct_again", fromOldServer)).rowCount).toBe(0);
    const stored = await old.pool.query("SELECT install_id, install_hash FROM accounts WHERE id = 'acct_old_server'");
    expect(stored.rows).toEqual([{ install_id: null, install_hash: hashOf(fromOldServer) }]);
  });

  // S3a: a phone that has an account may replace it, so the accounts here are used ones, which are asked about.
  it("finds every phone already there in either letter case: 409 if its account was used (S3a asks), 403 if banned", async () => {
    await old.pool.query("UPDATE accounts SET profile_set = true WHERE status = 'active'");
    const before = (await old.pool.query("SELECT count(*) FROM accounts")).rows[0]!.count;
    for (const [index, installId] of [known, banned, fromOldServer].entries()) {
      const expected = installId === banned ? [403, { error: "suspended" }] : [409, { error: "conflict" }];
      for (const [spelling, value] of [installId.toLowerCase(), installId.toUpperCase()].entries()) {
        const response = await register(value, `taken_${index}_${spelling}`);
        expect([response.statusCode, response.json()]).toEqual(expected);
      }
    }
    expect((await old.pool.query("SELECT count(*) FROM accounts")).rows[0]!.count).toBe(before);
  });

  it("gives 365 days at registration and renewal, and 401 to a sign-in that ran out", async () => {
    const expectYear = (expiresAt: string, from: number) => {
      expect(Date.parse(expiresAt)).toBeGreaterThanOrEqual(from + 365 * DAY_MS - 5_000);
      expect(Date.parse(expiresAt)).toBeLessThanOrEqual(Date.now() + 365 * DAY_MS + 5_000);
    };
    const registeredAt = Date.now();
    const response = await register(randomUUID(), "year_owl");
    expect(response.statusCode).toBe(201);
    const { accountId, sessionToken, expiresAt } = response.json();
    expectYear(expiresAt, registeredAt);

    const setExpiry = (interval: string) => old.pool.query(
      "UPDATE sessions SET expires_at = clock_timestamp() + $2::interval WHERE account_id = $1", [accountId, interval]);
    const renew = () => app.inject({ method: "POST", url: "/v1/session/renew",
      headers: { authorization: `Bearer ${sessionToken}` } });
    await setExpiry("5 days");
    const renewedAt = Date.now();
    const renewed = await renew();
    expect(renewed.statusCode).toBe(200);
    expectYear(renewed.json().expiresAt, renewedAt);
    await setExpiry("-1 minute");
    expect((await renew()).statusCode).toBe(401);
  });

  // The hash is in the registration limiter's key and in the driver's copy of a refused row; the id is in neither.
  it("keeps the id out of columns, logs, replies, errors and limiter keys, and its hash out of the first three", async () => {
    const response = await register(fresh.toUpperCase(), "quiet_owl");
    expect(response.statusCode).toBe(201);
    // Since S3a the same phone replaces its unused account: that path must not show the id either.
    expect((await register(fresh, "quiet_twin")).statusCode).toBe(201);
    // A database error during a registration: the driver's error object carries the refused row.
    await old.pool.query("ALTER TABLE accounts ADD CONSTRAINT refuse_boom CHECK (handle NOT LIKE '%boom%') NOT VALID");
    const failing = randomUUID();
    const failed = await register(failing, "boom_owl");
    expect([failed.statusCode, failed.json()]).toEqual([500, { error: "internal" }]);
    const driverError = await oldInsert("acct_boom", failing).catch((error: unknown) => error);
    expect(driverError).toMatchObject({ code: "23514" });
    const errorText = JSON.stringify(driverError, Object.getOwnPropertyNames(driverError));
    await old.pool.query("ALTER TABLE accounts DROP CONSTRAINT refuse_boom");

    const ids = [known, banned, fromOldServer, fresh, failing];
    const plain = ids.flatMap((id) => [id, id.replaceAll("-", "")]);
    const hidden = [...plain, ...ids.map(hashOf)];
    const tables = await old.pool.query<{ name: string }>(
      "SELECT tablename AS name FROM pg_tables WHERE schemaname = $1", [old.schema]);
    const columns: string[] = [];
    for (const { name } of tables.rows) {
      const { rows } = await old.pool.query(`SELECT (to_jsonb(t) - 'install_hash')::text AS row FROM ${name} t`);
      columns.push(...rows.map((entry) => entry.row as string));
    }
    expect(columns.length).toBeGreaterThan(0);
    expect(logs.length).toBeGreaterThan(0);
    for (const text of [...columns, ...logs, ...replies]) {
      for (const value of hidden) expect(text.toLowerCase()).not.toContain(value);
    }
    for (const value of plain) expect(errorText.toLowerCase()).not.toContain(value);

    const redis = new Redis(db.config.REDIS_URL);
    try {
      const keys = await redis.keys(`${db.redisPrefix}:lines:limit:register:*`);
      expect(keys).toContain(`${db.redisPrefix}:lines:limit:register:${hashOf(fresh)}`);
      for (const key of keys) {
        for (const value of plain) expect(`${key} ${await redis.get(key)}`).not.toContain(value);
        const seconds = await redis.ttl(key); // below 0 means: no expiry, or no such key
        expect(seconds).toBeGreaterThanOrEqual(0);
        expect(seconds).toBeLessThanOrEqual(60);
      }
    } finally {
      redis.disconnect();
    }
  });

  it("refuses a closed account that keeps a hash, and two living accounts in one line", async () => {
    const line = randomUUID();
    const set = (assignments: string, id = "acct_known") =>
      old.pool.query(`UPDATE accounts SET ${assignments} WHERE id = $1`, [id]);
    const closed = "status = 'closed', closed_at = now()";
    for (const wrong of ["status = 'closed'", `${closed}, line_id = '${line}'`, `${closed}, install_hash = NULL`,
      "closed_at = now()"]) {
      await expect(set(wrong)).rejects.toMatchObject({ code: "23514", constraint: "accounts_closed_check" });
    }
    await set(`${closed}, install_hash = NULL, line_id = '${line}'`);
    await expect(set(`install_id = '${randomUUID()}'`)).rejects.toMatchObject({ code: "23514" });
    await set(`line_id = '${line}'`, "acct_old_server");
    await expect(set(`line_id = '${line}'`, "acct_banned"))
      .rejects.toMatchObject({ code: "23505", constraint: "accounts_living_line" });
  });

  it("refuses a plain id by UPDATE and by an insert without triggers, but not the old server's insert", async () => {
    const refused = { code: "23514", constraint: "accounts_no_install_id" };
    await expect(old.pool.query("UPDATE accounts SET install_id = $1 WHERE id = 'acct_banned'", [randomUUID()]))
      .rejects.toMatchObject(refused);
    const restore = await old.pool.connect();
    try {
      await restore.query("BEGIN; SET LOCAL session_replication_role = replica"); // as pg_restore --disable-triggers
      await expect(restore.query(OLD_INSERT, ["acct_restore", randomUUID(), "h_restore", "1.0.0", "2026-12-16"]))
        .rejects.toMatchObject(refused);
    } finally {
      await restore.query("ROLLBACK");
      restore.release();
    }
    expect((await oldInsert("acct_through", randomUUID())).rowCount).toBe(1);
  });

  it("keeps the hash index partial and has both line indexes and the one on a sign-in's account", async () => {
    const { rows } = await old.pool.query(`
      SELECT indexname AS name, tablename AS table, regexp_replace(indexdef, '.* USING btree ', '') AS definition
      FROM pg_indexes WHERE schemaname = $1
        AND indexname IN ('accounts_install_hash', 'accounts_living_line', 'accounts_by_line', 'sessions_by_account')
      ORDER BY 1`, [old.schema]);
    expect(rows).toEqual([
      { name: "accounts_by_line", table: "accounts", definition: "(line_id) WHERE (line_id IS NOT NULL)" },
      { name: "accounts_install_hash", table: "accounts", definition: "(install_hash) WHERE (install_hash IS NOT NULL)" },
      { name: "accounts_living_line", table: "accounts", definition: "(line_id) WHERE (status <> 'closed'::text)" },
      { name: "sessions_by_account", table: "sessions", definition: "(account_id)" },
    ]);
  });

  it("never tells a request of an old server that its sign-in is over while the file runs (F-T-048-31)", async () => {
    const before = await schemaBeforeFile();
    // Keep the block precheck on the pre-029 schema. The later request ending code needs only the cutoff from 042.
    const cutoffSchema = `${before.schema}_cutoff`;
    await before.pool.query(`CREATE SCHEMA ${cutoffSchema};
      CREATE TABLE ${cutoffSchema}.erase_line AS SELECT 1 AS id, now() - interval '48 hours' AS line`);
    const url = new URL(before.url);
    url.searchParams.set("options", `-c search_path=${before.schema},${cutoffSchema}`);
    const server = buildApp({ config: { ...db.config, DATABASE_URL: url.href }, redisPrefix: `${db.redisPrefix}:during` });
    let reached = false;
    let go!: () => void;
    const gate = new Promise<void>((resolve) => { go = resolve; });
    const snapshot = database.snapshot;
    const spy = vi.spyOn(database, "snapshot").mockImplementation((pool, read) => snapshot(pool, async (client) => {
      reached = true; // BEGIN is sent and no snapshot is taken yet
      await gate;
      return read(client);
    }));
    const renewal = await before.pool.connect();
    try {
      const [me, other] = [newOpaqueId("acct"), newOpaqueId("acct")];
      for (const id of [me, other]) await before.pool.query(OLD_INSERT, [id, randomUUID(), `h_${id}`, "1.0.0", "2026-12-16"]);
      const token = `yr1_${randomBytes(32).toString("base64url")}`;
      await before.pool.query("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')",
        [createHash("sha256").update(token).digest("hex"), me]);
      const reply = server.inject({ method: "POST", url: "/v1/blocks", payload: { accountId: other },
        headers: { authorization: `Bearer ${token}` } }).then((response) => response.statusCode);
      await vi.waitFor(() => expect(reached).toBe(true), { timeout: 5_000, interval: 10 });

      await renewal.query("BEGIN; UPDATE sessions SET expires_at = expires_at"); // holds the file at its last statement
      const upgrade = migrate(before.pool);
      const waitingFor = (table: string) => vi.waitFor(async () => {
        const waiting = await before.pool.query("SELECT 1 FROM pg_locks WHERE NOT granted AND relation = to_regclass($1)",
          [`${before.schema}.${table}`]);
        expect(waiting.rowCount).toBe(1);
      }, { timeout: 5_000, interval: 10 });
      await waitingFor("sessions");
      go();
      await waitingFor("accounts"); // the precheck's read, sent before the file commits
      await renewal.query("COMMIT");
      await upgrade;
      expect(await reply).toBe(204);
    } finally {
      go();
      spy.mockRestore();
      await renewal.query("ROLLBACK");
      renewal.release();
      await server.close();
      await before.pool.query(`DROP TABLE ${cutoffSchema}.erase_line; DROP SCHEMA ${cutoffSchema}`);
      await before.drop();
    }
  }, 30_000);

  it("locks accounts first and then sessions, and no other table", async () => {
    const before = await schemaBeforeFile();
    const holder = await before.pool.connect();
    const migration = await before.pool.connect();
    try {
      const pidOf = async (client: typeof holder) => (await client.query("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      const holderPid = await pidOf(holder);
      const pid = await pidOf(migration);
      const locks = async () => (await before.pool.query<{ lock: string }>(`
        SELECT c.relname || ' ' || l.mode || CASE WHEN l.granted THEN '' ELSE ' waiting' END AS lock
        FROM pg_locks l JOIN pg_class c ON c.oid = l.relation
        WHERE l.pid = $1 AND c.relkind = 'r' AND c.relnamespace = $2::regnamespace ORDER BY 1
      `, [pid, before.schema])).rows.map((row) => row.lock);

      await holder.query("BEGIN; LOCK TABLE sessions IN ROW EXCLUSIVE MODE");
      await migration.query("BEGIN");
      const running = migration.query(await readFile(new URL(FILE, MIGRATIONS), "utf8"));
      await vi.waitFor(async () => {
        const blockers = await before.pool.query("SELECT pg_blocking_pids($1) AS pids", [pid]);
        expect(blockers.rows[0]!.pids).toContain(holderPid);
      }, { timeout: 5_000, interval: 10 });
      const waiting = await locks();
      expect(waiting).toContain("accounts AccessExclusiveLock");
      expect(waiting).toContain("sessions ShareLock waiting");
      await holder.query("ROLLBACK");
      await running;
      const held = await locks();
      expect(held.filter((lock) => !lock.startsWith("accounts "))).toEqual(["sessions ShareLock"]);
      expect(held).toContain("accounts AccessExclusiveLock");
    } finally {
      await holder.query("ROLLBACK");
      await migration.query("ROLLBACK");
      holder.release();
      migration.release();
      await before.drop();
    }
  }, 30_000);
});
