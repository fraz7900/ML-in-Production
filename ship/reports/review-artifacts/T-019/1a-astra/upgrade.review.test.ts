// In 8eaabaa services/backend/src with MIGRATION pointing to d27f1c5 migration 010
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { isolatedDatabase } from "./test-db.js";

it("preserves an existing room, cleanup and ambiguous attempt through migration 010", async () => {
  const db = await isolatedDatabase();
  const query = (s: string) => db.pool.query(s);
  try {
    await query(`
      INSERT INTO accounts (id,handle,terms_version,declared_adult)
        VALUES ('a','astrax','2026-12-16',true), ('b','astray','2026-12-16',true);
      INSERT INTO friendships (id, account_a, account_b, since) VALUES ('fr','a','b',now());
      INSERT INTO calls (id,friendship_id,caller,callee,state,created_at,ring_expires_at,accepted_at,room_ready_at,room_provisioned_once)
        VALUES ('live','fr','a','b','accepted',now(),now(),now(),now(),true),
               ('old','fr','a','b','ended',now(),now(),now(),NULL,false);
      INSERT INTO room_cleanup (call_id,attempts,alerted) VALUES ('old',9,true);
      INSERT INTO room_provisioning (call_id,nonce,kind,state) VALUES ('old','abc','accept','ambiguous');
    `);
    const rows = async () => (await query("SELECT * FROM room_reconciliation")).rows;
    const before = await rows();
    expect(before).toMatchObject([{ call_id: "old", attempts: 9, alerted: true, nonce: "abc" }]);
    await query(await readFile(process.env.MIGRATION!, "utf8"));
    expect(await rows()).toEqual(before);
    expect((await query("SELECT id, room_ready_at IS NOT NULL AS ready,room_nonce,room_sid FROM calls ORDER BY id")).rows)
      .toEqual([{ id: "live", ready: true, room_nonce: null, room_sid: null },
        { id: "old", ready: false, room_nonce: null, room_sid: null }]);
    expect((await query("SELECT stale_sid FROM room_cleanup")).rows).toEqual([{ stale_sid: null }]);
  } finally { await db.close(); }
});
