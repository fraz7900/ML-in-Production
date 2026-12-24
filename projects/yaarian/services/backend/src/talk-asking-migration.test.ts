// T-041 S6a0 (design section 7): migration 031 on a database that already has talk requests.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { migrate } from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const MIGRATION = "031_talk_asking.sql";
const MIGRATIONS = new URL("../migrations/", import.meta.url);
const T0 = "2026-12-02T00:00:00Z";
const T1 = "2026-12-02T00:00:30Z";
const OLD_STATUSES = ["pending", "accepted", "cancelled", "declined", "expired", "withdrawn_call", "withdrawn_block",
  "withdrawn_staff", "withdrawn_switch"];

async function at030() {
  const db = await isolatedDatabase();
  const url = new URL(db.config.DATABASE_URL);
  url.searchParams.delete("options");
  const schema = `migration_${randomUUID().replaceAll("-", "")}`;
  const owner = new Pool({ connectionString: url.href });
  const pool = new Pool({ connectionString: url.href, options: `-c search_path=${schema}` });
  await owner.query(`CREATE SCHEMA ${schema}`);
  await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
  for (const file of (await readdir(MIGRATIONS)).sort().filter((name) => name < MIGRATION)) {
    await pool.query(await readFile(new URL(file, MIGRATIONS), "utf8"));
    await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
  }
  const account = async () => {
    const id = `acct_${randomUUID().replaceAll("-", "")}`;
    await pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $2, '2026-12-16', true)",
      [id, id.slice(0, 24)]);
    return id;
  };
  // Names no column of 031 unless asked to, as a server from before it writes.
  const request = (requester: string, recipient: string, status = "pending", held?: boolean) => pool.query(
    `INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key, created_at,
       expires_at, closed_at${held === undefined ? "" : ", held"})
     VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4, $5, $6, $7, $8${held === undefined ? "" : `, ${held}`})`,
    [`treq_${randomUUID().replaceAll("-", "")}`, requester, recipient, status, randomUUID(), T0, "2026-12-02T00:01:00Z",
      status === "pending" ? null : T1]);
  const rows = async () => (await pool.query<Record<string, unknown>>("SELECT * FROM talk_requests ORDER BY id")).rows;
  const close = async () => {
    await pool.end();
    await owner.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await owner.end();
    await db.close();
  };
  return { pool, owner, schema, account, request, rows, close };
}

describe.skipIf(skipDbTests)("031 on a database with talk requests (requires compose)", { timeout: 60_000 }, () => {
  it("keeps requests in every state, adds held = false, and a second run changes nothing", async () => {
    const s = await at030();
    try {
      for (const status of OLD_STATUSES) await s.request(await s.account(), await s.account(), status);
      const old = await s.rows();
      await migrate(s.pool);
      const upgraded = old.map((row) => ({ ...row, held: false }));
      expect(await s.rows()).toEqual(upgraded);
      await migrate(s.pool);
      expect(await s.rows()).toEqual(upgraded);
    } finally { await s.close(); }
  });

  it("holds each new rule, and the old ones", async () => {
    const s = await at030();
    try {
      await migrate(s.pool);
      const [a, b, c, d] = [await s.account(), await s.account(), await s.account(), await s.account()];
      const refused = (query: Promise<unknown>, constraint: string) => expect(query).rejects.toMatchObject({ constraint });
      // A held request of A to B is not in B's way; a visible one of C to D is in D's.
      await s.request(a, b, "pending", true);
      await s.request(b, a);
      await s.request(c, d);
      await refused(s.request(d, c), "pending_talk_request_pair");
      // One open request for each asker, whether the first or the second is held.
      await refused(s.request(a, c), "pending_talk_request_requester");
      await refused(s.request(c, a, "pending", true), "pending_talk_request_requester");
      // An ended one does not count, and several may wait for one recipient.
      await s.request(a, c, "withdrawn_closed");
      await s.request(d, a);
      await refused(s.request(a, d, "closed"), "talk_requests_status_check");
      await refused(s.pool.query("UPDATE talk_requests SET held = false WHERE held"), "talk_requests_guard");
    } finally { await s.close(); }
  });

  // F-T-041-1883: the locks it holds before its COMMIT, read from pg_locks. Reading and referring are not counted.
  it("locks no table but talk_requests against writers", async () => {
    const sql = await readFile(new URL(MIGRATION, MIGRATIONS), "utf8");
    const s = await at030();
    const db = await s.pool.connect();
    try {
      await db.query("BEGIN");
      await db.query(sql);
      const { rows } = await db.query<{ relname: string }>(`SELECT DISTINCT t.relname FROM pg_locks l
        JOIN pg_class t ON t.oid = l.relation WHERE l.pid = pg_backend_pid() AND t.relnamespace = $1::regnamespace
        AND t.relkind = 'r' AND l.mode NOT IN ('AccessShareLock', 'RowShareLock')`, [s.schema]);
      expect(rows.map((row) => row.relname)).toEqual(["talk_requests"]);
    } finally {
      await db.query("ROLLBACK");
      db.release();
      await s.close();
    }
  });

  it("takes the table lock first and waits for an older server's write", async () => {
    const sql = await readFile(new URL(MIGRATION, MIGRATIONS), "utf8");
    expect(sql.replace(/--[^\n]*/g, "").trim().split(";")[0]).toBe("LOCK TABLE talk_requests IN ACCESS EXCLUSIVE MODE");
    const s = await at030();
    const writer = await s.pool.connect();
    try {
      await s.request(await s.account(), await s.account());
      await writer.query("BEGIN");
      // The block of the older server (safety/routes.ts).
      await writer.query("UPDATE talk_requests SET status = 'withdrawn_block', closed_at = created_at");
      const migrating = migrate(s.pool);
      await expect.poll(async () => (await s.owner.query(
        `SELECT l.mode FROM pg_locks l JOIN pg_class t ON t.oid = l.relation
         WHERE NOT l.granted AND t.relnamespace = $1::regnamespace AND t.relname = 'talk_requests'`, [s.schema])).rows,
      { timeout: 15_000, interval: 20 }).toEqual([{ mode: "AccessExclusiveLock" }]);
      await writer.query("COMMIT");
      await migrating;
      expect((await s.rows()).map((row) => [row.status, row.held])).toEqual([["withdrawn_block", false]]);
    } finally { writer.release(); await s.close(); }
  });
});
