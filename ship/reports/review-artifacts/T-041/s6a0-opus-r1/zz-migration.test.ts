// Review only: migration 031 beside a running server, its locks, the way back, and the talk key against every other key.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { Pool, type PoolClient } from "pg";
import { describe, expect, it } from "vitest";

import { lockAccountForStatus, lockCallKey, lockNoticeKey, lockPairKeys, lockTalkKeys, migrate } from "./db.js";
import { isolatedDatabase } from "./test-db.js";

const DIR = new URL("../migrations/", import.meta.url);
async function at030() {
  const db = await isolatedDatabase();
  const url = new URL(db.config.DATABASE_URL);
  url.searchParams.delete("options");
  const schema = `migration_${randomUUID().replaceAll("-", "")}`;
  const owner = new Pool({ connectionString: url.href });
  const pool = new Pool({ connectionString: url.href, options: `-c search_path=${schema}` });
  await owner.query(`CREATE SCHEMA ${schema}`);
  await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
  for (const file of (await readdir(DIR)).sort().filter((name) => name < "031")) {
    await pool.query(await readFile(new URL(file, DIR), "utf8"));
    await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
  }
  const account = async () => {
    const id = `acct_${randomUUID().replaceAll("-", "")}`;
    await pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $2, '2026-12-16', true)", [id, id.slice(0, 24)]);
    return id;
  };
  const request = (a: string, b: string, db: Pool | PoolClient = pool) => db.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language,
      prompt_id, idempotency_key, created_at, expires_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4, now(), now() + interval '1 minute')`,
    [`treq_${randomUUID().replaceAll("-", "")}`, a, b, randomUUID()]);
  const close = async () => { await pool.end(); await owner.query(`DROP SCHEMA ${schema} CASCADE`); await owner.end(); await db.close(); };
  return { pool, owner, schema, account, request, close };
}
const describeTable = async (pool: Pool) => ({
  constraints: (await pool.query("SELECT conname, pg_get_constraintdef(oid) AS def, convalidated FROM pg_constraint WHERE conrelid = 'talk_requests'::regclass ORDER BY 1")).rows,
  triggers: (await pool.query("SELECT tgname, tgenabled, pg_get_functiondef(tgfoid) AS def FROM pg_trigger WHERE tgrelid = 'talk_requests'::regclass AND NOT tgisinternal")).rows,
  indexes: (await pool.query("SELECT indexrelid::regclass::text AS name, indisvalid FROM pg_index WHERE indrelid = 'talk_requests'::regclass ORDER BY 1")).rows,
  fks: (await pool.query("SELECT conname, conrelid::regclass::text AS t FROM pg_constraint WHERE confrelid = 'talk_requests'::regclass")).rows,
});

describe("031, review", { timeout: 60_000 }, () => {
  it("locks no other table; the rules of 026 are the same but for the status list", async () => {
    const s = await at030();
    try {
      const before = await describeTable(s.pool);
      const db = await s.pool.connect();
      await db.query("BEGIN");
      await db.query(await readFile(new URL("031_talk_asking.sql", DIR), "utf8"));
      const locks = (await db.query(`SELECT c.relname, c.relkind, array_agg(DISTINCT l.mode) AS modes FROM pg_locks l JOIN pg_class c ON c.oid = l.relation
        WHERE l.pid = pg_backend_pid() AND c.relnamespace = $1::regnamespace GROUP BY 1, 2 ORDER BY 1`, [s.schema])).rows;
      await db.query("COMMIT");
      db.release();
      console.log("LOCKS", JSON.stringify(locks));
      const after = await describeTable(s.pool);
      const drop = (list: Array<{ conname: string }>) => list.filter((row) => row.conname !== "talk_requests_status_check");
      expect(drop(after.constraints)).toEqual(drop(before.constraints));
      expect(after.constraints.length).toBe(before.constraints.length);
      expect(after.triggers).toEqual(before.triggers);
      expect(after.fks).toEqual(before.fks);
      console.log("INDEXES", JSON.stringify(after.indexes));
      expect(locks.filter((row) => row.relkind === "r").map((row) => row.relname)).toEqual(["talk_requests"]);
    } finally { await s.close(); }
  });

  it("a long transaction of the older server: the block route queues behind the waiting migration", async () => {
    const s = await at030();
    const reader = await s.pool.connect();
    try {
      await reader.query("BEGIN");
      await reader.query("SELECT 1 FROM talk_requests");
      const migrating = migrate(s.pool);
      await expect.poll(async () => (await s.owner.query("SELECT 1 FROM pg_locks l JOIN pg_class t ON t.oid = l.relation WHERE NOT l.granted AND t.relnamespace = $1::regnamespace", [s.schema])).rowCount,
        { timeout: 15_000, interval: 20 }).toBe(1);
      const started = Date.now();
      const block = s.pool.query("UPDATE talk_requests SET status = 'withdrawn_block', closed_at = created_at WHERE status = 'pending'").then(() => Date.now() - started);
      await new Promise((done) => { setTimeout(done, 700); });
      await reader.query("COMMIT");
      console.log("BLOCK WAITED ms", await block);
      await migrating;
    } finally { reader.release(); await s.close(); }
  });

  it("two pending requests of one asker stop the migration whole; after they end it goes through", async () => {
    const s = await at030();
    try {
      const [a, b, c] = [await s.account(), await s.account(), await s.account()];
      await s.request(a, b);
      await s.request(a, c);
      await expect(migrate(s.pool)).rejects.toMatchObject({ code: "23505" });
      expect((await s.pool.query("SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'talk_requests' AND column_name = 'held'", [s.schema])).rowCount).toBe(0);
      expect((await s.pool.query("SELECT 1 FROM schema_migrations WHERE filename LIKE '031%'")).rowCount).toBe(0);
      await s.pool.query("UPDATE talk_requests SET status = 'expired', closed_at = now()");
      await migrate(s.pool);
    } finally { await s.close(); }
  });

  it("the way back: the older loader and the older statements on the newer schema", async () => {
    const s = await at030();
    try {
      await migrate(s.pool);
      const [a, b] = [await s.account(), await s.account()];
      await s.request(a, b); // names no new column
      await s.pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key, created_at, expires_at, held)
        VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4, now(), now() + interval '1 minute', true)`, [`treq_${randomUUID().replaceAll("-", "")}`, b, a, randomUUID()]);
      const ended = await s.pool.query(`UPDATE talk_requests SET status = CASE WHEN expires_at <= clock_timestamp() THEN 'expired' ELSE 'withdrawn_block' END,
        closed_at = GREATEST(clock_timestamp(), created_at)
        WHERE status = 'pending' AND ((requester = $1 AND recipient = $2) OR (requester = $2 AND recipient = $1))`, [a, b]);
      expect(ended.rowCount).toBe(2);
    } finally { await s.close(); }
  });

  it("the talk keys never meet another kind of key, and keep their order beside each other", async () => {
    const s = await isolatedDatabase();
    const account = async () => {
      const id = `acct_${randomUUID()}`;
      await s.pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $2, '2026-12-16', true)", [id, id.slice(0, 24)]);
      return id;
    };
    const [a, b, c] = [await account(), await account(), await account()];
    const [x, y] = [await s.pool.connect(), await s.pool.connect()];
    try {
      const others: Array<[string, (db: PoolClient) => Promise<unknown>]> = [
        ["pair shared", (db) => lockPairKeys(db, [a, b], "shared")], ["pair exclusive", (db) => lockPairKeys(db, [a, b], "exclusive")],
        ["call exclusive", (db) => lockCallKey(db, [a, b], "exclusive")], ["notice", (db) => lockNoticeKey(db, [a, b])],
        ["account exclusive", (db) => lockAccountForStatus(db, a)], ["replacement", (db) => db.query("SELECT pg_advisory_xact_lock(0, 0)")],
        ["migration", (db) => db.query("SELECT pg_advisory_xact_lock(786195022)")],
        ["send fence", (db) => db.query("SELECT pg_advisory_xact_lock(hashtextextended('room_send:' || $1::text, 0))", [a])],
      ];
      for (const [name, take] of others) {
        await x.query("BEGIN"); await y.query("BEGIN");
        await y.query("SET LOCAL lock_timeout = '1500ms'");
        await lockTalkKeys(x, a, b);
        await take(y).catch((error: unknown) => { throw new Error(`${name} meets the talk key: ${String(error)}`); });
        await x.query("ROLLBACK"); await y.query("ROLLBACK");
      }
      // Three pairs in a circle, both ways round, 40 rounds: nobody is ended as a deadlock.
      let ended = 0;
      const pairs = [[a, b], [b, c], [c, a], [b, a], [c, b], [a, c]] as const;
      for (let round = 0; round < 40; round++) {
        await Promise.all(pairs.map(async ([p, q]) => {
          const db = await s.pool.connect();
          try { await db.query("BEGIN"); await lockPairKeys(db, [p, q], "shared"); await lockTalkKeys(db, p, q); await db.query("COMMIT"); ended++; }
          catch (error) { await db.query("ROLLBACK"); throw error; } finally { db.release(); }
        }));
      }
      expect(ended).toBe(240);
    } finally { x.release(); y.release(); await s.close(); }
  });
});
