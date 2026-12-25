import { newOpaqueId } from "@yaarian/shared";

import type { Services } from "../services.js";
import {
  decideOrFailClosed, probeRoom, removeUncheckable, requireTestControls, SWEEP_EVENT_PREFIX,
  type FailClosedItem, type InboxRow, type JoinControls,
} from "./join-check.js";
import type { RoomInfo } from "./media.js";

// T-019.1f (join-check design 4.5): the inventory sweep. One pass lists the rooms once, takes at most
// LIVEKIT_INVENTORY_ROOMS_PER_PASS in-scope rooms in name order after a persisted cursor, sends each through the
// room_started rules and every listed participant through the section 2 decision.
//
// Scope (design 5, own_calls): only rooms whose name is a call in this database. Orphan rooms (exclusive scope, 4.4)
// and the scope setting come with T-019.1g.
//
// Deletion: the sweep never calls DeleteRoom itself. A room goes through the room_started rules of slice 1e, so an
// ended call's room is closed by `cleanRoom` and a stale room of a live call only through the repair bound to the SID
// probed in this decision (never a bare name delete of a live call). That is exactly the exposure 1e has (D-154,
// F-T-019-1921/1942); the sweep adds no new name-addressed delete of a live call's room.

export interface SweepOptions {
  controls?: JoinControls;
  retain?: (item: FailClosedItem) => void;
}

// Rooms whose participants are listed and decided at the same time (F-T-019-2025). Each decision holds one connection of
// the maintenance pool for a moment, which has DB_MAINTENANCE_POOL_SIZE (3 by default): so the sweep alone can want more
// than there are, and then decisions wait for each other. Part of the measurement of D-422.
const PARTICIPANT_CONCURRENCY = 4;
const OBSERVE_ATTEMPTS = 2;
const eventTime = "floor(extract(epoch FROM clock_timestamp()))";

async function inScopeRooms(services: Services, listed: RoomInfo[]): Promise<RoomInfo[]> {
  if (listed.length === 0) return [];
  const { rows } = await services.pool.query<{ id: string }>("SELECT id FROM calls WHERE id = ANY($1)", [listed.map((room) => room.name)]);
  const calls = new Set(rows.map((row) => row.id));
  // Two rooms with one name cannot be told apart by name (an uncertain listing): neither is touched this pass.
  const counts = new Map<string, number>();
  for (const room of listed) counts.set(room.name, (counts.get(room.name) ?? 0) + 1);
  return listed.filter((room) => calls.has(room.name) && counts.get(room.name) === 1)
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

async function nextBatch(services: Services, rooms: RoomInfo[]): Promise<{ batch: RoomInfo[]; next: string | null }> {
  const { rows } = await services.pool.query<{ last_room: string }>("SELECT last_room FROM livekit_sweep_cursor");
  const after = rows[0]?.last_room;
  let candidates = after === undefined ? rooms : rooms.filter((room) => room.name > after);
  // Nothing follows the cursor (its tail left the listing): wrap within this pass, never waste one (F-T-019-2024).
  if (candidates.length === 0) candidates = rooms;
  const size = services.config.LIVEKIT_INVENTORY_ROOMS_PER_PASS;
  const batch = candidates.slice(0, size);
  return { batch, next: candidates.length > size ? batch[batch.length - 1]!.name : null };
}

async function saveCursor(services: Services, next: string | null): Promise<void> {
  if (next === null) await services.pool.query("DELETE FROM livekit_sweep_cursor");
  else await services.pool.query(`INSERT INTO livekit_sweep_cursor (last_room) VALUES ($1)
    ON CONFLICT (singleton) DO UPDATE SET last_room = EXCLUDED.last_room`, [next]);
}

const eventRow = (kind: InboxRow["kind"], room: RoomInfo, identity = "", participantSid = ""): InboxRow =>
  ({ event_id: `${SWEEP_EVENT_PREFIX}${newOpaqueId("ev")}`, kind, work: "check", room_name: room.name, room_sid: room.sid,
    identity, participant_sid: participantSid });

// The room_started rules for the listed room. An outstanding retry for the same room and SID is run again rather than
// stacked: a long partial failure must not grow the inbox without bound (F-T-019-2027).
async function decideRoomStarted(services: Services, room: RoomInfo, options: SweepOptions): Promise<void> {
  const { rows } = await services.pool.query<InboxRow>(`SELECT event_id, kind, work, room_name, room_sid, identity, participant_sid
    FROM livekit_inbox WHERE state = 'pending' AND kind = 'room_started' AND room_name = $1 AND room_sid = $2 LIMIT 1`, [room.name, room.sid]);
  let started = rows[0];
  if (!started) {
    started = eventRow("room_started", room);
    await services.pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid)
      VALUES ($1, 'room_started', ${eventTime}, $2, $3)`, [started.event_id, room.name, room.sid]);
  }
  await decideOrFailClosed(services, started, options.controls, options.retain);
}

// The participants of one room generation: a probe by name before and after the listing must give the same SID, or the
// listing may belong to another generation and is taken again. Unknown (failed or unstable) is not "nobody there".
async function observe(services: Services, name: string):
  Promise<{ room: RoomInfo; participants: Array<{ identity: string; sid: string }> } | undefined> {
  for (let attempt = 0; attempt < OBSERVE_ATTEMPTS; attempt += 1) {
    const before = await probeRoom(services, name);
    if (!before) return undefined;
    const participants = await services.media.participants(name);
    if ((await probeRoom(services, name))?.sid === before.sid) return { room: before, participants };
  }
  return undefined;
}

// Every listed participant gets a fresh section 2 decision on every pass, even when a removal for it is already
// pending: the decision (expiry, cleanup) must still run, and the removal is deduplicated where it is committed
// (F-T-019-7, F-T-019-2022, F-T-019-2023). A check that cannot even be recorded fails closed (F-T-019-2026).
async function decideParticipants(services: Services, listed: RoomInfo, options: SweepOptions): Promise<void> {
  const seen = await observe(services, listed.name).catch(() => undefined);
  if (!seen) return;
  for (const participant of seen.participants) {
    const joined = eventRow("participant_joined", seen.room, participant.identity, participant.sid);
    try {
      await services.pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid)
        VALUES ($1, 'participant_joined', ${eventTime}, $2, $3, $4, $5)`,
      [joined.event_id, joined.room_name, joined.room_sid, joined.identity, joined.participant_sid]);
    } catch {
      await removeUncheckable(services, { id: joined.event_id, roomName: joined.room_name, roomSid: joined.room_sid,
        identity: joined.identity, participantSid: joined.participant_sid }, options.controls, options.retain);
      continue;
    }
    await decideOrFailClosed(services, joined, options.controls, options.retain);
  }
}

export function limiter(limit: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async (task: () => Promise<void>): Promise<void> => {
    if (active >= limit) await new Promise<void>((resolve) => { waiting.push(resolve); });
    active += 1;
    try { await task(); } finally { active -= 1; waiting.shift()?.(); }
  };
}

// One pass. A failed room listing throws and changes nothing (unknown, not absence); the cursor moves only after the
// batch is done, so an interrupted pass is repeated. The room_started decisions run in name order; the slow part, the
// per-room participant listing and decisions, overlaps across rooms so one slow room cannot hold back the rest.
export async function sweepPass(services: Services, options: SweepOptions = {}): Promise<void> {
  requireTestControls(services.config, options.controls);
  const rooms = await inScopeRooms(services, await services.media.rooms([]));
  const { batch, next } = await nextBatch(services, rooms);
  const limit = limiter(PARTICIPANT_CONCURRENCY);
  const failures: unknown[] = [];
  const work: Array<Promise<void>> = [];
  for (const room of batch) {
    try {
      await decideRoomStarted(services, room, options);
    } catch (error) {
      failures.push(error);
      continue;
    }
    work.push(limit(() => decideParticipants(services, room, options)).catch((error: unknown) => { failures.push(error); }));
  }
  await Promise.all(work);
  if (failures.length > 0) throw failures[0];
  await saveCursor(services, next);
}

// At startup and then every LIVEKIT_INVENTORY_INTERVAL_SECONDS, one pass at a time.
export function startSweep(services: Services, options: SweepOptions, onError: () => void): { close(): Promise<void> } {
  let running: Promise<void> | undefined;
  const run = () => {
    if (running) return;
    running = sweepPass(services, options).catch(onError).finally(() => { running = undefined; });
  };
  run();
  const timer = setInterval(run, services.config.LIVEKIT_INVENTORY_INTERVAL_SECONDS * 1_000);
  timer.unref();
  return { async close() { clearInterval(timer); await running; } };
}
