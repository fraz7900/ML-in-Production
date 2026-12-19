import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { transact } from "./db.js";
import { liveKitMedia, reserveProvisioning, type Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-019.1a (design 3 and 4.1): the room generation columns, and the transport against the real LiveKit.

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

  async function acceptedCall(): Promise<string> {
    const [a, b] = [newOpaqueId("acct"), newOpaqueId("acct")].sort((x, y) => (x < y ? -1 : 1)) as [string, string];
    const friendship = newOpaqueId("fr");
    const call = newOpaqueId("call");
    for (const id of [a, b]) {
      await db.pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1,$2,'2026-12-16',true)",
        [id, `gen_${randomUUID().slice(0, 12)}`]);
    }
    await db.pool.query("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1,$2,$3,clock_timestamp())",
      [friendship, a, b]);
    await db.pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
      VALUES ($1,$2,$3,$4,'accepted',clock_timestamp(),clock_timestamp() + interval '60 seconds',clock_timestamp())`,
    [call, friendship, a, b]);
    return call;
  }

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
});
