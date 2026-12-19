import { afterEach, expect, it, vi } from "vitest";
import { liveKitMedia, retryRoomCleanup } from "./rooms/media.js";
import { reconcileAcceptedCalls } from "./calls/routes.js";
import { readConfig } from "./config.js";
import { isolatedDatabase } from "./test-db.js";
import type { Services } from "./services.js";

const media = liveKitMedia(readConfig({ NODE_ENV:"test", DEPLOY_ENV:"test" }));
const reply = (body: unknown) => vi.stubGlobal("fetch", async () => Response.json(body));
afterEach(() => { vi.unstubAllGlobals(); });

for (const extra of [{ code: "unavailable", msg: "upstream unavailable" }, { rooms: [], participants: [] }]) {
  it("401 rejects ListRooms mixed envelope " + JSON.stringify(extra), async () => {
    reply({ rooms: [], ...extra });
    await expect(media.rooms(["call_a"])).rejects.toThrow();
  });
  it("401 rejects ListParticipants mixed envelope " + JSON.stringify(extra), async () => {
    reply({ participants: [], ...extra });
    await expect(media.participants("call_a")).rejects.toThrow();
  });
  it("401 occupied refuses mixed envelope " + JSON.stringify(extra), async () => {
    reply({ participants: [], ...extra });
    await expect(media.occupied("call_a")).rejects.toMatchObject({ status: 503 });
  });
}

it("403 duplicate matching generations preserve T-016 pending attempts and postpone cleanup", async () => {
  const db = await isolatedDatabase();
  const services = { pool: db.pool, config: db.config, media, warnRoomCleanup: vi.fn() } as unknown as Services;
  try {
    await db.pool.query(`
      INSERT INTO accounts (id,handle,terms_version,declared_adult)
        VALUES ('a','astrax','2026-12-16',true), ('b','astray','2026-12-16',true);
      INSERT INTO friendships (id, account_a, account_b, since) VALUES ('fr','a','b',now());
      INSERT INTO calls (id,friendship_id,caller,callee,state,created_at,ring_expires_at,accepted_at,room_retry_at)
        VALUES ('live','fr','a','b','accepted',now(),now(),now(),now()),
               ('old','fr','a','b','ended',now(),now(),now(),now());
      INSERT INTO room_cleanup (call_id) VALUES ('old');
      INSERT INTO room_provisioning (call_id,nonce,kind,state)
        VALUES ('old','old','accept','ambiguous'),('live','live','accept','ambiguous');
    `);
    const fetch = vi.fn(async (url, req) => {
      expect(String(url)).toMatch(/ListRooms$/);
      const [name] = JSON.parse(req.body).names;
      return Response.json({ rooms: [{ name, sid:"RM_1", metadata:name }, { name, sid:"RM_2", metadata:"other" }] });
    });
    vi.stubGlobal("fetch", fetch);
    await expect(media.probe("live")).rejects.toMatchObject({ status: 503 });
    await reconcileAcceptedCalls(services);
    await retryRoomCleanup(services);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect((await db.pool.query("SELECT call_id,state,attempts FROM room_provisioning ORDER BY call_id")).rows)
      .toEqual([{call_id:"live",state:"ambiguous",attempts:1},{call_id:"old",state:"ambiguous",attempts:0}]);
    expect((await db.pool.query("SELECT attempts FROM room_cleanup")).rows).toEqual([{ attempts:1 }]);
  } finally { await db.close(); }
});
