import {
  CALL_VIEW_HEADER, Call, CallAction, CallId, CallRequest, TalkCallView, callRingEligibility, isWithinQuietHours,
  newOpaqueId, ringIsLive, type CallIneligibleReason,
} from "@yaarian/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";

import type { Session } from "../auth/routes.js";
import type { Config } from "../config.js";
import { consents, warmUp } from "../consent/routes.js";
import { warmedProjection, warmedSql, warmupArgs } from "../consent/warmup.js";
import { blocked, dbNow, lockCallKey, lockPairKeys, one, readAccounts, snapshot, transact, type Account, type Db } from "../db.js";
import { change, type Deliver, keyedAuthorize, pushPool } from "../delivery.js";
import { checkedFriendship, otherFriend, type FriendRow } from "../friends.js";
import { HttpError, param, parse, requireSame } from "../http.js";
import {
  confirmRoomCleanup, markProvisioningAmbiguous, noteUncertainProvisioning, pendingProvisioning, queueRoomCleanup,
  recordRoomCleanup, reserveProvisioning, RoomCreateNotSent, sendFenced, type Provisioning,
} from "../rooms/media.js";
import { callKnownSql } from "../safety/erase/ended.js";
import type { Services } from "../services.js";
import { acceptDigest, bearerSession, isAcceptingSession, wantsCallView, withMarker } from "./accept-session.js";
// end.ts imports this file too: each side takes only functions and types, and calls them after both have loaded.
import { endLiveCall } from "./end.js";
import { isTerminalCall, terminalAction } from "./terminal.js";

export type CallEndKind = "hangup" | "time_up" | "blocked" | "lost" | "staff";

interface CallRowBase {
  id: string;
  caller: string;
  callee: string;
  created_at: Date;
  accepted_at: Date | null;
  room_ready_at: Date | null;
  room_provisioned_once: boolean;
  accept_session_digest: string | null;
  ended_at: Date | null;
  end_kind: CallEndKind | "legacy" | null; // 'legacy': written by migration 027, never by the backend
  cleanupPending?: boolean;
}

export interface FriendCallRow extends CallRowBase {
  kind: "friend";
  friendship_id: string;
  talk_request_id: null;
  ring_expires_at: Date;
  planned_end_at: null;
  state: Call["state"];
}

export interface PracticeCallRow extends CallRowBase {
  kind: "practice";
  friendship_id: null;
  talk_request_id: string;
  ring_expires_at: null;
  planned_end_at: Date;
  state: TalkCallView["state"];
}

export type CallRow = FriendCallRow | PracticeCallRow;

export function callView(row: FriendCallRow): Call;
export function callView(row: PracticeCallRow, language: TalkCallView["language"]): TalkCallView;
export function callView(row: CallRow, language?: TalkCallView["language"]): Call | TalkCallView;
export function callView(row: CallRow, language?: TalkCallView["language"]): Call | TalkCallView {
  if (row.kind === "friend") {
    return Call.parse({
      id: row.id, friendshipId: row.friendship_id, caller: row.caller, callee: row.callee,
      state: row.state, createdAt: row.created_at.toISOString(), ringExpiresAt: row.ring_expires_at.toISOString(),
    });
  }
  // A row without its planned end (the table refuses it) has no view, like one without its request.
  if (row.kind === "practice" && language && row.planned_end_at instanceof Date) {
    return TalkCallView.parse({
      id: row.id, kind: "practice", requestId: row.talk_request_id, caller: row.caller, callee: row.callee,
      language, state: row.state, createdAt: row.created_at.toISOString(), endsAt: row.planned_end_at.toISOString(),
    });
  }
  throw new HttpError(404, "not_found");
}

/** A REST call reply for one authenticated requester: `Call`, `CallView` (`Call-View: 2`), or `TalkCallView`. */
export async function callReply(pool: Pool, request: FastifyRequest, reply: FastifyReply, session: Session, row: CallRow) {
  reply.header("cache-control", "private, no-store").header("vary", CALL_VIEW_HEADER);
  if (row.kind === "friend") return withMarker(callView(row), row, session, wantsCallView(request));
  if (row.kind !== "practice") throw new HttpError(404, "not_found");
  const req = await one<{ language: TalkCallView["language"] }>(
    pool, "SELECT language FROM talk_requests WHERE id = $1", [row.talk_request_id],
  );
  if (!req) throw new HttpError(404, "not_found");
  return withMarker(callView(row, req.language), row, session, wantsCallView(request));
}

export interface LockedCall { call: CallRow; accounts: Map<string, Account>; friendship: FriendRow | null; now: Date }

// The call mutation class (design section 3): A shared for both accounts and P shared (lockPairKeys), then the call row FOR UPDATE.
// No account row lock (T-029 S5c): the status is a plain read, and the pair keys and the call row carry all exclusion. The foreign-key
// checks of later writes take an implicit KEY SHARE on the account rows, which conflicts only with an account FOR UPDATE; no
// transaction takes one, so it is never a wait edge (F-T-029-1641). The join check keeps its own prelock (inbox row, keys, call
// row) and re-enters the keys and the call row here, which PostgreSQL grants at once.
// `live` (F-T-029-1642): the call-row statement then matches only a ringing or accepted row, so a row that already committed as
// terminal is never waited for (it may be held by cleanRoom) while the pair keys are held. The result is then undefined, and the
// caller releases its transaction and continues on the terminal path.
export async function lockCall(db: PoolClient, id: string, viewerId?: string): Promise<LockedCall>;
export async function lockCall(db: PoolClient, id: string, viewerId: string | undefined, live: true): Promise<LockedCall | undefined>;
export async function lockCall(db: PoolClient, id: string, viewerId?: string, live = false): Promise<LockedCall | undefined> {
  const initial = await one<CallRow>(db, "SELECT * FROM calls WHERE id = $1", [id]);
  if (!initial && live && !viewerId) return undefined;
  if (!initial || (viewerId && viewerId !== initial.caller && viewerId !== initial.callee)) {
    throw new HttpError(404, "not_found");
  }
  await lockPairKeys(db, [initial.caller, initial.callee], "shared");
  const call = await one<CallRow>(db,
    "SELECT * FROM calls WHERE id = $1 AND (NOT $2::boolean OR state IN ('ringing','accepted')) FOR UPDATE", [id, live]);
  if (!call) {
    // A live-only lookup can miss a terminal call. Preserve that path for callers that still have a call to read.
    if (!live || (viewerId && !await one(db, "SELECT 1 FROM calls WHERE id = $1", [id]))) {
      throw new HttpError(404, "not_found");
    }
    return undefined;
  }
  const accounts = await readAccounts(db, initial.caller, initial.callee);
  const friendship = call.kind === "friend"
    ? await one<FriendRow>(db, "SELECT * FROM friendships WHERE id = $1", [call.friendship_id])
    : null;
  if ((call.kind === "friend" && !friendship) || !accounts.has(call.caller) || !accounts.has(call.callee)) {
    if (live && !viewerId) return undefined;
    throw new HttpError(404, "not_found");
  }
  return { call, accounts, friendship: friendship ?? null, now: await dbNow(db) };
}

// The call read class (design section 3, H-150): one plain statement, no key and no row lock. A ringing row past its window reads
// as expired and an accepted one past its deadline as ended; the sweeps and the next mutation persist both.
export async function readCall(db: Db, id: string, requester: string, maxDurationMinutes: number) {
  const row = await one<CallRow & { projected_state: Call["state"]; requester_status: Account["status"] | null; known: boolean }>(db, `
    SELECT c.*, CASE
        WHEN c.kind = 'friend' AND c.state = 'ringing' AND c.ring_expires_at <= clock_timestamp() THEN 'expired'
        WHEN c.state = 'accepted' AND CASE
          WHEN c.kind = 'friend' THEN LEAST(COALESCE(c.accepted_at, c.created_at), c.ring_expires_at) + $3 * interval '1 minute'
          WHEN c.kind = 'practice' THEN COALESCE(c.planned_end_at, '-infinity'::timestamptz)
          ELSE '-infinity'::timestamptz
        END <= clock_timestamp() THEN 'ended'
        ELSE c.state END AS projected_state,
      (SELECT status FROM accounts WHERE id = $2) AS requester_status, ${callKnownSql("c", "$2")} AS known
    FROM calls c WHERE c.id = $1
  `, [id, requester, maxDurationMinutes]);
  if (!row || !row.known || (requester !== row.caller && requester !== row.callee)) throw new HttpError(404, "not_found");
  if (row.requester_status !== "active") throw new HttpError(401, "unauthorized");
  return { ...row, state: row.projected_state } as CallRow;
}

export async function relationship(db: PoolClient, friendship: FriendRow, accounts: Map<string, Account>,
  caller: string, callee: string, warmedUp: boolean) {
  const enabled = await consents(db, friendship.id);
  return {
    areFriends: friendship.removed_at === null && otherFriend(friendship, caller) === callee &&
      [friendship.account_a, friendship.account_b].includes(caller),
    mutualConsent: enabled.has(caller) && enabled.has(callee),
    blockedEitherWay: await blocked(db, caller, callee),
    callerDeclaredAdult: accounts.get(caller)?.declared_adult === true,
    calleeDeclaredAdult: accounts.get(callee)?.declared_adult === true,
    eitherSuspended: accounts.get(caller)?.status !== "active" || accounts.get(callee)?.status !== "active",
    warmedUp,
  };
}

async function ringEligibility(db: PoolClient, friendship: FriendRow, accounts: Map<string, Account>,
  caller: string, callee: string, now: Date, warmed: boolean) {
  const target = accounts.get(callee);
  if (!target) throw new HttpError(404, "not_found");
  return callRingEligibility({
    ...await relationship(db, friendship, accounts, caller, callee, warmed),
    calleeReceivesCalls: target.receive_calls,
    calleeInQuietHours: isWithinQuietHours(target.quiet_hours, now.getUTCHours() * 60 + now.getUTCMinutes()),
  });
}

// A refused accept says nothing about the other person or the pair: one word, and only the log says which (D-345). Not
// `conflict`: the app then reads the call again and waits, and a withdrawn consent does not end a ring (F-T-041-995). The
// callee's own settings are named.
function acceptRefusal(reason: CallIneligibleReason): HttpError {
  return reason === "receiving_off" || reason === "quiet_hours"
    ? new HttpError(409, reason, true) : new HttpError(409, "not_accepted", true, reason);
}

function expired(services: Services, deliver: Deliver, row: FriendCallRow): void {
  const { delivery } = services;
  const pool = pushPool(services.pool);
  deliver([row.caller, row.callee], (account) => delivery.event([account], { type: "call.expired", callId: row.id }));
  // Never to a closed account: its phone has the new account by then (T-041 S5c3). Asked when the push goes out, so a
  // closing after the expiry counts too.
  // With friend calls off nothing is pushed, also for a ring from before the switch.
  if (!services.config.FRIEND_CALLS_ENABLED) return;
  deliver([row.callee], (account) => delivery.standard(account, { kind: "call.missed", friendshipId: row.friendship_id },
    async () => (await pool.query("SELECT 1 FROM accounts WHERE id = $1 AND status <> 'closed'", [account])).rowCount === 1));
}

export function callDeadline(call: CallRow, config: Config): number {
  if (call.kind === "friend") {
    const base = call.accepted_at ?? call.created_at;
    if (!(base instanceof Date) || !(call.ring_expires_at instanceof Date)) return 0;
    return Math.min(base.getTime(), call.ring_expires_at.getTime()) + config.CALL_MAX_DURATION_MINUTES * 60_000;
  }
  if (call.kind === "practice") return call.planned_end_at instanceof Date ? call.planned_end_at.getTime() : 0;
  return 0;
}

// "later" records the room and closes nothing behind the commit, so that no transaction waits for LiveKit (D-318).
export type CloseRoom = "now" | "later";
export async function closeCallRoom(db: PoolClient, deliver: Deliver, services: Services, callId: string,
  closeRoom: CloseRoom): Promise<boolean> {
  if (closeRoom === "now") return queueRoomCleanup(db, deliver, services, callId);
  await recordRoomCleanup(db, callId);
  return Boolean(await pendingProvisioning(db, callId));
}

export async function finishCall(db: PoolClient, deliver: Deliver, services: Services, call: CallRow,
  reason: "ended" | "hangup", cause: CallEndKind = "lost", closeRoom: CloseRoom = "now"): Promise<CallRow> {
  const updated = call.kind === "friend"
    ? await one<CallRow>(db, "UPDATE calls SET state = 'ended' WHERE id = $1 AND state = $2 RETURNING *", [call.id, call.state])
    : await one<CallRow>(db,
      `UPDATE calls SET state = 'ended',
         ended_at = GREATEST(clock_timestamp(), created_at, COALESCE(accepted_at, created_at)), end_kind = $3
       WHERE id = $1 AND state = $2 RETURNING *`,
      [call.id, call.state, cause]);
  if (!updated) throw new Error(`finishCall updated no row for ${call.id} from state ${call.state}`);
  const cleanupPending = await closeCallRoom(db, deliver, services, call.id, closeRoom);
  deliver([call.caller, call.callee], (account) => services.delivery.event([account], { type: "call.ended", callId: call.id, reason }));
  return { ...updated, cleanupPending };
}

export async function expireCall(db: PoolClient, services: Services, deliver: Deliver, call: CallRow, now: Date,
  closeRoom: CloseRoom = "now"): Promise<CallRow> {
  if (call.state === "accepted" && now.getTime() >= callDeadline(call, services.config)) {
    const plannedPassed = call.kind === "practice" && call.planned_end_at instanceof Date
      && now.getTime() >= call.planned_end_at.getTime();
    return finishCall(db, deliver, services, call, "ended", plannedPassed ? "time_up" : "lost", closeRoom);
  }
  if (call.state !== "ringing" || call.kind !== "friend" || call.ring_expires_at > now) return call;
  const updated = await one<CallRow>(db, "UPDATE calls SET state = 'expired' WHERE id = $1 AND state = 'ringing' RETURNING *", [call.id]);
  if (!updated) throw new Error(`expireCall updated no row for ${call.id}`);
  await closeCallRoom(db, deliver, services, call.id, closeRoom);
  expired(services, deliver, call);
  return updated;
}

export async function expireRingingCalls(services: Services): Promise<void> {
  await change(services.pool, async (db, deliver) => {
    const { rows } = await db.query<FriendCallRow>(`
      UPDATE calls SET state = 'expired' WHERE id IN (
        SELECT id FROM calls WHERE kind = 'friend' AND state = 'ringing' AND ring_expires_at <= clock_timestamp()
        ORDER BY ring_expires_at LIMIT 25 FOR UPDATE SKIP LOCKED
      ) RETURNING *
    `);
    for (const call of rows) {
      await recordRoomCleanup(db, call.id); // no close here: the sweep must not wait for LiveKit (F-T-041-401)
      expired(services, deliver, call);
    }
  });
}

// A room_cleanup row means a room of this call may still exist and is being closed (join-check design 3). While it
// exists nothing may reserve provisioning or accept the call, so a new CreateRoom cannot race the DeleteRoom by name.
async function roomCleanupPending(db: PoolClient, callId: string): Promise<boolean> {
  return Boolean(await one(db, "SELECT 1 FROM room_cleanup WHERE call_id = $1", [callId]));
}

// Settling stores the generation (the attempt's nonce and, when the caller learned it, the room SID) in the same
// statement that marks the room ready. A caller without a SID leaves room_sid null, which reads as stale.
export async function settleRoomProvisioning(db: PoolClient, deliver: Deliver, services: Services,
  call: CallRow, attempt: Provisioning, created: boolean, sid?: string): Promise<CallRow> {
  if (!await one(db, "DELETE FROM room_provisioning WHERE call_id = $1 AND nonce = $2 RETURNING call_id",
    [call.id, attempt.nonce])) return call;
  if (call.state !== "accepted") {
    await db.query("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [call.id]);
    await queueRoomCleanup(db, deliver, services, call.id);
    return call;
  }
  const fresh = await expireCall(db, services, deliver, call, await dbNow(db));
  if (fresh.state !== "accepted" || !created) return fresh;
  const ready = (await one<CallRow>(db, `UPDATE calls SET room_ready_at = clock_timestamp(), room_provisioned_once = true,
    room_nonce = $2, room_sid = $3 WHERE id = $1 RETURNING *`,
    [call.id, attempt.nonce, sid ?? null]))!;
  if (attempt.kind === "accept") {
    deliver([call.caller, call.callee], (account) => services.delivery.event([account], { type: "call.accepted", callId: call.id }));
  }
  return ready;
}

export async function sendRoomProvisioning(services: Services, call: CallRow, attempt: Provisioning): Promise<CallRow> {
  // A released or settled record is never sent (see sendFenced).
  const sent = await sendFenced(services, call.id, attempt.nonce);
  if (sent === "refused") return call;
  // Test that an error is present, not that it is truthy: a request can reject with undefined (F-T-016-15).
  const failed = Object.hasOwn(sent, "error");
  if (failed && !(sent.error instanceof RoomCreateNotSent)) {
    await markProvisioningAmbiguous(services, call.id, attempt.nonce);
    return call;
  }
  const created = !failed;
  return change(services.pool, async (db, deliver) => {
    const { call: current } = await lockCall(db, call.id);
    return settleRoomProvisioning(db, deliver, services, current, attempt, created, sent.sid);
  });
}

export async function prepareRoom(services: Services, id: string): Promise<CallRow> {
  const reservation = await change(services.pool, async (db, deliver) => {
    const { call, now } = await lockCall(db, id);
    const fresh = await expireCall(db, services, deliver, call, now);
    if (fresh.state !== "accepted" || fresh.room_ready_at) return { call: fresh };
    // No room for a friend call while they are off: the loop ends it (calls/must-end.ts).
    if (fresh.kind === "friend" && !services.config.FRIEND_CALLS_ENABLED) return { call: fresh };
    // Nor for a practice call while practice is switched off (F-T-051-384).
    if (fresh.kind === "practice" && !await one(db, "SELECT 1 FROM call_kind_switches WHERE kind = $1 AND enabled", [fresh.kind])) {
      return { call: fresh };
    }
    const pending = await pendingProvisioning(db, id);
    if (pending) {
      await db.query("UPDATE calls SET room_retry_at = clock_timestamp() + interval '2 seconds' WHERE id = $1", [id]);
      const room = await services.media.probe(id).catch(() => undefined);
      if (room?.nonce === pending.nonce) {
        return { call: await settleRoomProvisioning(db, deliver, services, fresh, pending, true, room.sid) };
      }
      // An operator released the record: nothing can still arrive, so a fresh attempt is safe.
      if (pending.state !== "released") return { call: fresh, warn: await noteUncertainProvisioning(db, services, id) };
      await db.query("DELETE FROM room_provisioning WHERE call_id = $1", [id]);
    }
    if (await roomCleanupPending(db, id)) {
      await db.query("UPDATE calls SET room_retry_at = clock_timestamp() + interval '2 seconds' WHERE id = $1", [id]);
      return { call: fresh };
    }
    return { call: fresh, attempt: await reserveProvisioning(db, id, fresh.room_provisioned_once ? "repair" : "accept") };
  });
  if (reservation.warn) services.warnRoomCleanup();
  if (!reservation.attempt) return reservation.call;
  return sendRoomProvisioning(services, reservation.call, reservation.attempt);
}

export async function reconcileAcceptedCalls(services: Services): Promise<void> {
  const { rows } = await services.pool.query<{ id: string }>(`
    SELECT id FROM calls WHERE state = 'accepted' AND (
      CASE
        WHEN kind = 'friend' THEN LEAST(COALESCE(accepted_at, created_at), ring_expires_at) + $1 * interval '1 minute'
        WHEN kind = 'practice' THEN COALESCE(planned_end_at, '-infinity'::timestamptz)
        ELSE '-infinity'::timestamptz
      END <= clock_timestamp()
      OR (room_ready_at IS NULL AND room_retry_at <= clock_timestamp())
    ) ORDER BY room_retry_at LIMIT 10
  `, [services.config.CALL_MAX_DURATION_MINUTES]);
  for (const { id } of rows) {
    try {
      await prepareRoom(services, id);
    } catch (error) {
      if (!(error instanceof HttpError && error.status === 404 && error.code === "not_found")) throw error;
    }
  }
}

export async function deliverRing(services: Services, callId: string) {
  const { pool, delivery } = services;
  const eligibleRing = async (db: PoolClient) => {
    const locked = await lockCall(db, callId, undefined, true);
    if (!locked) return;
    const { call, accounts, friendship, now } = locked;
    if (call.kind !== "friend" || !friendship) return;
    const view = callView(call);
    if (!ringIsLive(view, now)) return;
    // F-T-029-1423: warm-up through the one projection (friendship_warmed), never the persisted edge alone.
    const warmed = await warmedProjection(db, call.friendship_id, services.config.warmup, now);
    const eligibility = await ringEligibility(db, friendship, accounts, call.caller, call.callee, now, warmed);
    if (!eligibility.eligible || !ringIsLive(view, await dbNow(db))) return;
    return view;
  };
  const ring = await transact(pool, eligibleRing);
  if (!ring) return;
  // F-T-029-1643: keyed, so the socket send takes A and P before the session row and lockCall re-enters the held keys.
  await delivery.event([ring.callee], { type: "call.ringing", call: ring },
    keyedAuthorize([ring.caller, ring.callee], async (db) => !!await eligibleRing(db)));
  delivery.voip(ring.callee, async () => {
    const latest = await one<FriendCallRow & Omit<Parameters<typeof callRingEligibility>[0], "calleeInQuietHours"> & {
      checkedAt: Date;
      quietHours: Account["quiet_hours"];
      callerHandle: string;
    }>(pool, `
      SELECT c.*, clock_timestamp() AS "checkedAt", a.handle AS "callerHandle", b.quiet_hours AS "quietHours",
        f.removed_at IS NULL AS "areFriends", ${warmedSql("f.id", 2)} AS "warmedUp",
        a.declared_adult AS "callerDeclaredAdult", b.declared_adult AS "calleeDeclaredAdult",
        (a.status <> 'active' OR b.status <> 'active') AS "eitherSuspended", b.receive_calls AS "calleeReceivesCalls",
        EXISTS (SELECT 1 FROM consents WHERE friendship_id = f.id AND account_id = c.caller)
          AND EXISTS (SELECT 1 FROM consents WHERE friendship_id = f.id AND account_id = c.callee) AS "mutualConsent",
        EXISTS (SELECT 1 FROM blocks WHERE (blocker = c.caller AND target = c.callee)
          OR (blocker = c.callee AND target = c.caller)) AS "blockedEitherWay"
      FROM calls c
      JOIN accounts a ON a.id = c.caller
      JOIN accounts b ON b.id = c.callee
      JOIN friendships f ON f.id = c.friendship_id
        AND ((f.account_a = c.caller AND f.account_b = c.callee) OR (f.account_a = c.callee AND f.account_b = c.caller))
      WHERE c.id = $1
    `, [callId, ...warmupArgs(services.config.warmup)]);
    if (!latest || !ringIsLive(callView(latest), latest.checkedAt)) return;
    const minute = latest.checkedAt.getUTCHours() * 60 + latest.checkedAt.getUTCMinutes();
    const { areFriends, warmedUp, callerDeclaredAdult, calleeDeclaredAdult, eitherSuspended,
      calleeReceivesCalls, mutualConsent, blockedEitherWay } = latest;
    if (!callRingEligibility({
      areFriends, warmedUp, callerDeclaredAdult, calleeDeclaredAdult, eitherSuspended, calleeReceivesCalls,
      mutualConsent, blockedEitherWay, calleeInQuietHours: isWithinQuietHours(latest.quietHours, minute),
    }).eligible) return;
    return {
      kind: "call.ringing", callId, friendshipId: latest.friendship_id, ringExpiresAt: latest.ring_expires_at.toISOString(),
      callerHandle: latest.callerHandle,
    };
  });
}

// The room generation a probe describes (F-T-029-1784, as rooms/join-check.ts F-T-019-203): the retained nonce and SID, the pending
// provisioning attempt and whether a cleanup is queued. A repair or a new attempt changes at least one of them.
interface RoomGeneration { nonce: string | null; sid: string | null; provisioning: string | null; cleanup: boolean }
interface AcceptedProbe { id: string; acceptedAt: number | null; generation: RoomGeneration; occupied: boolean | "error" }
interface ProbeTarget { row: CallRow; generation: RoomGeneration }

const GENERATION_COLUMNS = `c.room_nonce AS gen_nonce, c.room_sid AS gen_sid,
  (SELECT nonce FROM room_provisioning WHERE call_id = c.id) AS gen_provisioning,
  EXISTS (SELECT 1 FROM room_cleanup WHERE call_id = c.id) AS gen_cleanup`;
type WithGeneration = CallRow & { gen_nonce: string | null; gen_sid: string | null; gen_provisioning: string | null; gen_cleanup: boolean };

function splitGeneration({ gen_nonce: nonce, gen_sid: sid, gen_provisioning: provisioning, gen_cleanup: cleanup, ...row }: WithGeneration): ProbeTarget {
  return { row: row as CallRow, generation: { nonce, sid, provisioning, cleanup } };
}

const sameGeneration = (a: RoomGeneration, b: RoomGeneration) =>
  a.nonce === b.nonce && a.sid === b.sid && a.provisioning === b.provisioning && a.cleanup === b.cleanup;

// Read, with no lock, the pair's accepted call and its room generation.
async function readProbeTarget(db: Db, friendshipId: string, me: string): Promise<ProbeTarget | undefined> {
  const row = await one<WithGeneration>(db, `
    SELECT c.*, ${GENERATION_COLUMNS} FROM calls c JOIN friendships f ON f.id = $1 AND $2 IN (f.account_a, f.account_b)
    WHERE c.kind = 'friend' AND c.state = 'accepted' AND ((c.caller = f.account_a AND c.callee = f.account_b) OR (c.caller = f.account_b AND c.callee = f.account_a))
  `, [friendshipId, me]);
  return row && splitGeneration(row);
}

// The `occupied` probe of call replacement (design section 3: the probe before the locks). It asks the media service only about an
// accepted call that is still within its deadline, and keeps the generation read with that call. A failing RPC is remembered, not
// thrown: the decision under the locks turns the error into the 503, after the refusals that must win.
async function probeAcceptedCall(services: Services, target: ProbeTarget | undefined): Promise<AcceptedProbe | undefined> {
  const { pool, config, media } = services;
  if (!target || (await dbNow(pool)).getTime() >= callDeadline(target.row, config)) return undefined;
  const probe = { id: target.row.id, acceptedAt: target.row.accepted_at?.getTime() ?? null, generation: target.generation };
  try {
    return { ...probe, occupied: await media.occupied(target.row.id) };
  } catch {
    return { ...probe, occupied: "error" };
  }
}

const probeMatches = (probe: AcceptedProbe, callId: string, acceptedAt: number | null, generation: RoomGeneration) =>
  probe.id === callId && probe.acceptedAt === acceptedAt && sameGeneration(probe.generation, generation);

// What one decision statement returns: the facts of a grant (as the voip path reads them), the account statuses and the previous
// call's accepted_at and room generation, all from the statement's own snapshot, plus the time the statement ran at.
type RingFacts = Omit<Parameters<typeof callRingEligibility>[0], "calleeInQuietHours"> & {
  now: Date; mineStatus: Account["status"]; theirsStatus: Account["status"]; removed: boolean; quietHours: Account["quiet_hours"];
  mineBusy: boolean; theirsBusy: boolean;
  prevId: string | null; prevAcceptedAt: Date | null;
} & Partial<Omit<WithGeneration, keyof CallRow>>;

// The one decision of a grant (design section 3, S3 item 4): the friendship, both statuses, the block, consent, receive settings,
// quiet hours, the warm-up projection, the previous call's accepted_at and room generation, and the time, all in ONE statement, so
// nothing decided here can come from before a wait or from a different instant. It refuses with main's reply for any own-state or
// pair reason (401 own account, 404 pair, else the eligibility reason), and returns the statement's time for the expiry that follows.
// It runs with no lock before the RPC (F-T-029-1781: a refused caller waits on nobody), and once under the locks after the last
// wait (F-T-029-1783), where `previousId` is the locked previous call.
async function decideRing(db: Db, services: Services, friendshipId: string, me: string, previousId?: string) {
  const facts = await one<RingFacts>(db, `
    WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now)
    SELECT t.now, mine.status AS "mineStatus", theirs.status AS "theirsStatus", f.removed_at IS NOT NULL AS removed,
      friendship_warmed(f.id, $3, $4, t.now) AS "warmedUp", f.removed_at IS NULL AS "areFriends",
      mine.declared_adult AS "callerDeclaredAdult", theirs.declared_adult AS "calleeDeclaredAdult",
      (mine.status <> 'active' OR theirs.status <> 'active') AS "eitherSuspended",
      theirs.receive_calls AS "calleeReceivesCalls", theirs.quiet_hours AS "quietHours",
      EXISTS (SELECT 1 FROM consents WHERE friendship_id = f.id AND account_id = mine.id)
        AND EXISTS (SELECT 1 FROM consents WHERE friendship_id = f.id AND account_id = theirs.id) AS "mutualConsent",
      EXISTS (SELECT 1 FROM blocks WHERE (blocker = mine.id AND target = theirs.id)
        OR (blocker = theirs.id AND target = mine.id)) AS "blockedEitherWay",
      EXISTS (SELECT 1 FROM calls lc WHERE lc.state IN ('ringing','accepted') AND mine.id IN (lc.caller, lc.callee)
        AND NOT (lc.kind = 'friend' AND ((lc.caller = mine.id AND lc.callee = theirs.id) OR (lc.caller = theirs.id AND lc.callee = mine.id)))) AS "mineBusy",
      EXISTS (SELECT 1 FROM calls lc WHERE lc.state IN ('ringing','accepted') AND theirs.id IN (lc.caller, lc.callee)
        AND NOT (lc.kind = 'friend' AND ((lc.caller = mine.id AND lc.callee = theirs.id) OR (lc.caller = theirs.id AND lc.callee = mine.id)))) AS "theirsBusy",
      c.id AS "prevId", c.accepted_at AS "prevAcceptedAt", ${GENERATION_COLUMNS}
    FROM t JOIN friendships f ON f.id = $1 AND $2 IN (f.account_a, f.account_b)
      JOIN accounts mine ON mine.id = $2
      JOIN accounts theirs ON theirs.id = CASE WHEN f.account_a = $2 THEN f.account_b ELSE f.account_a END
      LEFT JOIN calls c ON c.id = $5
  `, [friendshipId, me, ...warmupArgs(services.config.warmup), previousId ?? null]);
  if (!facts) throw new HttpError(404, "not_found");
  if (facts.mineStatus !== "active") throw new HttpError(401, "unauthorized");
  if (facts.removed || facts.blockedEitherWay || facts.theirsStatus !== "active") throw new HttpError(404, "not_found");
  const minute = facts.now.getUTCHours() * 60 + facts.now.getUTCMinutes();
  const { areFriends, warmedUp, callerDeclaredAdult, calleeDeclaredAdult, eitherSuspended, calleeReceivesCalls, mutualConsent } = facts;
  const eligibility = callRingEligibility({
    areFriends, warmedUp, callerDeclaredAdult, calleeDeclaredAdult, eitherSuspended, calleeReceivesCalls, mutualConsent,
    blockedEitherWay: facts.blockedEitherWay, calleeInQuietHours: isWithinQuietHours(facts.quietHours, minute),
  });
  if (!eligibility.eligible) throw new HttpError(409, eligibility.reason, true);
  if (facts.mineBusy) throw new HttpError(409, "conflict", true);
  if (facts.theirsBusy) throw new HttpError(409, "receiving_off", true);
  const generation: RoomGeneration = {
    nonce: facts.gen_nonce ?? null, sid: facts.gen_sid ?? null, provisioning: facts.gen_provisioning ?? null, cleanup: facts.gen_cleanup ?? false,
  };
  return { now: facts.now, acceptedAt: facts.prevAcceptedAt?.getTime() ?? null, generation };
}

export function registerCalls(app: FastifyInstance, services: Services): void {
  const { pool, config, rate } = services;
  app.post("/v1/calls", async (request, reply) => {
    const session = await bearerSession(pool, request);
    const me = session.accountId;
    const { friendshipId } = parse(CallRequest, request.body);
    await rate.check("calls", me);
    // Switched off: before anything about the pair is read, so every id gets the same answer in the same time.
    if (!config.FRIEND_CALLS_ENABLED) throw new HttpError(409, "conflict");
    // Plain-read refusal (F-T-029-1781), then the media RPC, both before any lock (H-110). A caller refused for its own or the pair's
    // state gets main's reply holding no C key or call lock. The decision under the locks uses the RPC result only if the previous
    // call is still the probed one, in the same state and room generation.
    const target = await snapshot(pool, async (db) => {
      await decideRing(db, services, friendshipId, me);
      return readProbeTarget(db, friendshipId, me);
    });
    const probe = await probeAcceptedCall(services, target);
    const result = await change(pool, async (db, deliver) => {
      const initial = await checkedFriendship(db, friendshipId, me);
      const pair = [initial.account_a, initial.account_b];
      // Call creation class (design section 3): A S, P S, C X, then FU on the previous live call. No account row lock (T-029 S5c).
      await lockPairKeys(db, pair, "shared");
      await lockCallKey(db, pair, "exclusive");
      const friendship = await checkedFriendship(db, friendshipId, me);
      const callee = otherFriend(friendship, me);
      // The only warm-up edge writer in calls/** (F-T-029-1423), at level 7: before the previous call row, never after it. Every
      // later consumer reads the projection, so an edge that is still unpersisted here costs nothing.
      await warmUp(db, friendship, await dbNow(db), deliver, services);
      const previous = await one<CallRow>(db, `
        SELECT * FROM calls WHERE state IN ('ringing','accepted')
          AND kind = 'friend' AND ((caller = $1 AND callee = $2) OR (caller = $2 AND callee = $1)) ORDER BY id FOR UPDATE
      `, [me, callee]);
      // That was the last wait. One decision statement now (F-T-029-1783) reads everything the grant depends on, the previous call's
      // room generation included, and its time stamps the expiry. Eligibility comes first (F-T-029-1881: a refusal that became true
      // during a wait wins over the stale-probe conflict, as in main); then a probed call must still be the same live call in the same
      // room generation before any effect, expiry included (F-T-029-1782, 1784).
      const { now, acceptedAt, generation } = await decideRing(db, services, friendshipId, me, previous?.id);
      if (probe && !(previous && probeMatches(probe, previous.id, acceptedAt, generation))) {
        throw new HttpError(409, "conflict", true);
      }
      if (previous) {
        const fresh = await expireCall(db, services, deliver, previous, now);
        if (fresh.cleanupPending) throw new HttpError(503, "internal", true);
        if (fresh.state === "accepted") {
          if (!probe) throw new HttpError(409, "conflict", true);
          if (probe.occupied === "error") throw new HttpError(503, "internal");
          if (!probe.occupied) {
            const ended = await finishCall(db, deliver, services, fresh, "ended");
            if (ended.cleanupPending) throw new HttpError(503, "internal", true);
          }
        }
      }
      const ringStart = await dbNow(db);
      const ringEnd = new Date(ringStart.getTime() + config.CALL_RING_TIMEOUT_SECONDS * 1000);
      const call = await one<CallRow>(db, `
        INSERT INTO calls (id, friendship_id, caller, callee, created_at, ring_expires_at)
        VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING *
      `, [newOpaqueId("call"), friendshipId, me, callee, ringStart, ringEnd]);
      if (!call) {
        // If the caller's own call ends between the INSERT and this read, the caller hears receiving_off for a moment; answering conflict instead would give a busy friend away (F-T-041-402).
        const mineBusy = await one(db, "SELECT 1 FROM calls WHERE state IN ('ringing','accepted') AND $1 IN (caller, callee) LIMIT 1", [me]);
        throw new HttpError(409, mineBusy ? "conflict" : "receiving_off", true);
      }
      return call.id;
    });
    const current = await change(pool, async (db, deliver) => {
      const locked = await lockCall(db, result, me, true);
      if (!locked) return undefined;
      const fresh = await expireCall(db, services, deliver, locked.call, locked.now);
      if (fresh.state === "ringing") deliver([fresh.callee], () => deliverRing(services, result));
      return fresh;
    });
    // A call that ended between the two transactions replies with its plain projection, as GET does.
    const view = current ?? await readCall(pool, result, me, config.CALL_MAX_DURATION_MINUTES);
    return reply.code(201).send(await callReply(pool, request, reply, session, view));
  });

  app.get("/v1/calls/:callId", async (request, reply) => {
    const session = await bearerSession(pool, request);
    const id = param(request, "callId", CallId);
    return callReply(pool, request, reply, session, await readCall(pool, id, session.accountId, config.CALL_MAX_DURATION_MINUTES));
  });

  app.post("/v1/calls/:callId/actions", async (request, reply) => {
    const session = await bearerSession(pool, request);
    const me = session.accountId;
    const id = param(request, "callId", CallId);
    const { callId, action } = parse(CallAction, request.body);
    requireSame(callId, id);
    // The terminal call path (design section 3): decided by a plain read first, then under the call row alone. It holds no key, so
    // a repeated end waiting for cleanRoom never queues a membership transition behind it. A row that is not terminal takes lockCall.
    const terminal = await isTerminalCall(pool, id, me)
      ? await change(pool, (db) => terminalAction(db, id, me, action)) : undefined;
    // F-T-029-1642: the keyed statement matches only a live row. A row that turned terminal after the plain read (an overlapping
    // end committed) ends this transaction without waiting for cleanRoom, and the request continues on the terminal path.
    const keyed = terminal ?? await change(pool, async (db, deliver) => {
      const locked = await lockCall(db, id, me, true);
      if (!locked) return undefined;
      const { call, accounts, now } = locked;
      const fresh = await expireCall(db, services, deliver, call, now);
      if (accounts.get(me)?.status !== "active") throw new HttpError(401, "unauthorized", true);
      if (fresh.cleanupPending) throw new HttpError(503, "internal", true);
      if (fresh.state === "expired") throw new HttpError(409, "ring_expired", true);
      if (call.kind !== "friend" && action !== "end") throw new HttpError(409, "conflict");
      if (action !== "end" && (action === "cancel" ? call.caller : call.callee) !== me) {
        throw new HttpError(404, "not_found");
      }
      // Also a repeated accept, which would go on to make the room. Not `conflict`, as in acceptRefusal.
      if (action === "accept" && call.kind === "friend" && !config.FRIEND_CALLS_ENABLED) {
        throw new HttpError(409, "not_accepted", true, "kind_disabled");
      }
      if (action === "end" && fresh.state === "ended") {
        return { ...fresh, cleanupPending: Boolean(await pendingProvisioning(db, id)) };
      }
      if (action === "accept" && fresh.state === "accepted") {
        // Only the winning session may repeat the accept; any other session, or an unknown winner, is refused
        // before any room work. The caller was already refused above.
        if (!isAcceptingSession(fresh.accept_session_digest, id, session.tokenHash)) throw new HttpError(409, "conflict");
        return fresh;
      }
      if ((action === "end" ? "accepted" : "ringing") !== fresh.state) throw new HttpError(409, "conflict");
      // Hang-up, decline and cancel end the call the way everything else does (calls/end.ts).
      if (action !== "accept") {
        const ended = await endLiveCall(db, deliver, services, fresh, now, { cause: "hangup", by: me, closeRoom: "now" });
        // A ring that ran out after the look at it is answered as before.
        if (ended.state === "expired") throw new HttpError(409, "ring_expired", true);
        return ended;
      }
      if (call.kind !== "friend") throw new HttpError(409, "conflict");
      if (await roomCleanupPending(db, id)) throw new HttpError(503, "internal", true);
      if (!locked.friendship) throw new HttpError(404, "not_found");
      const warmed = await warmedProjection(db, call.friendship_id, config.warmup, now);
      const eligibility = await ringEligibility(db, locked.friendship, accounts, call.caller, call.callee, now, warmed);
      if (!eligibility.eligible) throw acceptRefusal(eligibility.reason);
      const changed = await one<CallRow>(db, `
        UPDATE calls SET state = 'accepted', accepted_at = clock_timestamp(), accept_session_digest = $2
        WHERE id = $1
          AND state = 'ringing' AND ring_expires_at > clock_timestamp()
        RETURNING *
      `, [id, acceptDigest(id, session.tokenHash)]);
      if (!changed) {
        await expireCall(db, services, deliver, fresh, await dbNow(db));
        throw new HttpError(409, "ring_expired", true);
      }
      return changed;
    });
    let result = keyed ?? await change(pool, (db) => terminalAction(db, id, me, action));
    // Terminal states never change back, so no row here means the call is gone (F-T-052-1001).
    if (!result) throw new HttpError(404, "not_found");
    if (action === "accept" && result.state === "accepted" && !result.room_ready_at) {
      result = await prepareRoom(services, id);
      if (result.state === "accepted" && !result.room_ready_at) throw new HttpError(503, "internal");
    }
    if (result.cleanupPending) throw new HttpError(503, "internal");
    if (action === "end") await confirmRoomCleanup(services, id);
    return callReply(pool, request, reply, session, result);
  });
}
