import { newOpaqueId } from "@yaarian/shared";
import { RoomServiceClient, ServerError } from "livekit-server-sdk";
import type { PoolClient } from "pg";
import { z } from "zod";

import type { Config } from "../config.js";
import { isQueryExpiry, one, transact } from "../db.js";
import type { Deliver } from "../delivery.js";
import { HttpError } from "../http.js";
import type { Services } from "../services.js";

export class RoomCreateNotSent extends Error {}
// The first connection to LiveKit failed before any request could have been sent.
class FirstHopFailure extends Error {}

const RPC_TIMEOUT_MS = 2_000;
const TWIRP_ROOM_SERVICE = "/twirp/livekit.RoomService/";
// LiveKit v1.14.1 always sends the list field, even when empty ({"rooms":[]}); a reply without it (an error
// envelope answered with 200, the other method's reply, {}) is malformed and must not read as "none".
const roomReply = z.object({ name: z.string().min(1), sid: z.string().min(1), metadata: z.string().default("") });
// The outer envelopes are strict: z.object would strip an error code or the other method's list next to an empty
// array and read it as "none". Entries still project only the fields we use (LiveKit adds many).
const roomsReply = z.strictObject({ rooms: z.array(roomReply) });
const participantReply = z.object({ identity: z.string().min(1), sid: z.string().min(1) });
const participantsReply = z.strictObject({ participants: z.array(participantReply) });
const errorReply = z.object({ code: z.string().optional() });

function failedBeforeSend(error: unknown): boolean {
  if (error instanceof AggregateError) {
    return error.errors.length > 0 && error.errors.every(failedBeforeSend);
  }
  if (!(error instanceof Error) || error instanceof ServerError) return false;
  if ("code" in error && ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"].includes(String(error.code))) return true;
  return failedBeforeSend(error.cause);
}

export interface RoomInfo {
  name: string;
  sid: string;
  metadata: string;
}

export interface Media {
  // The room named `callId` (its metadata is the provisioning nonce), or null when it is absent. `mayAsk` as for `close`.
  probe(callId: string, mayAsk?: () => boolean): Promise<{ nonce: string; sid: string } | null>;
  // CreateRoom; resolves with the new room's SID.
  open(callId: string, nonce: string): Promise<string>;
  occupied(callId: string): Promise<boolean>;
  // With `onlySid` (a stale-room repair) the room is deleted only if it is still that generation after the removals;
  // a replacement rejects instead (design 3 step 2). `mayAsk` is asked for every request when it is signed, directly
  // before it goes out: false rejects with HeldTooLong, and it does not go. One already on its way is not cut off.
  close(callId: string, identities: string[], onlySid?: string, mayAsk?: () => boolean): Promise<void>;
  // ListRooms: the named rooms that exist, or every room for an empty list. An error is never an empty list.
  rooms(names: string[]): Promise<RoomInfo[]>;
  // ListParticipants. An error or a malformed reply is never an empty list. An absent room answers 200 with an
  // empty list (LiveKit v1.14.1), so an empty list does not prove the room is gone: list rooms for that.
  participants(room: string): Promise<Array<{ identity: string; sid: string }>>;
  // RemoveParticipant by identity. Resolving only means LiveKit answered; callers re-list to learn the outcome.
  remove(room: string, identity: string): Promise<void>;
}

// Provisioning and cleanup requests go through this one transport. It never follows a redirect (a redirect is
// an uncertain outcome, not a second chance) and only a failed first connection counts as "not sent".
export function liveKitMedia(config: Config): Media {
  const signer = new RoomServiceClient(config.LIVEKIT_URL, config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  const origin = config.LIVEKIT_URL.replace(/^ws/, "http");

  async function rpc(method: string, grant: Parameters<typeof signer.authHeader>[0], body: object,
    mayAsk = () => true): Promise<unknown> {
    let response: Response;
    try {
      const signal = AbortSignal.timeout(RPC_TIMEOUT_MS);
      const headers = { "Content-Type": "application/json", ...await signer.authHeader(grant) };
      // After the signing, which takes time too, with nothing awaited between this and the request (F-T-041-1362).
      if (!mayAsk()) throw new HeldTooLong();
      response = await globalThis.fetch(`${origin}${TWIRP_ROOM_SERVICE}${method}`,
        { method: "POST", redirect: "manual", body: JSON.stringify(body), signal, headers });
    } catch (error) {
      throw failedBeforeSend(error) ? new FirstHopFailure() : error;
    }
    if (!response.ok) {
      const code = errorReply.safeParse(await response.json().catch(() => undefined));
      await response.body?.cancel().catch(() => undefined);
      throw new ServerError(method, `LiveKit ${method} failed`, response.status, code.success ? code.data.code : undefined);
    }
    return response.json();
  }

  async function rooms(names: string[], mayAsk?: () => boolean) {
    return roomsReply.parse(await rpc("ListRooms", { roomList: true }, { names }, mayAsk)).rooms;
  }
  async function probe(callId: string, mayAsk?: () => boolean) {
    const named = (await rooms([callId], mayAsk)).filter((candidate) => candidate.name === callId);
    // Two rooms with one name cannot be told apart by name: treat it as an uncertain probe.
    if (named.length > 1) throw new HttpError(503, "internal");
    const room = named[0];
    return room ? { nonce: room.metadata, sid: room.sid } : null;
  }
  async function confirmedAbsent(callId: string, error: unknown, mayAsk?: () => boolean): Promise<boolean> {
    if (!(error instanceof ServerError) || error.status !== 404 || error.code !== "not_found") return false;
    try {
      return await probe(callId, mayAsk) === null;
    } catch (failure) {
      if (failure instanceof HeldTooLong) throw failure;
      return false;
    }
  }
  return {
    probe,
    rooms,
    async participants(room) {
      return participantsReply.parse(await rpc("ListParticipants", { roomAdmin: true, room }, { room })).participants;
    },
    async remove(room, identity) {
      await rpc("RemoveParticipant", { roomAdmin: true, room }, { room, identity });
    },
    async open(callId, nonce) {
      let room: z.infer<typeof roomReply>;
      try {
        room = roomReply.parse(await rpc("CreateRoom", { roomCreate: true },
          { name: callId, maxParticipants: 2, emptyTimeout: 60, metadata: nonce }));
      } catch (error) {
        throw error instanceof FirstHopFailure ? new RoomCreateNotSent() : error;
      }
      if (room.name !== callId || room.metadata !== nonce) throw new HttpError(503, "internal");
      return room.sid;
    },
    async occupied(callId) {
      try {
        return participantsReply.parse(await rpc("ListParticipants", { roomAdmin: true, room: callId },
          { room: callId })).participants.length > 0;
      } catch (error) {
        if (await confirmedAbsent(callId, error)) return false;
        throw new HttpError(503, "internal");
      }
    },
    async close(callId, identities, onlySid, mayAsk) {
      const removals = await Promise.allSettled(identities.map((identity) =>
        rpc("RemoveParticipant", { roomAdmin: true, room: callId }, { room: callId, identity }, mayAsk)));
      // A removal that ran out of the time ends the pass here. Signing the next request could fail, and the pass would
      // then count as a failure of LiveKit (F-T-041-1661).
      if (removals.some((removal) => removal.status === "rejected" && removal.reason instanceof HeldTooLong)) {
        throw new HeldTooLong();
      }
      if (onlySid !== undefined) {
        const current = await probe(callId, mayAsk);
        if (!current) return;
        if (current.sid !== onlySid) throw new HttpError(503, "internal");
      }
      try {
        await rpc("DeleteRoom", { roomCreate: true }, { room: callId }, mayAsk);
      } catch (error) {
        if (!await confirmedAbsent(callId, error, mayAsk)) throw error;
      }
      if (await probe(callId, mayAsk)) throw new HttpError(503, "internal");
    },
  };
}

export interface Provisioning {
  nonce: string;
  kind: "accept" | "repair";
  state: "sending" | "ambiguous" | "released";
}

// Provisioning changes serialize on the call row. Only the request that commits
// the reservation may send CreateRoom, once. The row is the fence: it leaves only when the room's
// nonce is seen (the create arrived), when the create is known not to have been sent, or when an
// operator releases it. No clock ever removes it (README "Provisioning records").
export function pendingProvisioning(db: PoolClient, callId: string) {
  return one<Provisioning>(db, "SELECT nonce, kind, state FROM room_provisioning WHERE call_id = $1", [callId]);
}

export async function reserveProvisioning(db: PoolClient, callId: string, kind: Provisioning["kind"]) {
  const nonce = newOpaqueId("room");
  await db.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1,$2,$3,'sending')",
    [callId, nonce, kind]);
  // A new attempt starts a new generation: the retained nonce and SID are cleared with room_ready_at.
  await db.query(`UPDATE calls SET room_ready_at = NULL, room_nonce = NULL, room_sid = NULL,
    room_retry_at = clock_timestamp() + interval '2 seconds' WHERE id = $1`, [callId]);
  return { nonce, kind, state: "sending" as const };
}

// After an uncertain send outcome. Readers treat 'sending' and 'ambiguous' alike, so a failed write here is
// harmless; the label only tells an operator whether the sending process died mid-send.
export async function markProvisioningAmbiguous(services: Pick<Services, "pool">, callId: string, nonce: string) {
  await services.pool.query(`UPDATE room_provisioning SET state = 'ambiguous', updated_at = clock_timestamp()
    WHERE call_id = $1 AND nonce = $2 AND state = 'sending'`, [callId, nonce]).catch(() => undefined);
}

// An accepted call's record that is still uncertain after a pass: count the pass and report whether the
// fixed-code alert is due. Same thresholds as cleanup records, raised once per record.
export async function noteUncertainProvisioning(db: PoolClient, { config }: Pick<Services, "config">, callId: string) {
  const row = await one<{ warn: boolean }>(db, `
    UPDATE room_provisioning SET attempts = attempts + 1 WHERE call_id = $1
    RETURNING NOT alerted AND (attempts >= $2 OR
      started_at <= clock_timestamp() - $3 * interval '1 second') AS warn
  `, [callId, config.ROOM_CLEANUP_ALERT_ATTEMPTS, config.ROOM_CLEANUP_ALERT_AGE_SECONDS]);
  if (row?.warn) await db.query("UPDATE room_provisioning SET alerted = true WHERE call_id = $1", [callId]);
  return row?.warn === true;
}

// The send fence. A session-level advisory lock, keyed by call, is held on one connection for as long as a
// CreateRoom for the call can still go out: it is taken before the record is re-read and released only after
// the request has finished. The operator release (README "Operator recovery") takes the same lock with
// pg_try_advisory_xact_lock, so it changes nothing while a sender holds it, and a sender that starts after a
// release finds the record gone from 'sending' and sends nothing. A sender that dies drops its connection, and
// the lock with it.
const SEND_LOCK = "hashtextextended('room_send:' || $1::text, 0)";

export async function sendFenced(services: Pick<Services, "pool" | "media">, callId: string, nonce: string):
  Promise<"refused" | { sid: string; error?: undefined } | { sid?: undefined; error: unknown }> {
  const client = await services.pool.connect();
  let unlockError: Error | undefined;
  try {
    await client.query(`SELECT pg_advisory_lock(${SEND_LOCK})`, [callId]);
    const live = await one(client, "SELECT 1 FROM room_provisioning WHERE call_id = $1 AND nonce = $2 AND state = 'sending'",
      [callId, nonce]);
    if (!live) return "refused";
    try {
      return { sid: await services.media.open(callId, nonce) };
    } catch (error) {
      return { error };
    }
  } catch (error) {
    if (isQueryExpiry(error)) unlockError = error;
    throw error;
  } finally {
    // A connection that could not unlock is destroyed, which drops the lock.
    if (!unlockError) {
      await client.query(`SELECT pg_advisory_unlock(${SEND_LOCK})`, [callId])
        .catch((error: unknown) => { unlockError = error instanceof Error ? error : new Error("unlock failed"); });
    }
    client.release(unlockError);
  }
}

type CleanupServices = Pick<Services, "pool" | "media" | "config" | "warnRoomCleanup"> & Partial<Services>;

// T-041 S5c2 (design section 5): a clean-up or repair of a call that is still live starts no new request later than about
// 4 seconds after the row was taken, so that whoever waits for the row, or behind such a waiter for the pair key, gets
// through within the 12 s of a statement. The server learns that it has the row only from the database's reply, so it
// counts from that reply and stops early: the 4 s less 0.5 s for a slow reply (F-T-041-1361).
const LIVE_HOLD_MS = 4_000 - 500;
// It then pauses this long: more than the 3 s of the must-end loop, which so gets at the row in between.
const LIVE_PAUSE_S = 5;
export class HeldTooLong extends Error {}

// `paused`: the time limit ended the pass, not LiveKit. No attempt is counted then, so the alert by attempts comes no
// sooner; the alert by age is as for any pass.
async function postponeCleanup(db: PoolClient, { config }: CleanupServices, callId: string, paused = false): Promise<boolean> {
  const row = await one<{ warn: boolean }>(db, `
    UPDATE room_cleanup SET attempts = attempts + CASE WHEN $4 THEN 0 ELSE 1 END,
      retry_at = clock_timestamp() + CASE WHEN $4 THEN $5::int ELSE least(attempts + 1, 30) END * interval '1 second'
    WHERE call_id = $1
    RETURNING NOT alerted AND ((NOT $4 AND attempts >= $2) OR
      created_at <= clock_timestamp() - $3 * interval '1 second') AS warn
  `, [callId, config.ROOM_CLEANUP_ALERT_ATTEMPTS, config.ROOM_CLEANUP_ALERT_AGE_SECONDS, paused, LIVE_PAUSE_S]);
  if (row?.warn) await db.query("UPDATE room_cleanup SET alerted = true WHERE call_id = $1", [callId]);
  return row?.warn === true;
}

// FOR NO KEY UPDATE, not FOR UPDATE (T-029 S2a0, D-200): the pass holds the call row across media RPCs (OQ-2). It still conflicts
// with every grant (call FOR UPDATE), the terminal path and other cleanup passes, but not with FOR KEY SHARE, the mode the consent
// OFF's live-call lock takes once S2a (#145) lands, so a revoke will never wait behind LiveKit. The pass changes no key column of
// `calls`.
// Also says whether this pass may still ask LiveKit: for a live call until LIVE_HOLD_MS after the reply that it has the row.
async function lockCleanup(db: PoolClient, callId: string) {
  await db.query("SELECT id FROM calls WHERE id = $1 FOR NO KEY UPDATE", [callId]);
  const takenAt = performance.now();
  if (!await one(db, "SELECT 1 FROM room_cleanup WHERE call_id = $1 AND retry_at <= clock_timestamp() FOR UPDATE", [callId])) return undefined;
  const live = await one(db, "SELECT 1 FROM calls WHERE id = $1 AND state IN ('ringing','accepted')", [callId]);
  return { mayAsk: () => !live || performance.now() - takenAt < LIVE_HOLD_MS };
}

// A probe for a clean-up: undefined when it failed, "late" when the time limit did not let it go out, which pauses.
const look = (media: Media, callId: string, mayAsk: () => boolean) =>
  media.probe(callId, mayAsk).catch((error: unknown) => error instanceof HeldTooLong ? "late" as const : undefined);

// A stale SID binds the cleanup to that room only while the call is live; an ended call closes any room.
async function boundStaleSid(db: PoolClient, callId: string): Promise<string | undefined> {
  return (await one<{ stale_sid: string }>(db, `SELECT stale_sid FROM room_cleanup WHERE call_id = $1 AND stale_sid IS NOT NULL
    AND EXISTS (SELECT 1 FROM calls WHERE id = $1 AND state = 'accepted')`, [callId]))?.stale_sid;
}

// Design 3: a room that is present but is not the call's retained generation (its SID or nonce differ; a null
// retained value never matches) is stale.
export const isStaleRoom = (retained: { nonce: string | null; sid: string | null }, room: { nonce: string; sid: string }) =>
  room.sid !== retained.sid || room.nonce !== retained.nonce;

// The repair of a stale room on a live call (design 3, steps 2 and 3), under the call and cleanup locks. Only the room
// whose SID is the recorded one is closed (and only if it is still that room after the removals); another SID deletes
// nothing and is decided afresh as a verified room_started (an inbox event, so expiry and the lock order are the real
// decision's). Once absence is confirmed the generation is cleared, so the next token request or prepareRoom reserves a
// repair and creates a new one.
type Repair = boolean | { warn: boolean; reevaluate: string };

async function repairStaleRoom(db: PoolClient, services: CleanupServices, callId: string, staleSid: string,
  mayAsk: () => boolean): Promise<Repair> {
  if (await pendingProvisioning(db, callId)) return postponeCleanup(db, services, callId);
  if (!mayAsk()) return postponeCleanup(db, services, callId, true);
  const room = await look(services.media, callId, mayAsk);
  if (room === undefined || room === "late") return postponeCleanup(db, services, callId, room === "late");
  if (room && room.sid !== staleSid) {
    const reevaluate = newOpaqueId("syn");
    await db.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid)
      VALUES ($1, 'room_started', floor(extract(epoch FROM clock_timestamp())), $2, $3)`, [reevaluate, callId, room.sid]);
    return { warn: await postponeCleanup(db, services, callId), reevaluate };
  }
  if (room) {
    const { rows } = await db.query<{ identity: string }>("SELECT identity FROM call_participants WHERE call_id = $1", [callId]);
    try {
      await services.media.close(callId, rows.map((row) => row.identity), staleSid, mayAsk);
    } catch (error) {
      return postponeCleanup(db, services, callId, error instanceof HeldTooLong);
    }
  }
  await db.query("DELETE FROM room_cleanup WHERE call_id = $1", [callId]);
  await db.query(`UPDATE calls SET room_ready_at = NULL, room_nonce = NULL, room_sid = NULL,
    room_retry_at = clock_timestamp() WHERE id = $1`, [callId]);
  return false;
}

// One reconciliation pass for a terminated call, in a single transaction that holds the call and cleanup locks:
//  1. A provisioning record is deleted only when a probe shows its nonce (the create arrived) or an operator
//     released it. A probe error postpones the pass.
//  2. The room is closed (participants removed, room deleted, absence confirmed by a probe).
//  3. The cleanup record is deleted only when step 2 confirmed absence AND no provisioning record remains.
// An ambiguous record whose room is absent therefore stays, backs off, and raises the fixed-code alert.
async function cleanRoom(services: CleanupServices, callId: string): Promise<void> {
  const { pool, media } = services;
  const pass = await transact(pool, async (db): Promise<Repair> => {
    const taken = await lockCleanup(db, callId);
    if (!taken) return false;
    const { mayAsk } = taken;
    const pending = await pendingProvisioning(db, callId);
    if (pending) {
      if (!mayAsk()) return postponeCleanup(db, services, callId, true);
      const room = await look(media, callId, mayAsk);
      if (room === undefined || room === "late") return postponeCleanup(db, services, callId, room === "late");
      if (room?.nonce === pending.nonce || pending.state === "released") {
        // Persist the proof of arrival (or the release) before any destructive request.
        await db.query("DELETE FROM room_provisioning WHERE call_id = $1", [callId]);
      }
    }
    const staleSid = await boundStaleSid(db, callId);
    if (staleSid) return repairStaleRoom(db, services, callId, staleSid, mayAsk);
    const { rows } = await db.query<{ identity: string }>("SELECT identity FROM call_participants WHERE call_id = $1", [callId]);
    try {
      await media.close(callId, rows.map((row) => row.identity), undefined, mayAsk);
    } catch (error) {
      return postponeCleanup(db, services, callId, error instanceof HeldTooLong);
    }
    if (await pendingProvisioning(db, callId)) return postponeCleanup(db, services, callId);
    await db.query("DELETE FROM room_cleanup WHERE call_id = $1", [callId]);
    return false;
  });
  if (typeof pass === "boolean" ? pass : pass.warn) services.warnRoomCleanup();
  // After the locks are released. A decision that cannot run now stays a pending inbox row for retryInbox.
  if (typeof pass === "object" && services.delivery && services.rate) {
    const { processInboxEvent } = await import("./join-check.js");
    await processInboxEvent(services as Services, pass.reevaluate).catch(() => undefined);
  }
}

// New evidence makes the cleanup due now and keeps its attempts, age and alert (design 4.3). A SID binds it to that
// stale room (design 3); none binds nothing, as for an ended call. The record alone leaves the close to retryRoomCleanup.
export async function recordRoomCleanup(db: PoolClient, callId: string, staleSid?: string): Promise<void> {
  await db.query(`INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1, $2)
    ON CONFLICT (call_id) DO UPDATE SET retry_at = clock_timestamp(), stale_sid = EXCLUDED.stale_sid`, [callId, staleSid ?? null]);
}

// The record, and a close attempt right after COMMIT, which the caller of the transaction waits for.
export async function queueRoomCleanup(db: PoolClient, deliver: Deliver, services: Services, callId: string,
  staleSid?: string): Promise<boolean> {
  await recordRoomCleanup(db, callId, staleSid);
  deliver.required(() => cleanRoom(services, callId));
  return Boolean(await pendingProvisioning(db, callId));
}

export async function roomCleanupExists(db: PoolClient, callId: string): Promise<boolean> {
  return Boolean(await one(db, "SELECT 1 FROM room_cleanup WHERE call_id = $1", [callId]));
}

export async function retryRoomCleanup(services: CleanupServices): Promise<void> {
  const { rows } = await services.pool.query<{ call_id: string }>(`
    SELECT call_id FROM room_cleanup WHERE retry_at <= clock_timestamp() ORDER BY retry_at LIMIT 10
  `);
  for (const { call_id } of rows) await cleanRoom(services, call_id);
}

// A record that nothing has tried yet (a deletion, a replacement, staff, the must-end loop) is tried here, as a block tries
// its own at once: the other person's hang-up then answers the same after each (F-T-052-162). After a failed try the loop's
// pauses hold.
export async function confirmRoomCleanup(services: Services, callId: string): Promise<void> {
  const left = () => one<{ attempts: number }>(services.pool, "SELECT attempts FROM room_cleanup WHERE call_id = $1", [callId]);
  let record = await left();
  if (record?.attempts === 0) {
    await cleanRoom(services, callId).catch(() => undefined);
    record = await left();
  }
  if (record) throw new HttpError(503, "internal");
}
