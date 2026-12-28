// The README's own query for an erased room that stays, run as written.
import { readFileSync } from "node:fs";

import { newOpaqueId } from "@yaarian/shared";
import { expect, it } from "vitest";

import { Delivery } from "@src/delivery.js";
import { createWorld, insertJoin } from "@src/join-fixtures.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { retryInbox } from "@src/rooms/join-check.js";
import type { Services } from "@src/services.js";
import { isolatedDatabase } from "@src/test-db.js";

it("lists the erased room that stays and nothing of a live call", async () => {
  const readme = readFileSync(new URL("../../projects/yaarian/services/backend/README.md", import.meta.url), "utf8");
  const query = readme.split("The room of an erased call is not in that view")[1]!.split("```sql\n")[1]!.split("```")[0]!;
  const db = await isolatedDatabase();
  try {
    const live = await createWorld(db.pool, "accepted");
    const join = await insertJoin(db.pool, live);
    await db.pool.query("UPDATE livekit_inbox SET alerted = true, retry_at = clock_timestamp() + interval '1 hour' WHERE event_id = $1", [join.id]);
    const erased = newOpaqueId("call");
    await db.pool.query("INSERT INTO call_refs (id) VALUES ($1)", [erased]);
    await db.pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid)
      VALUES ('EV_stuck', 'room_started', 0, $1, 'RM_stuck')`, [erased]);
    let alerts = 0;
    const services: Services = { pool: db.pool, config: db.config, delivery: new Delivery(undefined), rate: {} as Services["rate"],
      warnRoomCleanup: () => { alerts += 1; },
      media: { ...idleMedia, rooms: async () => [{ name: erased, sid: "RM_stuck", metadata: "" }], close: async () => undefined } };
    for (let i = 0; i < 6; i += 1) {
      await db.pool.query("UPDATE livekit_inbox SET retry_at = clock_timestamp() WHERE event_id = 'EV_stuck'");
      await retryInbox(services);
    }
    expect(alerts).toBe(1);
    const { rows } = await db.pool.query(query);
    expect(rows).toEqual([expect.objectContaining({ call_id: erased, kind: "room_started", work: "check", attempts: 6 })]);
  } finally {
    await db.close();
  }
});
