import { newOpaqueId } from "@yaarian/shared";
import { RoomServiceClient, ServerError } from "livekit-server-sdk";
import type { PoolClient } from "pg";

import type { Config } from "../config.js";
import { one, transact } from "../db.js";
import type { Deliver } from "../delivery.js";
import { HttpError } from "../http.js";
import type { Services } from "../services.js";

export class RoomCreateNotSent extends Error {}

function failedBeforeSend(error: unknown): boolean {
  if (error instanceof AggregateError) {
    return error.errors.length > 0 && error.errors.every(failedBeforeSend);
  }
  if (!(error instanceof Error) || error instanceof ServerError) return false;
  if ("code" in error && ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"].includes(String(error.code))) return true;
  return failedBeforeSend(error.cause);
}

export interface Media {
  probe(callId: string): Promise<{ nonce: string } | null>;
  open(callId: string, nonce: string): Promise<void>;
  occupied(callId: string): Promise<boolean>;
  close(callId: string, identities: string[]): Promise<void>;
}

export function liveKitMedia(config: Config): Media {
  const client = new RoomServiceClient(config.LIVEKIT_URL, config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET,
    { requestTimeout: 2, failover: false });
  async function probe(callId: string) {
    const room = (await client.listRooms([callId])).find((room) => room.name === callId);
    return room ? { nonce: room.metadata } : null;
  }
  async function confirmedAbsent(callId: string, error: unknown): Promise<boolean> {
    if (!(error instanceof ServerError) || error.status !== 404 || error.code !== "not_found") return false;
    try {
      return await probe(callId) === null;
    } catch {
      return false;
    }
  }
  return {
    probe,
    async open(callId, nonce) {
      const room = await client.createRoom({ name: callId, maxParticipants: 2, emptyTimeout: 60, metadata: nonce })
        .catch((error: unknown) => {
          if (failedBeforeSend(error)) throw new RoomCreateNotSent();
          throw error;
        });
      if (room.name !== callId || room.metadata !== nonce) throw new HttpError(503, "internal");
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
      if (await probe(callId)) throw new HttpError(503, "internal");
    },
  };
}

export interface Provisioning {
  nonce: string;
  kind: "accept" | "repair";
}

// Provisioning changes serialize on the call row. Only the request that commits
// the reservation may send CreateRoom, once.
export function pendingProvisioning(db: PoolClient, callId: string) {
  return one<Provisioning>(db, "SELECT nonce, kind FROM room_provisioning WHERE call_id = $1", [callId]);
}

export async function reserveProvisioning(db: PoolClient, callId: string, kind: Provisioning["kind"]) {
  const nonce = newOpaqueId("room");
  await db.query("INSERT INTO room_provisioning (call_id, nonce, kind) VALUES ($1,$2,$3)", [callId, nonce, kind]);
  await db.query("UPDATE calls SET room_ready_at = NULL, room_retry_at = clock_timestamp() + interval '2 seconds' WHERE id = $1",
    [callId]);
  return { nonce, kind };
}

type CleanupServices = Pick<Services, "pool" | "media" | "config" | "warnRoomCleanup">;

async function postponeCleanup(db: PoolClient, { config }: CleanupServices, callId: string): Promise<boolean> {
  const row = await one<{ warn: boolean }>(db, `
    UPDATE room_cleanup SET attempts = attempts + 1,
      retry_at = clock_timestamp() + least(attempts + 1, 30) * interval '1 second'
    WHERE call_id = $1
    RETURNING NOT alerted AND (attempts >= $2 OR
      created_at <= clock_timestamp() - $3 * interval '1 second') AS warn
  `, [callId, config.ROOM_CLEANUP_ALERT_ATTEMPTS, config.ROOM_CLEANUP_ALERT_AGE_SECONDS]);
  if (row?.warn) await db.query("UPDATE room_cleanup SET alerted = true WHERE call_id = $1", [callId]);
  return row?.warn === true;
}

async function lockCleanup(db: PoolClient, callId: string) {
  await db.query("SELECT id FROM calls WHERE id = $1 FOR UPDATE", [callId]);
  return one(db, "SELECT 1 FROM room_cleanup WHERE call_id = $1 AND retry_at <= clock_timestamp() FOR UPDATE", [callId]);
}

async function cleanRoom(services: CleanupServices, callId: string): Promise<void> {
  const { pool, media } = services;
  const observation = await transact(pool, async (db) => {
    if (!await lockCleanup(db, callId)) return;
    const pending = await pendingProvisioning(db, callId);
    if (pending) {
      // Preserve the proof of arrival before making a destructive RPC.
      const room = await media.probe(callId).catch(() => undefined);
      if (room?.nonce === pending.nonce) {
        await db.query("DELETE FROM room_provisioning WHERE call_id = $1", [callId]);
      } else if (room === null) {
        // Keep the fence while a late CreateRoom could admit an issued token.
        const expired = await one(db, `
          SELECT 1 FROM calls c JOIN room_cleanup r ON r.call_id = c.id
          WHERE c.id = $1 AND c.state NOT IN ('ringing', 'accepted')
            AND clock_timestamp() >= COALESCE(c.latest_token_exp_at, r.created_at + interval '60 seconds')
              + interval '5 seconds'
        `, [callId]);
        if (expired) {
          await db.query("DELETE FROM room_provisioning WHERE call_id = $1", [callId]);
          await db.query("DELETE FROM room_cleanup WHERE call_id = $1", [callId]);
          return;
        }
        return { remove: false, warn: await postponeCleanup(db, services, callId) };
      }
    }
    return { remove: true, warn: false };
  });
  if (observation?.warn) services.warnRoomCleanup();
  if (!observation?.remove) return;
  const warn = await transact(pool, async (db) => {
    if (!await lockCleanup(db, callId)) return false;
    // Another worker may have probed in the gap. Preserve a just-arrived marker
    // for a later pass unless the first transaction already settled it.
    const pending = await pendingProvisioning(db, callId);
    if (pending) {
      const room = await media.probe(callId).catch(() => undefined);
      if (room === null || room?.nonce === pending.nonce) return postponeCleanup(db, services, callId);
    }
    const { rows } = await db.query<{ identity: string }>("SELECT identity FROM call_participants WHERE call_id = $1", [callId]);
    try {
      await media.close(callId, rows.map((row) => row.identity));
    } catch {
      return postponeCleanup(db, services, callId);
    }
    if (pending) return postponeCleanup(db, services, callId);
    await db.query("DELETE FROM room_cleanup WHERE call_id = $1", [callId]);
    return false;
  });
  if (warn) services.warnRoomCleanup();
}

export async function queueRoomCleanup(db: PoolClient, deliver: Deliver, services: Services, callId: string): Promise<boolean> {
  await db.query("INSERT INTO room_cleanup (call_id) VALUES ($1) ON CONFLICT DO NOTHING", [callId]);
  deliver.required(() => cleanRoom(services, callId));
  return Boolean(await pendingProvisioning(db, callId));
}

export async function retryRoomCleanup(services: CleanupServices): Promise<void> {
  const { rows } = await services.pool.query<{ call_id: string }>(`
    SELECT call_id FROM room_cleanup WHERE retry_at <= clock_timestamp() ORDER BY retry_at LIMIT 10
  `);
  for (const { call_id } of rows) await cleanRoom(services, call_id);
}

export async function confirmRoomCleanup(services: Services, callId: string): Promise<void> {
  if (await one(services.pool, "SELECT 1 FROM room_cleanup WHERE call_id = $1", [callId])) {
    throw new HttpError(503, "internal");
  }
}
