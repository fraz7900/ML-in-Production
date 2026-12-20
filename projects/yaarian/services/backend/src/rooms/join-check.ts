import { createHash } from "node:crypto";

import { roomTokenEligibility } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { callDeadline, expireCall, lockCall, relationship } from "../calls/routes.js";
import { warmUp } from "../consent/routes.js";
import { dbNow, lockAccounts, one, transact, type Db } from "../db.js";
import { change, type Deliver } from "../delivery.js";
import type { Services } from "../services.js";
import { queueRoomCleanup, type RoomInfo } from "./media.js";

// T-019.1d (join-check design sections 1, 2 and 4.2): the decision for a verified `participant_joined` stored in the
// inbox, the removal of a denied participant, and the fail-closed path.

// "outdated" retries within the lock budget and "removal" resumes a committed item; neither leaves this module.
export type JoinOutcome = "allowed" | "denied" | "ignored" | "done" | "pending";
// Any failure while checking (database, LiveKit probe, lock budget). Callers treat it as "remove" (fail closed).
export class JoinCheckError extends Error {}

// A statement may wait for locks up to the budget, then needs this much to run.
const STATEMENT_SLACK_MS = 2_000;

// Refresh the lock and statement timeouts against the same deadline between stages (F-T-019-1201).
// An exhausted deadline is a check error.
async function limitWaits(db: PoolClient, deadline: number): Promise<void> {
  const left = Math.floor(deadline - performance.now());
  if (left < 1) throw new JoinCheckError();
  await db.query(`SET LOCAL lock_timeout = ${left}`);
  await db.query(`SET LOCAL statement_timeout = ${left + STATEMENT_SLACK_MS}`);
}

// The caller can stop waiting while acquiring a connection, probing or deciding. Once a decision is ready to
// commit, wait for its DB result. A timed-out decision must throw inside the transaction so it rolls back.
function within<T>(deadline: number, work: (beforeDecisionCommit: () => void) => Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  let timedOut = false;
  const expired = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(new JoinCheckError());
    }, Math.ceil(deadline - performance.now()));
  });
  const beforeDecisionCommit = () => {
    if (timedOut || performance.now() >= deadline) throw new JoinCheckError();
    clearTimeout(timer);
  };
  return Promise.race([work(beforeDecisionCommit), expired]).finally(() => clearTimeout(timer));
}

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

type Attempt = JoinOutcome | "outdated" | "removal";

async function attempt(services: Services, eventId: string, deadline: number,
  beforeDecisionCommit: () => void): Promise<Attempt> {
  const { pool } = services;
  // The first reads are bounded like every later statement (F-T-019-1202).
  const first = await transact(pool, async (db) => {
    await limitWaits(db, deadline);
    const row = await one<InboxRow>(db, `SELECT event_id, kind, work, room_name, room_sid, identity, participant_sid
      FROM livekit_inbox WHERE event_id = $1 AND state = 'pending'`, [eventId]);
    if (!row) return "done" as const;
    if (row.kind !== "participant_joined") return "pending" as const;
    if (row.work === "remove") return "removal" as const;
    const snapshot = await readGeneration(db, row.room_name);
    if (!snapshot) {
      // Scope own_calls: a room that is no call in this database is none of our business (exclusive scope is T-019.1g).
      await limitWaits(db, deadline);
      await completeRow(db, eventId);
      beforeDecisionCommit();
      return "ignored" as const;
    }
    return { row, snapshot };
  });
  if (typeof first === "string") return first;
  const { row, snapshot } = first;
  const room = await probeRoom(services, row.room_name);
  return change(pool, async (db, deliver) => {
    await limitWaits(db, deadline);
    const locked = await one<InboxRow>(db, `SELECT event_id, kind, work, room_name, room_sid, identity, participant_sid
      FROM livekit_inbox WHERE event_id = $1 AND state = 'pending' FOR UPDATE`, [eventId]);
    if (!locked) return "done";
    if (locked.work !== "check") return "removal";
    // lockCall takes these locks in this order with no budget of its own, and a wait per statement could add up to
    // more than the budget (F-T-019-1201). Take them here, each wait limited to what is left; lockCall then finds
    // them already held.
    const parties = await one<{ caller: string; callee: string }>(db, "SELECT caller, callee FROM calls WHERE id = $1", [locked.room_name]);
    if (!parties) throw new JoinCheckError();
    await limitWaits(db, deadline);
    await lockAccounts(db, parties.caller, parties.callee);
    await limitWaits(db, deadline);
    await db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [locked.room_name]);
    await limitWaits(db, deadline);
    const outcome = await decideUnderLock(db, deliver, services, locked, snapshot, room);
    if (outcome !== "outdated") beforeDecisionCommit();
    return outcome;
  });
}

// Decides one stored join and, when it is denied (or a committed removal item is resumed), removes the participant.
// Resolves once the decision is committed; a removal that stays uncertain is retried by retryInbox, never dropped.
// Rejects with JoinCheckError when no decision could be made within the lock budget (including every probe or
// database error): the caller then fails closed.
export async function processInboxEvent(services: Services, eventId: string, controls?: JoinControls): Promise<JoinOutcome> {
  const deadline = performance.now() + services.config.JOIN_CHECK_LOCK_WAIT_MS;
  let outcome: Attempt | undefined;
  try {
    while (performance.now() < deadline && (outcome === undefined || outcome === "outdated")) {
      outcome = await within(deadline, (beforeCommit) => attempt(services, eventId, deadline, beforeCommit));
    }
  } catch {
    // A probe or database error, or the lock wait ran out (lock_timeout equals the remaining budget): not decided.
  }
  if (outcome === undefined || outcome === "outdated") throw new JoinCheckError();
  if (outcome !== "denied" && outcome !== "removal") return outcome;
  await carryOutRemoval(services, eventId, controls).catch(() => undefined);
  return "denied";
}

// ---- Removal (design 4.2). Everything from here to the retry loop talks to LiveKit only, except the bookkeeping.

export type RemovalPath = "join" | "fail_closed";
// Test-only observation point, passed in by code and never reachable from configuration.
export interface JoinControls { onRemoval?(entry: { path: RemovalPath; room: string; identity: string }): void }
export interface RemovalTarget { roomName: string; roomSid: string; identity: string; participantSid: string }
export type FailClosedItem = RemovalTarget & { id: string };

type Removal = { done: false } | { done: true; replacement?: string | undefined };
const MAX_REMOVALS_PER_PASS = 2;
const COMPLETED_RETENTION = "1 hour";

// Only a successful list completes the item; a failed or ambiguous list, or a remove that has no visible effect,
// leaves it open. RemoveParticipant addresses an identity, so every step is bound to the room and participant SIDs.
async function removeParticipant({ media }: Pick<Services, "media">, target: RemovalTarget, path: RemovalPath,
  controls?: JoinControls): Promise<Removal> {
  try {
    for (let removals = 0; ; removals += 1) {
      const named = (await media.rooms([target.roomName])).filter((room) => room.name === target.roomName);
      if (named.length > 1) return { done: false };
      if (!named[0] || named[0].sid !== target.roomSid) return { done: true };
      const present = (await media.participants(target.roomName)).find((entry) => entry.identity === target.identity);
      if (!present || present.sid !== target.participantSid) return { done: true, replacement: present?.sid };
      if (removals === MAX_REMOVALS_PER_PASS) return { done: false };
      controls?.onRemoval?.({ path, room: target.roomName, identity: target.identity });
      // The reply (success, 404, a lost reply) is inconclusive: the next list decides.
      await media.remove(target.roomName, target.identity).catch(() => undefined);
    }
  } catch {
    return { done: false };
  }
}

// A replacement with the same identity gets the same section 2 decision, keyed by its own participant SID.
async function queueFreshCheck(db: Db, target: RemovalTarget, participantSid: string): Promise<void> {
  const eventId = `syn_${createHash("sha256").update(`${target.roomSid}\0${participantSid}`).digest("hex")}`;
  await db.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid)
    VALUES ($1, 'participant_joined', floor(extract(epoch FROM clock_timestamp())), $2, $3, $4, $5) ON CONFLICT (event_id) DO NOTHING`,
  [eventId, target.roomName, target.roomSid, target.identity, participantSid]);
}

// Back off (1 s growing to 30 s) and raise the fixed-code alert once per item at the configured attempts or age.
async function postpone(services: Services, eventId: string): Promise<void> {
  const { pool, config } = services;
  const row = await one<{ warn: boolean }>(pool, `
    UPDATE livekit_inbox SET attempts = attempts + 1, retry_at = clock_timestamp() + least(attempts + 1, 30) * interval '1 second'
    WHERE event_id = $1 AND state = 'pending'
    RETURNING NOT alerted AND (attempts >= $2 OR received_at <= clock_timestamp() - $3 * interval '1 second') AS warn
  `, [eventId, config.ROOM_CLEANUP_ALERT_ATTEMPTS, config.ROOM_CLEANUP_ALERT_AGE_SECONDS]);
  if (!row?.warn) return;
  await pool.query("UPDATE livekit_inbox SET alerted = true WHERE event_id = $1", [eventId]);
  services.warnRoomCleanup();
}

async function finishRemoval(services: Services, eventId: string, target: RemovalTarget, result: Removal): Promise<void> {
  if (!result.done) return postpone(services, eventId);
  if (result.replacement) await queueFreshCheck(services.pool, target, result.replacement);
  await completeRow(services.pool, eventId);
}

async function carryOutRemoval(services: Services, eventId: string, controls?: JoinControls): Promise<void> {
  const row = await one<InboxRow>(services.pool, `SELECT event_id, kind, work, room_name, room_sid, identity, participant_sid
    FROM livekit_inbox WHERE event_id = $1 AND state = 'pending' AND work = 'remove'`, [eventId]);
  if (!row) return;
  const target = { roomName: row.room_name, roomSid: row.room_sid, identity: row.identity, participantSid: row.participant_sid };
  await finishRemoval(services, eventId, target, await removeParticipant(services, target, "join", controls));
}

// Section 1: any check error removes the verified target at once, with no database dependency. The item is then
// persisted if the database allows; a DB error never implies call termination, only this participant's removal.
async function failClosed(services: Services, item: FailClosedItem, controls?: JoinControls): Promise<void> {
  const result = await removeParticipant(services, item, "fail_closed", controls);
  try {
    if (!result.done) await services.pool.query("UPDATE livekit_inbox SET work = 'remove' WHERE event_id = $1 AND state = 'pending'", [item.id]);
    await finishRemoval(services, item.id, item, result);
  } catch {
    // The database is unavailable: the removal above did not depend on it.
  }
}

export function joinChecker(services: Services, controls?: JoinControls) {
  return {
    check: (eventId: string) => processInboxEvent(services, eventId, controls),
    failClosed: (item: FailClosedItem) => failClosed(services, item, controls),
  };
}

// Maintenance pass: prune completed rows after 1 h (pending rows never age out), then retry due pending joins.
export async function retryInbox(services: Services, controls?: JoinControls): Promise<void> {
  const { pool } = services;
  await pool.query(`DELETE FROM livekit_inbox WHERE state = 'done' AND completed_at < clock_timestamp() - interval '${COMPLETED_RETENTION}'`);
  const { rows } = await pool.query<{ event_id: string }>(`SELECT event_id FROM livekit_inbox
    WHERE state = 'pending' AND kind = 'participant_joined' AND retry_at <= clock_timestamp() ORDER BY retry_at LIMIT 10`);
  for (const { event_id: eventId } of rows) {
    await processInboxEvent(services, eventId, controls).catch(async () => {
      const stored = await one<InboxRow>(pool, `SELECT event_id, kind, work, room_name, room_sid, identity, participant_sid
        FROM livekit_inbox WHERE event_id = $1 AND state = 'pending'`, [eventId]);
      if (!stored) return;
      await failClosed(services, { id: eventId, roomName: stored.room_name, roomSid: stored.room_sid, identity: stored.identity,
        participantSid: stored.participant_sid }, controls);
    });
  }
}
