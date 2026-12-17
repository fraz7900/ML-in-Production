import { RoomServiceClient, ServerError } from "livekit-server-sdk";
import type { PoolClient } from "pg";

import type { Config } from "../config.js";
import { one, transact } from "../db.js";
import type { Deliver } from "../delivery.js";
import { HttpError } from "../http.js";
import type { Services } from "../services.js";

export interface Media {
  open(callId: string): Promise<void>;
  occupied(callId: string): Promise<boolean>;
  close(callId: string, identities: string[]): Promise<void>;
}

export function liveKitMedia(config: Config): Media {
  const client = new RoomServiceClient(config.LIVEKIT_URL, config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET,
    { requestTimeout: 2, failover: false });
  async function confirmedAbsent(callId: string, error: unknown): Promise<boolean> {
    if (!(error instanceof ServerError) || error.status !== 404 || error.code !== "not_found") return false;
    try {
      return (await client.listRooms([callId])).length === 0;
    } catch {
      return false;
    }
  }
  return {
    async open(callId) {
      await client.createRoom({ name: callId, maxParticipants: 2, emptyTimeout: 60 });
    },
    async occupied(callId) {
      try {
        return (await client.listParticipants(callId)).length > 0;
      } catch (error) {
        if (await confirmedAbsent(callId, error)) return false;
        throw new HttpError(503, "internal");
      }
    },
    async close(callId, identities) {
      await Promise.allSettled(identities.map((identity) => client.removeParticipant(callId, identity)));
      try {
        await client.deleteRoom(callId);
      } catch (error) {
        if (!await confirmedAbsent(callId, error)) throw error;
      }
    },
  };
}

async function cleanRoom({ pool, media }: Pick<Services, "pool" | "media">, callId: string): Promise<void> {
  await transact(pool, async (db) => {
    if (!await one(db, `SELECT 1 FROM room_cleanup
      WHERE call_id = $1 AND retry_at <= clock_timestamp() FOR UPDATE`, [callId])) return;
    const { rows } = await db.query<{ identity: string }>("SELECT identity FROM call_participants WHERE call_id = $1", [callId]);
    try {
      await media.close(callId, rows.map((row) => row.identity));
    } catch {
      await db.query(`UPDATE room_cleanup SET attempts = attempts + 1, confirmed = false,
        retry_at = clock_timestamp() + least(attempts + 1, 30) * interval '1 second' WHERE call_id = $1`, [callId]);
      return;
    }
    const recheck = await one(db, `UPDATE room_cleanup SET confirmed = true, retry_at = recheck_after
      WHERE call_id = $1 AND recheck_after > clock_timestamp() AND NOT confirmed RETURNING call_id`, [callId]);
    if (!recheck) await db.query("DELETE FROM room_cleanup WHERE call_id = $1", [callId]);
  });
}

export async function queueRoomCleanup(db: PoolClient, deliver: Deliver, services: Services, callId: string,
  provisioningUnconfirmed = false): Promise<void> {
  // An aborted create request can still finish on LiveKit. Recheck once after that request has had time to settle.
  await db.query(`INSERT INTO room_cleanup (call_id, recheck_after)
    VALUES ($1, CASE WHEN $2 THEN clock_timestamp() + interval '5 seconds' END) ON CONFLICT DO NOTHING`,
  [callId, provisioningUnconfirmed]);
  deliver(() => cleanRoom(services, callId));
}

export async function retryRoomCleanup(services: Pick<Services, "pool" | "media">): Promise<void> {
  const { rows } = await services.pool.query<{ call_id: string }>(`
    SELECT call_id FROM room_cleanup WHERE retry_at <= clock_timestamp() ORDER BY retry_at LIMIT 10
  `);
  for (const { call_id } of rows) await cleanRoom(services, call_id);
}

export async function confirmRoomCleanup(services: Services, callId: string): Promise<void> {
  if (await one(services.pool, "SELECT 1 FROM room_cleanup WHERE call_id = $1 AND NOT confirmed", [callId])) {
    throw new HttpError(503, "internal");
  }
}
