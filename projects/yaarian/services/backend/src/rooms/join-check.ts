import { roomTokenEligibility } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { callDeadline, expireCall, lockCall, relationship } from "../calls/routes.js";
import { warmUp } from "../consent/routes.js";
import { dbNow, one, type Db } from "../db.js";
import { change, type Deliver } from "../delivery.js";
import type { Services } from "../services.js";
import { queueRoomCleanup, type RoomInfo } from "./media.js";

// T-019.1d-i (join-check design section 2): the decision for a verified `participant_joined` stored in the inbox.
// The removal that follows a denial is T-019.1d-ii; here a denial only commits the removal item.

// "outdated" and "locked" never leave this module: they retry within the lock budget.
export type JoinOutcome = "allowed" | "denied" | "ignored" | "done" | "pending";
// Any failure while checking (database, LiveKit probe, lock budget). Callers treat it as "remove" (fail closed).
export class JoinCheckError extends Error {}

// A statement may wait for locks up to the budget, then needs this much to run.
const STATEMENT_SLACK_MS = 2_000;

interface InboxRow {
  event_id: string;
  kind: string;
  work: string;
  room_name: string;
  room_sid: string;
  identity: string;
  participant_sid: string;
}

// What the probe is compared against. Read without a lock before the probe and again under the lock; a difference
// means the probe describes an older generation and must be repeated (F-T-019-203).
interface Generation { nonce: string | null; sid: string | null; provisioning: string | null; cleanup: boolean }

function readGeneration(db: Db, callId: string): Promise<Generation | undefined> {
  return one<Generation>(db, `
    SELECT c.room_nonce AS nonce, c.room_sid AS sid,
      (SELECT nonce FROM room_provisioning WHERE call_id = c.id) AS provisioning,
      EXISTS (SELECT 1 FROM room_cleanup WHERE call_id = c.id) AS cleanup
    FROM calls c WHERE c.id = $1`, [callId]);
}

const sameGeneration = (a: Generation, b: Generation) =>
  a.nonce === b.nonce && a.sid === b.sid && a.provisioning === b.provisioning && a.cleanup === b.cleanup;

async function probeRoom({ media }: Pick<Services, "media">, name: string): Promise<RoomInfo | null> {
  const named = (await media.rooms([name])).filter((room) => room.name === name);
  // Two rooms with one name cannot be told apart by name: an uncertain probe.
  if (named.length > 1) throw new JoinCheckError();
  return named[0] ?? null;
}

async function completeRow(db: Db, eventId: string): Promise<void> {
  await db.query(`UPDATE livekit_inbox SET state = 'done', completed_at = clock_timestamp(),
    room_name = NULL, room_sid = NULL, identity = NULL, participant_sid = NULL WHERE event_id = $1 AND state = 'pending'`, [eventId]);
}

async function cleanupDueNow(db: PoolClient, deliver: Deliver, services: Services, callId: string): Promise<void> {
  await queueRoomCleanup(db, deliver, services, callId);
  await db.query("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [callId]);
}

// Step 3 to 5 under the call lock; no RPC runs here. Returns "outdated" when the probe no longer matches.
async function decideUnderLock(db: PoolClient, deliver: Deliver, services: Services, row: InboxRow,
  snapshot: Generation, room: RoomInfo | null): Promise<JoinOutcome | "outdated"> {
  const { call, accounts, friendship, now } = await lockCall(db, row.room_name);
  const retained = (await readGeneration(db, call.id))!;
  if (!sameGeneration(snapshot, retained)) return "outdated";
  let live = await expireCall(db, services, deliver, call, now);
  const party = await one<{ account_id: string }>(db,
    "SELECT account_id FROM call_participants WHERE call_id = $1 AND identity = $2", [call.id, row.identity]);
  const isParty = party !== undefined && [call.caller, call.callee].includes(party.account_id);
  const warmed = await warmUp(db, friendship, now, deliver, services);
  const eligible = roomTokenEligibility({
    ...await relationship(db, friendship, accounts, call.caller, call.callee, warmed),
    requesterIsParticipant: isParty, callState: live.state,
  }).eligible;
  const currentGeneration = live.room_ready_at !== null && retained.sid !== null && retained.nonce !== null
    && retained.provisioning === null && !retained.cleanup
    && room?.sid === retained.sid && room.metadata === retained.nonce && row.room_sid === retained.sid;
  let allowed = isParty && eligible && live.state === "accepted" && currentGeneration;
  if (allowed) {
    const checked = await dbNow(db);
    if (checked.getTime() >= callDeadline(live, services.config)) {
      live = await expireCall(db, services, deliver, live, checked);
      allowed = false;
    }
  }
  if (allowed) {
    await completeRow(db, row.event_id);
    return "allowed";
  }
  // An ended, expired, declined, cancelled or ringing call must have no room; a bad participant of a live call
  // never destroys it. The stale-room repair of a live call is T-019.1e.
  if (live.state !== "accepted") await cleanupDueNow(db, deliver, services, call.id);
  await db.query("UPDATE livekit_inbox SET work = 'remove', retry_at = clock_timestamp() WHERE event_id = $1", [row.event_id]);
  return "denied";
}

async function attempt(services: Services, eventId: string, deadline: number): Promise<JoinOutcome | "outdated"> {
  const { pool } = services;
  const row = await one<InboxRow>(pool, `SELECT event_id, kind, work, room_name, room_sid, identity, participant_sid
    FROM livekit_inbox WHERE event_id = $1 AND state = 'pending'`, [eventId]);
  if (!row) return "done";
  if (row.kind !== "participant_joined" || row.work !== "check") return "pending";
  const snapshot = await readGeneration(pool, row.room_name);
  if (!snapshot) {
    // Scope own_calls: a room that is no call in this database is none of our business (exclusive scope is T-019.1g).
    await completeRow(pool, eventId);
    return "ignored";
  }
  const room = await probeRoom(services, row.room_name);
  const wait = Math.max(1, Math.floor(deadline - Date.now()));
  return change(pool, async (db, deliver) => {
    await db.query(`SET LOCAL lock_timeout = ${wait}`);
    await db.query(`SET LOCAL statement_timeout = ${wait + STATEMENT_SLACK_MS}`);
    const locked = await one<InboxRow>(db, `SELECT event_id, kind, work, room_name, room_sid, identity, participant_sid
      FROM livekit_inbox WHERE event_id = $1 AND state = 'pending' FOR UPDATE`, [eventId]);
    if (!locked) return "done";
    if (locked.work !== "check") return "pending";
    return decideUnderLock(db, deliver, services, locked, snapshot, room);
  });
}

// Decides one stored join. Resolves with the outcome once the decision is committed, and rejects with
// JoinCheckError when no decision could be made within the lock budget (including every probe or database error).
export async function processInboxEvent(services: Services, eventId: string): Promise<JoinOutcome> {
  const deadline = Date.now() + services.config.JOIN_CHECK_LOCK_WAIT_MS;
  try {
    while (Date.now() < deadline) {
      const outcome = await attempt(services, eventId, deadline);
      if (outcome !== "outdated") return outcome;
    }
  } catch {
    // A probe or database error, or the lock wait ran out (lock_timeout equals the remaining budget): not decided.
  }
  throw new JoinCheckError();
}
