import {
  Call, CallAction, CallId, CallRequest, callRingEligibility, isWithinQuietHours, newOpaqueId, ringIsLive,
} from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";

import { viewer } from "../auth/routes.js";
import { consents, warmUp } from "../consent/routes.js";
import { blocked, dbNow, lockAccounts, one, transact, type Account } from "../db.js";
import { change, type Deliver, type Delivery } from "../delivery.js";
import { lockFriendship, otherFriend, type FriendRow } from "../friends.js";
import { HttpError, param, parse, requireSame } from "../http.js";
import type { Services } from "../services.js";

export interface CallRow {
  id: string;
  friendship_id: string;
  caller: string;
  callee: string;
  state: Call["state"];
  created_at: Date;
  ring_expires_at: Date;
}

export function callView(row: CallRow): Call {
  return Call.parse({
    id: row.id, friendshipId: row.friendship_id, caller: row.caller, callee: row.callee,
    state: row.state, createdAt: row.created_at.toISOString(), ringExpiresAt: row.ring_expires_at.toISOString(),
  });
}

export async function lockCall(db: PoolClient, id: string, viewerId?: string) {
  const initial = await one<CallRow>(db, "SELECT * FROM calls WHERE id = $1", [id]);
  if (!initial || (viewerId && viewerId !== initial.caller && viewerId !== initial.callee)) {
    throw new HttpError(404, "not_found");
  }
  const accounts = await lockAccounts(db, initial.caller, initial.callee);
  const call = (await one<CallRow>(db, "SELECT * FROM calls WHERE id = $1 FOR UPDATE", [id]))!;
  const friendship = (await one<FriendRow>(db, "SELECT * FROM friendships WHERE id = $1", [call.friendship_id]))!;
  return { call, accounts, friendship, now: await dbNow(db) };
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
  deliver(() => delivery.event([row.caller, row.callee], { type: "call.expired", callId: row.id }));
  deliver(() => delivery.standard(row.callee, { kind: "call.missed", friendshipId: row.friendship_id }));
}

export async function expireCall(db: PoolClient, delivery: Delivery, deliver: Deliver, call: CallRow, now: Date): Promise<CallRow> {
  if (call.state !== "ringing" || call.ring_expires_at > now) return call;
  await db.query("UPDATE calls SET state = 'expired' WHERE id = $1", [call.id]);
  expired(delivery, deliver, call);
  return { ...call, state: "expired" };
}

export async function expireRingingCalls({ pool, delivery }: Services): Promise<void> {
  await change(pool, async (db, deliver) => {
    const { rows } = await db.query<CallRow>(`
      UPDATE calls SET state = 'expired' WHERE state = 'ringing' AND ring_expires_at <= clock_timestamp() RETURNING *
    `);
    for (const call of rows) expired(delivery, deliver, call);
  });
}

async function deliverRing(services: Services, callId: string) {
  const { pool, delivery } = services;
  await transact(pool, async (db) => {
    const { call, accounts, friendship, now } = await lockCall(db, callId);
    const view = callView(call);
    if (!ringIsLive(view, now)) return;
    const eligibility = await ringEligibility(db, friendship, accounts, call.caller, call.callee, now, !!friendship.warmed_up_at);
    if (!eligibility.eligible || !ringIsLive(view, await dbNow(db))) return;
    delivery.event([call.callee], { type: "call.ringing", call: view });
    if (ringIsLive(view, await dbNow(db))) {
      await delivery.voip(call.callee, {
        kind: "call.ringing", callId, friendshipId: view.friendshipId, ringExpiresAt: view.ringExpiresAt,
        callerHandle: accounts.get(call.caller)!.handle,
      });
    }
  });
}

export function endDelivery(deliver: Deliver, services: Services, call: CallRow, reason: "ended" | "hangup"): void {
  deliver(() => services.delivery.event([call.caller, call.callee], { type: "call.ended", callId: call.id, reason }));
  if (call.state === "accepted") deliver(() => services.deleteRoom(call.id));
}

export function registerCalls(app: FastifyInstance, services: Services): void {
  const { pool, config, rate, delivery } = services;
  app.post("/v1/calls", async (request, reply) => {
    const me = await viewer(pool, request);
    const { friendshipId } = parse(CallRequest, request.body);
    await rate.check("calls", me);
    const result = await change(pool, async (db, deliver) => {
      const { friendship, accounts } = await lockFriendship(db, friendshipId, me);
      const callee = otherFriend(friendship, me);
      const now = await dbNow(db);
      const warmed = await warmUp(db, friendship, now, deliver, services);
      const eligibility = await ringEligibility(db, friendship, accounts, me, callee, now, warmed);
      if (!eligibility.eligible) throw new HttpError(409, eligibility.reason, true);
      const { rows } = await db.query<CallRow>(`
        UPDATE calls SET state = 'expired' WHERE state = 'ringing' AND ring_expires_at <= $3
        AND ((caller = $1 AND callee = $2) OR (caller = $2 AND callee = $1)) RETURNING *
      `, [me, callee, now]);
      for (const row of rows) expired(delivery, deliver, row);
      const ringStart = await dbNow(db);
      const ringEnd = new Date(ringStart.getTime() + config.CALL_RING_TIMEOUT_SECONDS * 1000);
      const call = await one<CallRow>(db, `
        INSERT INTO calls (id, friendship_id, caller, callee, created_at, ring_expires_at)
        VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING *
      `, [newOpaqueId("call"), friendshipId, me, callee, ringStart, ringEnd]);
      if (!call) throw new HttpError(409, "conflict", true);
      const fresh = await expireCall(db, delivery, deliver, call, await dbNow(db));
      if (fresh.state === "ringing") deliver(() => deliverRing(services, call.id));
      return callView(fresh);
    });
    return reply.code(201).send(result);
  });

  app.get("/v1/calls/:callId", async (request) => {
    const me = await viewer(pool, request);
    const id = param(request, "callId", CallId);
    return change(pool, async (db, deliver) => {
      const { call, now, accounts } = await lockCall(db, id, me);
      const fresh = await expireCall(db, delivery, deliver, call, now);
      if (accounts.get(me)?.status !== "active") throw new HttpError(401, "unauthorized", true);
      return callView(fresh);
    });
  });

  app.post("/v1/calls/:callId/actions", async (request) => {
    const me = await viewer(pool, request);
    const id = param(request, "callId", CallId);
    const { callId, action } = parse(CallAction, request.body);
    requireSame(callId, id);
    return change(pool, async (db, deliver) => {
      const { call, accounts, friendship, now } = await lockCall(db, id, me);
      const fresh = await expireCall(db, delivery, deliver, call, now);
      if (accounts.get(me)?.status !== "active") throw new HttpError(401, "unauthorized", true);
      if (fresh.state === "expired") throw new HttpError(409, "ring_expired", true);
      if (action !== "end" && (action === "cancel" ? call.caller : call.callee) !== me) {
        throw new HttpError(404, "not_found");
      }
      if ((action === "end" ? "accepted" : "ringing") !== fresh.state) throw new HttpError(409, "conflict");
      if (action === "accept") {
        const warmed = await warmUp(db, friendship, now, deliver, services);
        const eligibility = await ringEligibility(db, friendship, accounts, call.caller, call.callee, now, warmed);
        if (!eligibility.eligible) throw new HttpError(409, eligibility.reason, true);
      }
      const state = { accept: "accepted", decline: "declined", cancel: "cancelled", end: "ended" } as const;
      const next = state[action];
      const changed = await one(db, `
        UPDATE calls SET state = $2 WHERE id = $1
          AND (state <> 'ringing' OR ring_expires_at > clock_timestamp())
        RETURNING id
      `, [id, next]);
      if (!changed) {
        await expireCall(db, delivery, deliver, fresh, await dbNow(db));
        throw new HttpError(409, "ring_expired", true);
      }
      if (next === "ended") endDelivery(deliver, services, call, "hangup");
      else deliver(() => delivery.event([call.caller, call.callee], { type: `call.${next}`, callId }));
      return callView({ ...call, state: next });
    });
  });
}
