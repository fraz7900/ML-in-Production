import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import { newOpaqueId } from "@yaarian/shared";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { readConfig } from "./config.js";
import { migrate, transact } from "./db.js";
import { liveKitMedia, reserveProvisioning, sendFenced, type Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-019.1a (design 3 and 4.1): the room generation columns, and the transport against the real LiveKit.

async function insertCall(client: Pool | PoolClient, state = "accepted"): Promise<string> {
  const [a, b] = [newOpaqueId("acct"), newOpaqueId("acct")].sort((x, y) => (x < y ? -1 : 1)) as [string, string];
  const friendship = newOpaqueId("fr");
  const call = newOpaqueId("call");
  for (const id of [a, b]) {
    await client.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1,$2,'2026-12-16',true)",
      [id, `gen_${randomUUID().slice(0, 12)}`]);
  }
  await client.query("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1,$2,$3,clock_timestamp())",
    [friendship, a, b]);
  await client.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
    VALUES ($1,$2,$3,$4,$5,clock_timestamp(),clock_timestamp() + interval '60 seconds',clock_timestamp())`,
  [call, friendship, a, b, state]);
  return call;
}

describe.skipIf(skipDbTests)("room generation (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let media: Media;
  const opened: string[] = [];

  beforeAll(async () => {
    db = await isolatedDatabase();
    media = liveKitMedia(db.config);
  }, 15_000);

  afterAll(async () => {
    try {
      await Promise.all(opened.map((name) => media.close(name, [])));
    } finally {
      await db?.close();
    }
  }, 15_000);

  const acceptedCall = () => insertCall(db.pool);

  it("adds nullable generation columns, empty for existing calls and cleanup rows", async () => {
    const { rows } = await db.pool.query<{ table_name: string; column_name: string; is_nullable: string; data_type: string }>(`
      SELECT table_name, column_name, is_nullable, data_type FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND (table_name, column_name) IN (('calls','room_nonce'), ('calls','room_sid'), ('room_cleanup','stale_sid'))
      ORDER BY table_name, column_name`);
    expect(rows).toEqual([
      { table_name: "calls", column_name: "room_nonce", is_nullable: "YES", data_type: "text" },
      { table_name: "calls", column_name: "room_sid", is_nullable: "YES", data_type: "text" },
      { table_name: "room_cleanup", column_name: "stale_sid", is_nullable: "YES", data_type: "text" },
    ]);
    const id = await acceptedCall();
    expect((await db.pool.query("SELECT room_nonce, room_sid FROM calls WHERE id = $1", [id])).rows)
      .toEqual([{ room_nonce: null, room_sid: null }]);
  });

  it("reserveProvisioning clears the retained generation together with room_ready_at", async () => {
    const id = await acceptedCall();
    await db.pool.query(`UPDATE calls SET room_ready_at = clock_timestamp(), room_provisioned_once = true,
      room_nonce = 'room_old', room_sid = 'RM_old' WHERE id = $1`, [id]);
    const attempt = await transact(db.pool, (client: PoolClient) => reserveProvisioning(client, id, "repair"));
    expect(attempt).toMatchObject({ kind: "repair", state: "sending" });
    expect((await db.pool.query("SELECT room_ready_at, room_nonce, room_sid FROM calls WHERE id = $1", [id])).rows)
      .toEqual([{ room_ready_at: null, room_nonce: null, room_sid: null }]);
  });

  it("against the real LiveKit: CreateRoom, the probe and ListRooms agree on one SID", async () => {
    const name = `call_t019_1a_${randomUUID()}`;
    opened.push(name);
    const sid = await media.open(name, "room_nonce_1");
    expect(sid).toMatch(/^RM_/);
    expect(await media.probe(name)).toEqual({ nonce: "room_nonce_1", sid });
    expect(await media.rooms([name])).toEqual([{ name, sid, metadata: "room_nonce_1" }]);
    expect((await media.rooms([])).find((room) => room.name === name)?.sid).toBe(sid);
    expect(await media.rooms([`${name}_absent`])).toEqual([]);
    expect(await media.participants(name)).toEqual([]);
    // Removing a participant who is not there is an inconclusive failure, never a silent success.
    await expect(media.remove(name, "cp_nobody")).rejects.toThrow();
    await media.close(name, []);
    expect(await media.probe(name)).toBeNull();
    expect(await media.rooms([name])).toEqual([]);
  });

  // LiveKit v1.14.1 answers an absent room with 200 and an empty list (raw-empty.out), so an empty participant list
  // alone never proves a room is gone: a caller that needs absence must also list rooms.
  it("F-T-019-457 against the real LiveKit, participants() of a never-created room is an empty list", async () => {
    expect(await media.participants(`call_t019_1a_never_${newOpaqueId("r")}`)).toEqual([]);
  });

  it("F-T-019-451 sendFenced hands the CreateRoom SID back to its caller", async () => {
    const id = await acceptedCall();
    const attempt = await transact(db.pool, (client: PoolClient) => reserveProvisioning(client, id, "accept"));
    const fake = { open: async () => "RM_created" } as unknown as Media;
    expect(await sendFenced({ pool: db.pool, media: fake }, id, attempt.nonce)).toEqual({ sid: "RM_created" });
    const failing = { open: async () => { throw new Error("uncertain"); } } as unknown as Media;
    expect(await sendFenced({ pool: db.pool, media: failing }, id, attempt.nonce)).toMatchObject({ error: expect.any(Error) });
  });
});

describe.skipIf(skipDbTests)("F-T-019-452 migration 010 on a database that already has calls and cleanup rows", () => {
  const url = new URL(readConfig().DATABASE_URL);
  const schema = `gen_mig_${newOpaqueId("s").slice(-10).toLowerCase().replaceAll("-", "_")}`;
  let owner: Pool;
  let pool: Pool;

  beforeAll(async () => {
    // The database the other suites use; they create it on first use, so do the same here.
    url.searchParams.delete("options");
    url.pathname = "/postgres";
    const admin = new Pool({ connectionString: url.href });
    try {
      if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_t009_test'")).rowCount) {
        await admin.query("CREATE DATABASE yaarian_t009_test").catch(() => undefined);
      }
    } finally {
      await admin.end();
    }
    url.pathname = "/yaarian_t009_test";
    owner = new Pool({ connectionString: url.href });
    await owner.query(`CREATE SCHEMA ${schema}`);
    url.searchParams.set("options", `-c search_path=${schema}`);
    pool = new Pool({ connectionString: url.href });
  }, 15_000);

  afterAll(async () => {
    await pool?.end();
    await owner?.query(`DROP SCHEMA ${schema} CASCADE`);
    await owner?.end();
  }, 15_000);

  it("keeps existing calls, cleanup rows and ambiguous attempts, adds only null generation columns, and a second migrate() is a no-op", async () => {
    const directory = new URL("../migrations/", import.meta.url);
    const files = (await readdir(directory)).filter((name) => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort();
    // Not "the last file": a later migration must not break this test (F-T-019-551).
    expect(files).toContain("010_room_generation.sql");
    await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
    for (const file of files.filter((name) => name < "010")) {
      await pool.query(await readFile(new URL(file, directory), "utf8"));
      await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
    }
    const live = await insertCall(pool);
    await pool.query("UPDATE calls SET room_ready_at = clock_timestamp(), room_provisioned_once = true WHERE id = $1", [live]);
    const ended = await insertCall(pool, "ended");
    await pool.query("INSERT INTO room_cleanup (call_id, attempts, alerted) VALUES ($1, 9, true)", [ended]);
    // F-T-019-501/552: an ended call's uncertain CreateRoom attempt is the record an operator reconciles from.
    await pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, 'room_abc', 'accept', 'ambiguous')", [ended]);
    const calls = async () => (await pool.query(
      `SELECT id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at, room_ready_at,
        room_retry_at, room_provisioned_once, latest_token_exp_at FROM calls ORDER BY id`)).rows as object[];
    const attempts = async () => (await pool.query(
      `SELECT call_id, nonce, kind, state, attempts, alerted, started_at, updated_at, released_at
        FROM room_provisioning ORDER BY call_id`)).rows;
    const view = async () => (await pool.query(`SELECT call_id, call_state, provisioning_state, kind, nonce, started_at,
      updated_at, attempts, cleanup_since, alerted, status FROM room_reconciliation ORDER BY call_id`)).rows;
    const generation = async () => (await pool.query("SELECT id, room_nonce, room_sid FROM calls ORDER BY id")).rows;
    const cleanup = async () => (await pool.query("SELECT call_id, attempts, alerted, stale_sid FROM room_cleanup")).rows;
    const [callsBefore, attemptsBefore, viewBefore] = [await calls(), await attempts(), await view()];
    expect(attemptsBefore).toMatchObject([{ call_id: ended, nonce: "room_abc", kind: "accept", state: "ambiguous" }]);
    expect(viewBefore).toMatchObject([{ call_id: ended, nonce: "room_abc", provisioning_state: "ambiguous",
      attempts: 9, alerted: true, status: "cleanup_awaiting_create" }]);

    await migrate(pool);
    expect(await calls()).toEqual(callsBefore);
    expect(await attempts()).toEqual(attemptsBefore);
    expect(await view()).toEqual(viewBefore);
    expect(await generation()).toEqual([live, ended].sort().map((id) => ({ id, room_nonce: null, room_sid: null })));
    expect(await cleanup()).toEqual([{ call_id: ended, attempts: 9, alerted: true, stale_sid: null }]);
    await migrate(pool);
    expect(await attempts()).toEqual(attemptsBefore);
    expect(await view()).toEqual(viewBefore);
    expect(await cleanup()).toEqual([{ call_id: ended, attempts: 9, alerted: true, stale_sid: null }]);
  });
});
