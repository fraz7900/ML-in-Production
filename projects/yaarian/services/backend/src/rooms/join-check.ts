import { createHash } from "node:crypto";

import type { CallRefusalReason } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { callDeadline, expireCall, lockCall } from "../calls/routes.js";
import { dbNow, lockPairKeys, one, setStatementTimeout, transact, type Db } from "../db.js";
import { change, type Deliver } from "../delivery.js";
import { HttpError } from "../http.js";
import type { Services } from "../services.js";
import { openAttendance, RECORD_NEEDS_JOIN_TIME_MS } from "./attendance.js";
import { joinRefusalReason, roomDecision } from "./eligibility.js";
import { JoinCheckError, joinClock, waitForPhase, type Phase } from "./join-phases.js";
import { isStaleRoom, queueRoomCleanup, type RoomInfo } from "./media.js";

// T-019.1d (join-check design sections 1, 2 and 4.2): the decision for a verified `participant_joined` stored in the
// inbox, the removal of a denied participant, and the fail-closed path.

// "outdated" retries within the lock budget and "removal" resumes a committed item; neither leaves this module.
export type JoinOutcome = "allowed" | "denied" | "ignored" | "done" | "pending";
// Any failure while checking (database, LiveKit probe, lock budget). Callers treat it as "remove" (fail closed).
export { JoinCheckError } from "./join-phases.js";

// Event ids of the inventory sweep's synthetic checks (design 4.5).
export const SWEEP_EVENT_PREFIX = "swp_";

// A statement may wait for locks up to the budget, then needs this much to run.
const STATEMENT_SLACK_MS = 2_000;

// Refresh the lock and statement timeouts against the same deadline between stages (F-T-019-1201).
// An exhausted deadline is a check error.
async function limitWaits(db: PoolClient, deadline: number): Promise<void> {
  const left = Math.floor(deadline - joinClock.now());
  if (left < 1) throw new JoinCheckError();
  await db.query(`SET LOCAL lock_timeout = ${left}`);
  await setStatementTimeout(db, left + STATEMENT_SLACK_MS);
}

export interface InboxRow {
  event_id: string;
  kind: string;
  work: string;
  room_name: string;
  room_sid: string;
  identity: string;
  participant_sid: string;
  received_at?: Date;
}

// What the probe is compared against. Read without a lock before the probe and again under the lock; a difference
// means the probe describes an older generation and must be repeated (F-T-019-203).
interface Generation { nonce: string | null; sid: string | null; provisioning: string | null; cleanup: boolean; state: string }

const GENERATION = `c.room_nonce AS nonce, c.room_sid AS sid, c.state,
  (SELECT nonce FROM room_provisioning WHERE call_id = c.id) AS provisioning,
  EXISTS (SELECT 1 FROM room_cleanup WHERE call_id = c.id) AS cleanup`;

function readGeneration(db: Db, callId: string): Promise<Generation | undefined> {
  return one<Generation>(db, `SELECT ${GENERATION} FROM calls c WHERE c.id = $1`, [callId]);
}

// A durable reference proves ownership even after deletion. Observe it and the call in the same statement.
function readRoomCall(db: Db, name: string) {
  return one<(Generation | { state: null }) & { known: boolean }>(db, `
    SELECT ${GENERATION}, r.id IS NOT NULL AS known
    FROM (VALUES ($1::text)) AS room(id)
    LEFT JOIN calls c ON c.id = room.id
    LEFT JOIN call_refs r ON r.id = room.id`, [name]);
}

const sameGeneration = (a: Generation, b: Generation) =>
  a.nonce === b.nonce && a.sid === b.sid && a.provisioning === b.provisioning && a.cleanup === b.cleanup;

export async function probeRoom({ media }: Pick<Services, "media">, name: string): Promise<RoomInfo | null> {
  const named = (await media.rooms([name])).filter((room) => room.name === name);
  // Two rooms with one name cannot be told apart by name: an uncertain probe.
  if (named.length > 1) throw new JoinCheckError();
  return named[0] ?? null;
}

async function completeRow(db: Db, eventId: string): Promise<void> {
  await db.query(`UPDATE livekit_inbox SET state = 'done', completed_at = clock_timestamp(),
    room_name = NULL, room_sid = NULL, identity = NULL, participant_sid = NULL WHERE event_id = $1 AND state = 'pending'`, [eventId]);
}

// Whether a removal of the same participant (room SID and participant SID) is already pending under another event id.
async function otherPendingRemoval(db: Db, eventId: string, roomSid: string | null, participantSid: string | null): Promise<boolean> {
  return Boolean(await one(db, `SELECT 1 FROM livekit_inbox
    WHERE state = 'pending' AND work = 'remove' AND event_id <> $1 AND room_sid = $2 AND participant_sid = $3`,
  [eventId, roomSid, participantSid]));
}

async function markRemoval(db: Db, row: InboxRow): Promise<void> {
  const duplicate = row.event_id.startsWith(SWEEP_EVENT_PREFIX) && await otherPendingRemoval(db, row.event_id, row.room_sid, row.participant_sid);
  if (duplicate) await completeRow(db, row.event_id);
  else await db.query("UPDATE livekit_inbox SET work = 'remove', retry_at = clock_timestamp() WHERE event_id = $1", [row.event_id]);
}

// A live call whose present room is not its retained generation, with nothing pending, is stale (design 3).
const differs = (retained: Generation, room: RoomInfo) => isStaleRoom(retained, { nonce: room.metadata, sid: room.sid });
const needsRepair = (retained: Generation, room: RoomInfo | null): room is RoomInfo =>
  room !== null && retained.provisioning === null && !retained.cleanup && differs(retained, room);

// Design 4.3 for a verified room_started, under the call lock; the probe is the one taken before the lock (never the
// event's SID alone). No RPC runs here.
async function decideRoomStarted(db: PoolClient, deliver: Deliver, services: Services, row: InboxRow,
  snapshot: Generation, room: RoomInfo | null): Promise<JoinOutcome | "outdated"> {
  const { call, now } = await lockCall(db, row.room_name);
  const retained = (await readGeneration(db, call.id))!;
  if (!sameGeneration(snapshot, retained)) return "outdated";
  const live = await expireCall(db, services, deliver, call, now);
  if (live.state !== "accepted") await queueRoomCleanup(db, deliver, services, call.id);
  else if (retained.cleanup) {
    // A repair is in progress: bind it to the probed room (kept attempts, age and alert), or drop it when that room is
    // the retained generation. An absent room only makes it due now.
    if (room && !differs(retained, room)) await db.query("DELETE FROM room_cleanup WHERE call_id = $1", [call.id]);
    else await db.query("UPDATE room_cleanup SET retry_at = clock_timestamp(), stale_sid = coalesce($2, stale_sid) WHERE call_id = $1",
      [call.id, room?.sid ?? null]);
  }
  else if (retained.provisioning !== null) await db.query("UPDATE calls SET room_retry_at = clock_timestamp() WHERE id = $1", [call.id]);
  else if (needsRepair(retained, room)) await queueRoomCleanup(db, deliver, services, call.id, room.sid);
  await completeRow(db, row.event_id);
  return "done";
}

// A refused join of a practice call, with the reason its log line gives. A friend call logs nothing.
interface LoggedRefusal { refusal: CallRefusalReason }

// Step 3 to 5 under the call lock; no RPC runs here. Returns "outdated" when the probe no longer matches.
async function decideUnderLock(db: PoolClient, deliver: Deliver, services: Services, row: InboxRow,
  snapshot: Generation, room: RoomInfo | null, deadline: number): Promise<JoinOutcome | "outdated" | LoggedRefusal> {
  const { call, accounts, friendship, now } = await lockCall(db, row.room_name);
  const retained = (await readGeneration(db, call.id))!;
  if (!sameGeneration(snapshot, retained)) return "outdated";
  let live = await expireCall(db, services, deliver, call, now);
  const party = await one<{ account_id: string }>(db,
    "SELECT account_id FROM call_participants WHERE call_id = $1 AND identity = $2", [call.id, row.identity]);
  const isParty = party !== undefined && [call.caller, call.callee].includes(party.account_id);
  const currentGeneration = live.room_ready_at !== null && retained.sid !== null && retained.nonce !== null
    && retained.provisioning === null && !retained.cleanup
    && room?.sid === retained.sid && room.metadata === retained.nonce && row.room_sid === retained.sid;
  const decision = await roomDecision(db, services, "join", { call: live, friendship, accounts, now,
    callState: live.state, requesterIsParticipant: isParty, roomCurrent: currentGeneration });
  const endedHere = call.state === "accepted" && live.state === "ended";
  let allowed = isParty && decision.eligible && live.state === "accepted" && currentGeneration;
  if (allowed) {
    const checked = await dbNow(db);
    if (checked.getTime() >= callDeadline(live, services.config)) {
      live = await expireCall(db, services, deliver, live, checked);
      allowed = false;
    }
  }
  if (allowed) {
    services.occupancy?.arrived(call.id, row.identity); // under the call lock: the loop reads this mark under it too
    await completeRow(db, row.event_id);
    if (call.kind === "practice") {
      const written = deadline - joinClock.now() >= RECORD_NEEDS_JOIN_TIME_MS && await openAttendance(db,
        { callId: call.id, accountId: party!.account_id, roomSid: row.room_sid, participantSid: row.participant_sid });
      if (!written) services.warnAttendanceUnwritten?.();
    }
    return "allowed";
  }
  // An ended, expired, declined, cancelled or ringing call must have no room; a bad participant of a live call
  // never destroys it, but a stale room of a live call is repaired, bound to the probed SID (design 3).
  if (live.state !== "accepted") await queueRoomCleanup(db, deliver, services, call.id);
  else if (needsRepair(retained, room)) await queueRoomCleanup(db, deliver, services, call.id, room.sid);
  // A sweep check for a participant whose removal is already pending adds no second item (F-T-019-7, F-T-019-2022).
  // Every decision commits its denial under this call lock, so the lookup cannot race another denial of the same call.
  // The removal itself is still attempted from the target in memory.
  await markRemoval(db, row);
  return call.kind === "practice" ? { refusal: joinRefusalReason(decision, endedHere) } : "denied";
}

// One refused connection gives one `join_refused` line, however often it is decided and whether the webhook's event or
// the sweep comes first (F-T-041-741, 742). The finished inbox row has lost its SIDs, so what was logged is remembered
// here: in memory only, never written or logged, the oldest forgotten first. After a restart a second line is possible.
export const MAX_LOGGED_REFUSALS = 1_000;
const loggedRefusals = new WeakMap<Services["delivery"], Set<string>>();

export function firstTime(seen: Set<string>, key: string, limit: number): boolean {
  if (seen.has(key)) return false;
  seen.add(key);
  if (seen.size > limit) seen.delete(seen.values().next().value!);
  return true;
}

export function firstRefusal(services: Pick<Services, "delivery">, { roomSid, participantSid }: RemovalTarget): boolean {
  const seen = loggedRefusals.get(services.delivery) ?? new Set<string>();
  loggedRefusals.set(services.delivery, seen);
  return firstTime(seen, JSON.stringify([roomSid, participantSid]), MAX_LOGGED_REFUSALS);
}

// One step of a check. "denied" and "removal" carry the verified target in memory, so the removal that follows never
// depends on another database read (F-T-019-1208).
type Step =
  | { outcome: "allowed" | "ignored" | "done" | "pending" | "outdated" }
  | { outcome: "close_erased"; roomName: string }
  | { outcome: "denied" | "removal"; target: RemovalTarget; refusal?: CallRefusalReason };

const targetOf = (row: InboxRow): RemovalTarget =>
  ({ roomName: row.room_name, roomSid: row.room_sid, identity: row.identity, participantSid: row.participant_sid });

// A join removes only its participant, so it also stores a room_started check that closes the room, one per room SID.
// A finished one was ended by a probe that found no room of the name, and a room made again has another SID.
async function queueErasedRoomClose(db: Db, row: InboxRow): Promise<void> {
  const eventId = `eras_${createHash("sha256").update(row.room_sid).digest("hex")}`;
  await db.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid)
    VALUES ($1, 'room_started', floor(extract(epoch FROM clock_timestamp())), $2, $3) ON CONFLICT (event_id) DO NOTHING`,
  [eventId, row.room_name, row.room_sid]);
}

async function decideErasedCall(db: Db, row: InboxRow): Promise<Step> {
  if (row.kind === "room_started") return { outcome: "close_erased", roomName: row.room_name };
  await queueErasedRoomClose(db, row);
  await markRemoval(db, row);
  return { outcome: "denied", target: targetOf(row) };
}

async function reclassifyMissingCall(db: Db, row: InboxRow): Promise<Step> {
  const current = await readRoomCall(db, row.room_name);
  if (!current?.known || current.state !== null) throw new JoinCheckError();
  return decideErasedCall(db, row);
}

async function attempt(services: Services, eventId: string, deadline: number, phase: Phase): Promise<Step> {
  const { pool } = services;
  // The first reads are bounded like every later statement (F-T-019-1202).
  const first = await transact(pool, async (db): Promise<{ step: Step } | { row: InboxRow; snapshot: Generation | null }> => {
    await limitWaits(db, deadline);
    const row = await one<InboxRow>(db, `SELECT event_id, kind, work, room_name, room_sid, identity, participant_sid
      FROM livekit_inbox WHERE event_id = $1 AND state = 'pending'`, [eventId]);
    if (!row) return { step: { outcome: "done" } };
    if (row.work === "remove") return { step: { outcome: "removal", target: targetOf(row) } };
    const found = await readRoomCall(db, row.room_name);
    if (!found) throw new JoinCheckError();
    if (found.state === null && !found.known) {
      // An unknown name is out of scope even on a dedicated LiveKit (D-188).
      await limitWaits(db, deadline);
      await completeRow(db, eventId);
      return { step: { outcome: "ignored" } };
    }
    return { row, snapshot: found.state === null ? null : found };
  }, {
    statementTimeoutMs: Math.max(0, Math.floor(deadline - joinClock.now())) + STATEMENT_SLACK_MS,
    beforeCommit: (result) => {
      if (!result) throw new JoinCheckError();
      if ("step" in result && result.step.outcome === "ignored") phase.gate();
    },
    afterCommit: (result) => {
      if (result && "step" in result) phase.observeCommit();
    },
  });
  if ("step" in first) return first.step;
  phase.checkDecisionTime();
  const { row, snapshot } = first;
  // A room_started for a call that is not accepted needs no probe: its room must go whatever it is (design 4.3).
  const room = !snapshot || (row.kind === "room_started" && snapshot.state !== "accepted")
    ? null : await probeRoom(services, row.room_name);
  phase.checkDecisionTime();
  return change(pool, async (db, deliver): Promise<Step> => {
    await limitWaits(db, deadline);
    const locked = await one<InboxRow>(db, `SELECT event_id, kind, work, room_name, room_sid, identity, participant_sid
      FROM livekit_inbox WHERE event_id = $1 AND state = 'pending' FOR UPDATE`, [eventId]);
    if (!locked) return { outcome: "done" };
    if (locked.work !== "check") return { outcome: "removal", target: targetOf(locked) };
    if (!snapshot) return decideErasedCall(db, locked);
    // lockCall takes these locks in this order with no budget of its own, and a wait per statement could add up to
    // more than the budget (F-T-019-1201). Take them here, in lockCall's order and modes (A S, P S, then the call row FOR
    // UPDATE; no account row lock of any mode, T-029 S5d-1), each wait limited to what is left; lockCall then finds them
    // already held.
    const parties = await one<{ caller: string; callee: string }>(db, "SELECT caller, callee FROM calls WHERE id = $1", [locked.room_name]);
    if (!parties) return reclassifyMissingCall(db, locked);
    const limit = () => limitWaits(db, deadline);
    await limit();
    await lockPairKeys(db, [parties.caller, parties.callee], "shared", limit);
    await limit();
    const call = await db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [locked.room_name]);
    await limit();
    if (!call.rowCount) return reclassifyMissingCall(db, locked);
    const decide = locked.kind === "room_started" ? decideRoomStarted : decideUnderLock;
    const decided = await decide(db, deliver, services, locked, snapshot, room, deadline);
    if (typeof decided !== "string") return { outcome: "denied", target: targetOf(locked), refusal: decided.refusal };
    return decided === "denied" ? { outcome: decided, target: targetOf(locked) } : { outcome: decided };
  }, {
    statementTimeoutMs: Math.max(0, Math.floor(deadline - joinClock.now())) + STATEMENT_SLACK_MS,
    beforeCommit: (result) => {
      if (!result) throw new JoinCheckError();
      // A room_started decision writes too ("done"), so it is gated like a join decision (R4, R5).
      if (result.outcome === "allowed" || result.outcome === "denied" || result.outcome === "done") phase.gate();
      else phase.checkDecisionTime();
    },
    // Logged only when the denial is committed.
    afterCommit: (step) => {
      phase.observeCommit();
      if (step?.outcome === "denied" && step.refusal && firstRefusal(services, step.target)) {
        services.warnJoinRefused?.(step.refusal);
      }
    },
    detach: (dispatch) => detachCleanup(services, dispatch),
  });
}

// Decides one stored join and, when it is denied (or a committed removal item is resumed), removes the participant.
// Resolves once the decision is committed; a removal that stays uncertain is retried by retryInbox, never dropped.
// Rejects with JoinCheckError when no decision could be made within the lock budget (including every probe or
// database error): the caller then fails closed.
export async function processInboxEvent(services: Services, eventId: string, controls?: JoinControls,
  deadline = joinClock.now() + services.config.JOIN_CHECK_LOCK_WAIT_MS): Promise<JoinOutcome> {
  requireTestControls(services.config, controls);
  let step: Step | undefined;
  try {
    while (joinClock.now() < deadline && (step === undefined || step.outcome === "outdated")) {
      step = await waitForPhase(deadline, (phase) => attempt(services, eventId, deadline, phase));
    }
  } catch {
    // A probe or database error, or the lock wait ran out (lock_timeout equals the remaining budget): not decided.
  }
  if (step === undefined || step.outcome === "outdated") throw new JoinCheckError();
  if (step.outcome === "close_erased") return closeErasedRoom(services, eventId, step.roomName);
  if (!("target" in step)) return step.outcome;
  await carryOutRemoval(services, eventId, step.target, controls).catch(() => undefined);
  return "denied";
}

const detachedByPool = new WeakMap<Services["pool"], Set<Promise<void>>>();

function detachCleanup(services: Services, dispatch: () => void | Promise<void>): void {
  trackDetached(services, Promise.resolve().then(dispatch).catch(() => services.delivery.warnDropped()));
}

function trackDetached(services: Services, pending: Promise<void>): void {
  if (services.config.DEPLOY_ENV !== "test") return;
  const work = detachedByPool.get(services.pool) ?? new Set<Promise<void>>();
  detachedByPool.set(services.pool, work);
  work.add(pending);
  void pending.then(() => work.delete(pending), () => work.delete(pending));
}

export async function drainDetached(services: Pick<Services, "pool" | "config">,
  drainRetries?: () => Promise<void>): Promise<void> {
  requireTestControls(services.config, {});
  const work = detachedByPool.get(services.pool);
  while (work?.size) await Promise.all(work);
  await drainRetries?.();
}

// ---- Removal (design 4.2). Everything from here to the retry loop talks to LiveKit only, except the bookkeeping.

export type RemovalPath = "join" | "fail_closed";
// Test-only observation point, passed in by code and never reachable from configuration.
export interface JoinControls { onRemoval?(entry: { path: RemovalPath; room: string; identity: string }): void }
export interface RemovalTarget { roomName: string; roomSid: string; identity: string; participantSid: string }
export type FailClosedItem = RemovalTarget & { id: string; firstSeen?: number };

type Removal = { done: false } | { done: true; replacement?: string | undefined };
const MAX_REMOVALS_PER_PASS = 2;
const COMPLETED_RETENTION = "1 hour";
const REMOVAL_PASS_BUDGET_MS = 5_000;
const RECORD_WRITE_BUDGET_MS = 2_500;
const RECORD_STATEMENT_TIMEOUT_MS = 2_000;
const MAX_UNPERSISTED_REMOVALS = 256;

// Only a successful list completes the item; a failed or ambiguous list, or a remove that has no visible effect,
// leaves it open. RemoveParticipant addresses an identity, so every step is bound to the room and participant SIDs.
async function removeParticipant({ media }: Pick<Services, "media">, target: RemovalTarget, path: RemovalPath,
  controls?: JoinControls): Promise<Removal> {
  return waitForPhase<Removal>(joinClock.now() + REMOVAL_PASS_BUDGET_MS, async (phase) => {
    const rpc = async <T>(send: () => Promise<T>): Promise<T> => {
      phase.checkDecisionTime();
      try { return await send(); } finally { phase.checkDecisionTime(); }
    };
    for (let removals = 0; ; removals += 1) {
      const named = (await rpc(() => media.rooms([target.roomName]))).filter((room) => room.name === target.roomName);
      if (named.length > 1) return { done: false };
      if (!named[0] || named[0].sid !== target.roomSid) return { done: true };
      // LiveKit identities are unique in a room. Two entries for one identity make the list ambiguous (any of them
      // could be the target): never complete on it and never remove by identity (F-T-019-1203).
      const sameIdentity = (await rpc(() => media.participants(target.roomName))).filter((entry) => entry.identity === target.identity);
      if (sameIdentity.length > 1) return { done: false };
      const present = sameIdentity[0];
      if (!present || present.sid !== target.participantSid) return { done: true, replacement: present?.sid };
      if (removals === MAX_REMOVALS_PER_PASS) return { done: false };
      controls?.onRemoval?.({ path, room: target.roomName, identity: target.identity });
      // The reply (success, 404, a lost reply) is inconclusive: the next list decides.
      await rpc(async () => {
        try { await media.remove(target.roomName, target.identity); } catch { /* The next list decides. */ }
      });
    }
  }).catch(() => ({ done: false }));
}

// A replacement with the same identity gets the same section 2 decision, keyed by its own participant SID.
async function queueFreshCheck(db: Db, target: RemovalTarget, participantSid: string): Promise<void> {
  const eventId = `syn_${createHash("sha256").update(`${target.roomSid}\0${participantSid}`).digest("hex")}`;
  await db.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid)
    VALUES ($1, 'participant_joined', floor(extract(epoch FROM clock_timestamp())), $2, $3, $4, $5) ON CONFLICT (event_id) DO NOTHING`,
  [eventId, target.roomName, target.roomSid, target.identity, participantSid]);
}

// Back off (1 s growing to 30 s) and raise the fixed-code alert once per item at the configured attempts or age.
async function postpone(db: Db, services: Services, eventId: string): Promise<void> {
  const { config } = services;
  await db.query(`UPDATE livekit_inbox SET attempts = attempts + 1,
    retry_at = clock_timestamp() + least(attempts + 1, 30) * interval '1 second' WHERE event_id = $1 AND state = 'pending'`, [eventId]);
  // One conditional statement claims the alert: of any number of overlapping attempts only the one that flips
  // `alerted` gets a row back (F-T-019-1204).
  const claimed = await one(db, `UPDATE livekit_inbox SET alerted = true WHERE event_id = $1 AND state = 'pending' AND NOT alerted
    AND (attempts >= $2 OR received_at <= clock_timestamp() - $3 * interval '1 second') RETURNING event_id`,
  [eventId, config.ROOM_CLEANUP_ALERT_ATTEMPTS, config.ROOM_CLEANUP_ALERT_AGE_SECONDS]);
  if (claimed) services.warnRoomCleanup();
}

function recordStep(services: Services, operation: (db: PoolClient) => Promise<void>): Promise<void> {
  return transact(services.pool, async (db) => {
    await db.query(`SET LOCAL lock_timeout = ${RECORD_STATEMENT_TIMEOUT_MS}`);
    await operation(db);
  }, { statementTimeoutMs: RECORD_STATEMENT_TIMEOUT_MS });
}

// Dw ends the caller's wait. A started chain keeps its own transaction caps and stops at the first error.
function recordWrite(services: Services, run: () => Promise<void>): Promise<void> {
  const deadline = joinClock.now() + RECORD_WRITE_BUDGET_MS;
  const chain = run().catch(() => undefined);
  trackDetached(services, chain);
  return waitForPhase(deadline, () => chain).catch(() => undefined);
}

// The reference permanently reserves this name. Work after the inbox transaction so retries or another server
// can observe the same room while a request is in flight. Only a successful probe of absence completes the row.
async function closeErasedRoom(services: Services, eventId: string, name: string): Promise<JoinOutcome> {
  const absent = await waitForPhase(joinClock.now() + REMOVAL_PASS_BUDGET_MS, async (phase) => {
    if (!await probeRoom(services, name)) return true;
    phase.checkDecisionTime();
    await services.media.close(name, []).catch(() => undefined);
    phase.checkDecisionTime();
    return await probeRoom(services, name) === null;
  }).catch(() => false);
  await recordWrite(services, () => recordStep(services, (db) =>
    absent ? completeRow(db, eventId) : postpone(db, services, eventId)));
  return absent ? "done" : "pending";
}

async function finishRemoval(db: Db, services: Services, eventId: string, target: RemovalTarget,
  result: Removal): Promise<void> {
  if (!result.done) return postpone(db, services, eventId);
  if (result.replacement) await queueFreshCheck(db, target, result.replacement);
  await completeRow(db, eventId);
}

// The committed target needs no further read before removal (F-T-019-1208).
async function carryOutRemoval(services: Services, eventId: string, target: RemovalTarget, controls?: JoinControls): Promise<void> {
  const result = await removeParticipant(services, target, "join", controls);
  await recordWrite(services, () => recordStep(services, (db) => finishRemoval(db, services, eventId, target, result)));
}

// A sweep item whose participant already has a pending removal adds no second row, however it got here: a denial, a
// check that failed closed, or a check row that could not be written (F-T-019-7, F-T-019-2061, F-T-019-2081). Like a
// denial it looks under the call lock, taken in the decision's order (inbox row, pair keys, call), so it cannot race one.
async function removalAlreadyPending(db: PoolClient, item: FailClosedItem): Promise<boolean> {
  if (!item.id.startsWith(SWEEP_EVENT_PREFIX)) return false;
  // An uncertain intake can still commit. Claim the event even if its row is not visible yet (F-T-019-2121).
  await db.query(`INSERT INTO livekit_inbox
    (event_id, kind, event_created_at, work, room_name, room_sid, identity, participant_sid)
    VALUES ($1, 'participant_joined', floor(extract(epoch FROM clock_timestamp())), 'remove', $2, $3, $4, $5)
    ON CONFLICT (event_id) DO UPDATE SET work = livekit_inbox.work RETURNING event_id`,
  [item.id, item.roomName, item.roomSid, item.identity, item.participantSid]);
  try {
    await lockCall(db, item.roomName);
  } catch (error) {
    // A swept call may have been erased. Without its lock two such removals could each see the other and both end, so
    // this one is kept: two rows for one participant do no harm, both end when the participant is gone.
    if (!(error instanceof HttpError && error.status === 404 && error.code === "not_found")) throw error;
    return false;
  }
  return otherPendingRemoval(db, item.id, item.roomSid, item.participantSid);
}

function upsertRemoval(services: Services, item: FailClosedItem, entry?: RetryEntry): Promise<void> {
  return recordStep(services, async (db) => {
    if (await removalAlreadyPending(db, item)) return completeRow(db, item.id);
    await db.query(`INSERT INTO livekit_inbox
      (event_id, kind, event_created_at, work, room_name, room_sid, identity, participant_sid, received_at, attempts, alerted)
      VALUES ($1, 'participant_joined', floor(extract(epoch FROM clock_timestamp())), 'remove', $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (event_id) DO UPDATE SET work = CASE WHEN livekit_inbox.state = 'pending' THEN 'remove' ELSE livekit_inbox.work END,
        received_at = least(livekit_inbox.received_at, EXCLUDED.received_at),
        attempts = greatest(livekit_inbox.attempts, EXCLUDED.attempts),
        alerted = livekit_inbox.alerted OR EXCLUDED.alerted`,
    [item.id, item.roomName, item.roomSid, item.identity, item.participantSid,
      new Date(entry?.firstSeen ?? item.firstSeen ?? Date.now()), entry?.attempts ?? 0, entry?.alerted ?? false]);
  });
}

// What a failed upsert falls back to without a retention set: the R10 overflow outcome. The alert is raised and the
// sweep backstop (design 4.5) re-decides the participant; the item is never dropped silently (F-T-019-1523).
const alertUnpersisted = (services: Services) => (): void => services.warnUnpersistedRemoval?.(1);

async function failClosed(services: Services, item: FailClosedItem, controls: JoinControls | undefined,
  retain: (item: FailClosedItem) => void): Promise<void> {
  const result = await removeParticipant(services, item, "fail_closed", controls);
  await recordWrite(services, async () => {
    if (!result.done) {
      try { await upsertRemoval(services, item); } catch { retain(item); return; }
    }
    // A replacement whose fresh check cannot be written is retained like a failed upsert (F-T-019-1581, 1591).
    await recordStep(services, (db) => finishRemoval(db, services, item.id, item, result))
      .catch((error: unknown) => { if (result.done && result.replacement) retain(item); else throw error; });
  });
}

interface RetryEntry {
  item: FailClosedItem;
  firstSeen: number;
  attempts: number;
  alerted: boolean;
  cancel?: () => void;
  running?: Promise<void>;
}

// A participant whose check row could not even be written is removed without a check (design 1, fail closed).
export function removeUncheckable(services: Services, item: FailClosedItem, controls?: JoinControls,
  retain: (item: FailClosedItem) => void = alertUnpersisted(services)): Promise<void> {
  return failClosed(services, item, controls, retain);
}

function removalRetries(services: Services, controls: JoinControls | undefined, warn: (count: number) => void) {
  const entries = new Map<string, RetryEntry>();
  let closed = false;

  function schedule(entry: RetryEntry) {
    entry.cancel = joinClock.schedule(1_000 * Math.min(entry.attempts + 1, 30), () => { void retry(entry); });
  }

  function noteAttempt(entry: RetryEntry) {
    entry.attempts += 1;
    if (entry.alerted || (entry.attempts < services.config.ROOM_CLEANUP_ALERT_ATTEMPTS &&
      Date.now() - entry.firstSeen < services.config.ROOM_CLEANUP_ALERT_AGE_SECONDS * 1_000)) return;
    entry.alerted = true;
    services.warnRoomCleanup();
  }

  function retry(entry: RetryEntry): Promise<void> {
    if (entry.running) return entry.running;
    entry.cancel?.();
    entry.running = (async () => {
      const result = await removeParticipant(services, entry.item, "fail_closed", controls);
      if (!entries.has(entry.item.id)) return;
      if (!result.done) {
        noteAttempt(entry);
        try { await upsertRemoval(services, entry.item, entry); } catch { return; }
      } else if (result.replacement) {
        // Design 4.2 step 2: the replacement participant needs its own check. The entry stays until that write commits
        // (F-T-019-1501).
        try {
          await recordStep(services, (db) => finishRemoval(db, services, entry.item.id, entry.item, result));
        } catch { noteAttempt(entry); return; }
      }
      entries.delete(entry.item.id);
    })().finally(() => {
      delete entry.running;
      if (!closed && entries.has(entry.item.id)) schedule(entry);
    });
    return entry.running;
  }

  function retain(item: FailClosedItem) {
    if (entries.has(item.id)) return;
    if (closed || entries.size >= MAX_UNPERSISTED_REMOVALS) { warn(1); return; }
    const entry = { item, firstSeen: item.firstSeen ?? Date.now(), attempts: 0, alerted: false };
    entries.set(item.id, entry);
    warn(1);
    schedule(entry);
  }

  return {
    failClosed: (item: FailClosedItem) => failClosed(services, item, controls, retain),
    retryInbox: () => retryInbox(services, controls, retain),
    retain,
    async close() {
      if (services.config.DEPLOY_ENV === "test") await drainDetached(services, async () => {
        closed = true;
        await Promise.all([...entries.values()].map(retry));
      });
      closed = true;
      for (const entry of entries.values()) entry.cancel?.();
      if (entries.size) warn(entries.size);
      entries.clear();
    },
  };
}

// The controls are test hooks passed in by code. A production (or any non-test) deployment refuses them outright
// instead of ignoring them (F-T-019-1206).
export function requireTestControls(config: Pick<Services["config"], "DEPLOY_ENV">, controls: object | undefined): void {
  if (controls !== undefined && config.DEPLOY_ENV !== "test") throw new Error("join check test controls need DEPLOY_ENV=test");
}

export function joinChecker(services: Services, controls?: JoinControls) {
  requireTestControls(services.config, controls);
  return {
    check: (eventId: string, deadline?: number) => processInboxEvent(services, eventId, controls, deadline),
    failClosed: (item: FailClosedItem) => failClosed(services, item, controls, alertUnpersisted(services)),
    createRemovalRetries: (warn: (count: number) => void) => removalRetries(services, controls, warn),
  };
}

// Maintenance pass: prune completed rows after 1 h (pending rows never age out), then retry due pending items.
export async function retryInbox(services: Services, controls?: JoinControls,
  retain: (item: FailClosedItem) => void = alertUnpersisted(services)): Promise<void> {
  requireTestControls(services.config, controls);
  const { pool } = services;
  await pool.query(`DELETE FROM livekit_inbox WHERE state = 'done' AND completed_at < clock_timestamp() - interval '${COMPLETED_RETENTION}'`);
  // The targets are read once, here, and kept: a check that fails removes from them without another read
  // (F-T-019-1207).
  // One check, seven removals, two checks, then the rest: a check never waits behind failing removals, and a removal
  // waits for one check at most. Joins go before room_started, in the check places and in the rest, so an old erased
  // room never takes the place of a join.
  const { rows } = await pool.query<InboxRow>(`SELECT event_id, kind, work, room_name, room_sid, identity, participant_sid, received_at FROM (
    SELECT *, row_number() OVER (PARTITION BY work ORDER BY kind = 'room_started', retry_at) AS place
    FROM livekit_inbox WHERE state = 'pending' AND retry_at <= clock_timestamp()
  ) due ORDER BY CASE WHEN work = 'check' AND place = 1 THEN 0 WHEN work = 'remove' AND place <= 7 THEN 1
    WHEN work = 'check' AND place <= 3 THEN 2 ELSE 3 END, kind = 'room_started', retry_at LIMIT 10`);
  for (const row of rows) await decideOrFailClosed(services, row, controls, retain);
}

// Decides one stored event. A join whose check cannot be made fails closed; a room_started has no participant to
// remove, so it backs off and alerts like any pending item (design 4.3).
export function decideOrFailClosed(services: Services, row: InboxRow, controls?: JoinControls,
  retain: (item: FailClosedItem) => void = alertUnpersisted(services)): Promise<unknown> {
  return processInboxEvent(services, row.event_id, controls).catch(() => row.kind === "room_started"
    ? recordWrite(services, () => recordStep(services, (db) => postpone(db, services, row.event_id)))
    : failClosed(services, { id: row.event_id, ...targetOf(row),
      ...(row.received_at ? { firstSeen: row.received_at.getTime() } : {}) }, controls, retain));
}
