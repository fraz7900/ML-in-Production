import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { Redis } from "ioredis";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../app.js";
import { DAY_MS } from "../config.js";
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

  it("answers the ordinary 409 to every phone already there, in either letter case", async () => {
    const before = (await old.pool.query("SELECT count(*) FROM accounts")).rows[0]!.count;
    for (const [index, installId] of [known, banned, fromOldServer].entries()) {
      for (const [spelling, value] of [installId.toLowerCase(), installId.toUpperCase()].entries()) {
        const response = await register(value, `taken_${index}_${spelling}`);
        expect([response.statusCode, response.json()]).toEqual([409, { error: "conflict" }]);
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

  it("keeps the id and its hash out of every other column, log line, reply, error and limiter key", async () => {
    const response = await register(fresh.toUpperCase(), "quiet_owl");
    expect(response.statusCode).toBe(201);
    expect((await register(fresh, "quiet_twin")).statusCode).toBe(409);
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
        expect(await redis.ttl(key)).toBeLessThanOrEqual(60);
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
