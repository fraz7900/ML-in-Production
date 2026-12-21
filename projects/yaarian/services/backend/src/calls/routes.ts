import {
  CALL_VIEW_HEADER, Call, CallAction, CallId, CallRequest, callRingEligibility, isWithinQuietHours, newOpaqueId, ringIsLive,
} from "@yaarian/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";

import type { Session } from "../auth/routes.js";
import type { Config } from "../config.js";
import { consents, warmUp } from "../consent/routes.js";
import { blocked, dbNow, lockPairKeys, one, readAccounts, shareAccountRows, transact, type Account, type Db } from "../db.js";
import { change, type Deliver, type Delivery, keyedAuthorize } from "../delivery.js";
import { lockActiveFriendship, otherFriend, type FriendRow } from "../friends.js";
import { HttpError, param, parse, requireSame } from "../http.js";
import {
  confirmRoomCleanup, markProvisioningAmbiguous, noteUncertainProvisioning, pendingProvisioning, queueRoomCleanup,
  reserveProvisioning, RoomCreateNotSent, sendFenced, type Provisioning,
} from "../rooms/media.js";
import type { Services } from "../services.js";
import { acceptDigest, bearerSession, isAcceptingSession, wantsCallView, withMarker } from "./accept-session.js";
import { isTerminalCall, terminalAction } from "./terminal.js";

export interface CallRow {
  id: string;
  friendship_id: string;
  caller: string;
  callee: string;
  state: Call["state"];
  created_at: Date;
  ring_expires_at: Date;
  accepted_at: Date | null;
  room_ready_at: Date | null;
  room_provisioned_once: boolean;
  accept_session_digest: string | null;
  cleanupPending?: boolean;
}

export function callView(row: CallRow): Call {
  return Call.parse({
    id: row.id, friendshipId: row.friendship_id, caller: row.caller, callee: row.callee,
    state: row.state, createdAt: row.created_at.toISOString(), ringExpiresAt: row.ring_expires_at.toISOString(),
  });
}

/** A REST call reply for one authenticated requester: `Call`, or `CallView` when the request sent `Call-View: 2`. */
function callReply(request: FastifyRequest, reply: FastifyReply, session: Session, row: CallRow) {
  reply.header("cache-control", "private, no-store").header("vary", CALL_VIEW_HEADER);
  return withMarker(callView(row), row, session, wantsCallView(request));
}

// The call mutation class (design section 3): A shared for both accounts and P shared (lockPairKeys), the transitional account
// FOR KEY SHARE (level 6, removed in S5 with lockMembership's), then the call row FOR UPDATE. Never an account FOR UPDATE: the
// status is a plain read. The key share is what makes the mint's call_participants foreign key a lock this transaction already
// holds, so a legacy account-FU holder waiting on the call row cannot cycle with it (F-T-029-1641). The join check keeps its own
// prelock (inbox row, keys, account rows, call row) and re-enters these locks here, which PostgreSQL grants at once.
export async function lockCall(db: PoolClient, id: string, viewerId?: string) {
  const initial = await one<CallRow>(db, "SELECT * FROM calls WHERE id = $1", [id]);
  if (!initial || (viewerId && viewerId !== initial.caller && viewerId !== initial.callee)) {
    throw new HttpError(404, "not_found");
  }
  await lockPairKeys(db, [initial.caller, initial.callee], "shared");
  await shareAccountRows(db, [initial.caller, initial.callee]);
  const call = (await one<CallRow>(db, "SELECT * FROM calls WHERE id = $1 FOR UPDATE", [id]))!;
  const accounts = await readAccounts(db, initial.caller, initial.callee);
  const friendship = (await one<FriendRow>(db, "SELECT * FROM friendships WHERE id = $1", [call.friendship_id]))!;
  return { call, accounts, friendship, now: await dbNow(db) };
}

// The call read class (design section 3, H-150): one plain statement, no key and no row lock. A ringing row past its window reads
// as expired and an accepted one past its deadline as ended; the sweeps and the next mutation persist both.
export async function readCall(db: Db, id: string, requester: string, maxDurationMinutes: number) {
  const row = await one<CallRow & { projected_state: Call["state"]; requester_status: Account["status"] | null }>(db, `
    SELECT c.*, CASE
        WHEN c.state = 'ringing' AND c.ring_expires_at <= clock_timestamp() THEN 'expired'
        WHEN c.state = 'accepted' AND LEAST(COALESCE(c.accepted_at, c.created_at), c.ring_expires_at)
          + $3 * interval '1 minute' <= clock_timestamp() THEN 'ended'
        ELSE c.state END AS projected_state,
      (SELECT status FROM accounts WHERE id = $2) AS requester_status
    FROM calls c WHERE c.id = $1
  `, [id, requester, maxDurationMinutes]);
  if (!row || (requester !== row.caller && requester !== row.callee)) throw new HttpError(404, "not_found");
  if (row.requester_status !== "active") throw new HttpError(401, "unauthorized");
  return { ...row, state: row.projected_state } satisfies CallRow;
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
  const target = accounts.get(callee)!;
  return callRingEligibility({
    ...await relationship(db, friendship, accounts, caller, callee, warmed),
    calleeReceivesCalls: target.receive_calls,
    calleeInQuietHours: isWithinQuietHours(target.quiet_hours, now.getUTCHours() * 60 + now.getUTCMinutes()),
  });
}

function expired(delivery: Delivery, deliver: Deliver, row: CallRow): void {
  deliver([row.caller, row.callee], (account) => delivery.event([account], { type: "call.expired", callId: row.id }));
  deliver([row.callee], (account) => delivery.standard(account, { kind: "call.missed", friendshipId: row.friendship_id }));
}

export function callDeadline(call: CallRow, config: Config): number {
  const start = Math.min((call.accepted_at ?? call.created_at).getTime(), call.ring_expires_at.getTime());
  return start + config.CALL_MAX_DURATION_MINUTES * 60_000;
}

export async function finishCall(db: PoolClient, deliver: Deliver, services: Services, call: CallRow,
  reason: "ended" | "hangup"): Promise<CallRow> {
  await db.query("UPDATE calls SET state = 'ended' WHERE id = $1", [call.id]);
  const cleanupPending = await queueRoomCleanup(db, deliver, services, call.id);
  deliver([call.caller, call.callee], (account) => services.delivery.event([account], { type: "call.ended", callId: call.id, reason }));
  return { ...call, state: "ended", cleanupPending };
}

export async function expireCall(db: PoolClient, services: Services, deliver: Deliver, call: CallRow, now: Date): Promise<CallRow> {
  if (call.state === "accepted" && now.getTime() >= callDeadline(call, services.config)) {
    return finishCall(db, deliver, services, call, "ended");
  }
  if (call.state !== "ringing" || call.ring_expires_at > now) return call;
  await db.query("UPDATE calls SET state = 'expired' WHERE id = $1", [call.id]);
  await queueRoomCleanup(db, deliver, services, call.id);
  expired(services.delivery, deliver, call);
  return { ...call, state: "expired" };
}

export async function expireRingingCalls(services: Services): Promise<void> {
  await change(services.pool, async (db, deliver) => {
    const { rows } = await db.query<CallRow>(`
      UPDATE calls SET state = 'expired' WHERE id IN (
        SELECT id FROM calls WHERE state = 'ringing' AND ring_expires_at <= clock_timestamp()
        ORDER BY ring_expires_at LIMIT 25 FOR UPDATE SKIP LOCKED
      ) RETURNING *
    `);
    for (const call of rows) {
      await queueRoomCleanup(db, deliver, services, call.id);
      expired(services.delivery, deliver, call);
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

async function prepareRoom(services: Services, id: string): Promise<CallRow> {
  const reservation = await change(services.pool, async (db, deliver) => {
    const { call, now } = await lockCall(db, id);
    const fresh = await expireCall(db, services, deliver, call, now);
    if (fresh.state !== "accepted" || fresh.room_ready_at) return { call: fresh };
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
      LEAST(COALESCE(accepted_at, created_at), ring_expires_at) <= clock_timestamp() - $1 * interval '1 minute'
      OR (room_ready_at IS NULL AND room_retry_at <= clock_timestamp())
    ) ORDER BY room_retry_at LIMIT 10
  `, [services.config.CALL_MAX_DURATION_MINUTES]);
  for (const { id } of rows) await prepareRoom(services, id);
}

async function deliverRing(services: Services, callId: string) {
  const { pool, delivery } = services;
  const eligibleRing = async (db: PoolClient) => {
    const { call, accounts, friendship, now } = await lockCall(db, callId);
    const view = callView(call);
    if (!ringIsLive(view, now)) return;
    const eligibility = await ringEligibility(db, friendship, accounts, call.caller, call.callee, now, !!friendship.warmed_up_at);
    if (!eligibility.eligible || !ringIsLive(view, await dbNow(db))) return;
    return view;
  };
  const ring = await transact(pool, eligibleRing);
  if (!ring) return;
  // F-T-029-1643: keyed, so the socket send takes A and P before the session row and lockCall re-enters the held keys.
  await delivery.event([ring.callee], { type: "call.ringing", call: ring },
    keyedAuthorize([ring.caller, ring.callee], async (db) => !!await eligibleRing(db)));
  delivery.voip(ring.callee, async () => {
    const latest = await one<CallRow & Omit<Parameters<typeof callRingEligibility>[0], "calleeInQuietHours"> & {
      checkedAt: Date;
      quietHours: Account["quiet_hours"];
      callerHandle: string;
    }>(pool, `
      SELECT c.*, clock_timestamp() AS "checkedAt", a.handle AS "callerHandle", b.quiet_hours AS "quietHours",
        f.removed_at IS NULL AS "areFriends", f.warmed_up_at IS NOT NULL AS "warmedUp",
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
    `, [callId]);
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

export function registerCalls(app: FastifyInstance, services: Services): void {
  const { pool, config, rate, delivery } = services;
  app.post("/v1/calls", async (request, reply) => {
    const session = await bearerSession(pool, request);
    const me = session.accountId;
    const { friendshipId } = parse(CallRequest, request.body);
    await rate.check("calls", me);
    const result = await change(pool, async (db, deliver) => {
      const { friendship, accounts } = await lockActiveFriendship(db, friendshipId, me);
      const callee = otherFriend(friendship, me);
      const now = await dbNow(db);
      const warmed = await warmUp(db, friendship, now, deliver, services);
      const eligibility = await ringEligibility(db, friendship, accounts, me, callee, now, warmed);
      if (!eligibility.eligible) throw new HttpError(409, eligibility.reason, true);
      const previous = await one<CallRow>(db, `
        SELECT * FROM calls WHERE state IN ('ringing','accepted')
          AND ((caller = $1 AND callee = $2) OR (caller = $2 AND callee = $1)) FOR UPDATE
      `, [me, callee]);
      if (previous) {
        const fresh = await expireCall(db, services, deliver, previous, await dbNow(db));
        if (fresh.cleanupPending) throw new HttpError(503, "internal", true);
        if (fresh.state === "accepted" && !await services.media.occupied(fresh.id)) {
          const ended = await finishCall(db, deliver, services, fresh, "ended");
          if (ended.cleanupPending) throw new HttpError(503, "internal", true);
        }
      }
      const ringStart = await dbNow(db);
      const ringEnd = new Date(ringStart.getTime() + config.CALL_RING_TIMEOUT_SECONDS * 1000);
      const call = await one<CallRow>(db, `
        INSERT INTO calls (id, friendship_id, caller, callee, created_at, ring_expires_at)
        VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING *
      `, [newOpaqueId("call"), friendshipId, me, callee, ringStart, ringEnd]);
      if (!call) throw new HttpError(409, "conflict", true);
      return call.id;
    });
    const current = await change(pool, async (db, deliver) => {
      const { call, now } = await lockCall(db, result, me);
      const fresh = await expireCall(db, services, deliver, call, now);
      if (fresh.state === "ringing") deliver([fresh.callee], () => deliverRing(services, result));
      return fresh;
    });
    return reply.code(201).send(callReply(request, reply, session, current));
  });

  app.get("/v1/calls/:callId", async (request, reply) => {
    const session = await bearerSession(pool, request);
    const id = param(request, "callId", CallId);
    return callReply(request, reply, session, await readCall(pool, id, session.accountId, config.CALL_MAX_DURATION_MINUTES));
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
    let result = terminal ?? await change(pool, async (db, deliver) => {
      const { call, accounts, friendship, now } = await lockCall(db, id, me);
      const fresh = await expireCall(db, services, deliver, call, now);
      if (accounts.get(me)?.status !== "active") throw new HttpError(401, "unauthorized", true);
      if (fresh.cleanupPending) throw new HttpError(503, "internal", true);
      if (fresh.state === "expired") throw new HttpError(409, "ring_expired", true);
      if (action !== "end" && (action === "cancel" ? call.caller : call.callee) !== me) {
        throw new HttpError(404, "not_found");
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
      if (action === "accept") {
        if (await roomCleanupPending(db, id)) throw new HttpError(503, "internal", true);
        const warmed = await warmUp(db, friendship, now, deliver, services);
        const eligibility = await ringEligibility(db, friendship, accounts, call.caller, call.callee, now, warmed);
        if (!eligibility.eligible) throw new HttpError(409, eligibility.reason, true);
      }
      if (action === "end") return finishCall(db, deliver, services, fresh, "hangup");
      const state = { accept: "accepted", decline: "declined", cancel: "cancelled" } as const;
      const next = state[action];
      const changed = await one<CallRow>(db, `
        UPDATE calls SET state = $2, accepted_at = CASE WHEN $2 = 'accepted' THEN clock_timestamp() ELSE accepted_at END,
          accept_session_digest = CASE WHEN $2 = 'accepted' THEN $3::text END
        WHERE id = $1
          AND (state <> 'ringing' OR ring_expires_at > clock_timestamp())
        RETURNING *
      `, [id, next, next === "accepted" ? acceptDigest(id, session.tokenHash) : null]);
      if (!changed) {
        await expireCall(db, services, deliver, fresh, await dbNow(db));
        throw new HttpError(409, "ring_expired", true);
      }
      if (next !== "accepted") {
        await queueRoomCleanup(db, deliver, services, id);
        deliver([call.caller, call.callee], (account) => delivery.event([account], { type: `call.${next}`, callId }));
      }
      return changed;
    });
    if (action === "accept" && result.state === "accepted" && !result.room_ready_at) {
      result = await prepareRoom(services, id);
      if (result.state === "accepted" && !result.room_ready_at) throw new HttpError(503, "internal");
    }
    if (result.cleanupPending) throw new HttpError(503, "internal");
    if (action === "end") await confirmRoomCleanup(services, id);
    return callReply(request, reply, session, result);
  });
}
