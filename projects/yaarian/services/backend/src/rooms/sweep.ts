import { newOpaqueId } from "@yaarian/shared";

import type { Services } from "../services.js";
import { decideOrFailClosed, requireTestControls, type FailClosedItem, type InboxRow, type JoinControls } from "./join-check.js";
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
  const candidates = after === undefined ? rooms : rooms.filter((room) => room.name > after);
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
  ({ event_id: `swp_${newOpaqueId("ev")}`, kind, work: "check", room_name: room.name, room_sid: room.sid,
    identity, participant_sid: participantSid });

async function decideRoom(services: Services, room: RoomInfo, options: SweepOptions): Promise<void> {
  const { pool, media } = services;
  const started = eventRow("room_started", room);
  await pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid)
    VALUES ($1, 'room_started', ${eventTime}, $2, $3)`, [started.event_id, room.name, room.sid]);
  await decideOrFailClosed(services, started, options.controls, options.retain);
  // A failed listing is unknown, never "nobody there": the next pass lists again.
  const present = await media.participants(room.name).catch(() => undefined);
  for (const participant of present ?? []) {
    // Only a committed removal item for this very participant is deduplicated. A completed or merely pending check is
    // not: every pass decides afresh, so someone who became ineligible since the last pass is removed (F-T-019-7).
    const queued = await pool.query(`SELECT 1 FROM livekit_inbox WHERE state = 'pending' AND work = 'remove'
      AND room_sid = $1 AND participant_sid = $2`, [room.sid, participant.sid]);
    if (queued.rowCount) continue;
    const joined = eventRow("participant_joined", room, participant.identity, participant.sid);
    await pool.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid)
      VALUES ($1, 'participant_joined', ${eventTime}, $2, $3, $4, $5)`,
    [joined.event_id, room.name, room.sid, participant.identity, participant.sid]);
    await decideOrFailClosed(services, joined, options.controls, options.retain);
  }
}

// One pass. A failed room listing throws and changes nothing (unknown, not absence); the cursor moves only after the
// batch is done, so an interrupted pass is repeated.
export async function sweepPass(services: Services, options: SweepOptions = {}): Promise<void> {
  requireTestControls(services.config, options.controls);
  const rooms = await inScopeRooms(services, await services.media.rooms([]));
  const { batch, next } = await nextBatch(services, rooms);
  for (const room of batch) await decideRoom(services, room, options);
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
