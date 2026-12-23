import { callDeadline, finishCall, lockCall } from "../calls/routes.js";
import { one } from "../db.js";
import { change } from "../delivery.js";
import type { OccupancyCode } from "../logging.js";
import type { Services } from "../services.js";
import type { RoomInfo } from "./media.js";
import { limiter } from "./sweep.js";

// T-041 S4d (t041-s4-rooms.md sections 4 and 5; D-302): ends an accepted call after 30 s with fewer than two people in its
// room. Only LiveKit's answer counts: an error, a slow answer or no answer is "not known" and never reads as empty.

export const OCCUPANCY_INTERVAL_MS = 3_000;
// The user chose 30 s alone (D-302), so only time that was all seen counts: from the arrival of the first short answer to
// the asking of the last question. The tolerance keeps an ordinary wait from growing by a whole look (3 s) because the
// first answer took a few milliseconds, or a timer fired early.
const ALONE_LIMIT_MS = 30_000;
const ALONE_TOLERANCE_MS = 250;
const LOG_INTERVAL_MS = 60_000;
const MAX_LOOK_GAP_MS = 10_000;
const MAX_LOOK_AGE_MS = 3_000;
const SLOW_PASS_MS = 10_000;
const END_LOCK_TIMEOUT_MS = 2_000;
const ASK_CONCURRENCY = 8;

export interface Occupancy {
  // The join check allowed this join; it still holds the call row.
  arrived(callId: string, identity: string): void;
  // One pass. Logs its own failures and slowness; rejects, after doing all it can, when LiveKit or the database gave no
  // answer for some call.
  pass(services: Services, clock?: () => number): Promise<void>;
}

interface Accepted { id: string; room_sid: string | null }
// The run of looks, without a break, that showed fewer than two people.
interface Alone { since: number; last: number }
interface Watch { sid: string | null; seen: ReadonlySet<string>; shown: ReadonlySet<string>; alone?: Alone | undefined }

// A state that lasts is logged at most once a minute, and once when a logged state is over. Fixed codes, no ids.
function lastingState(on: OccupancyCode, over: OccupancyCode) {
  let loggedAt = -Infinity;
  let open = false;
  return (services: Services, holds: boolean, at: number): void => {
    if (holds && at - loggedAt >= LOG_INTERVAL_MS) {
      loggedAt = at;
      open = true;
      services.warnOccupancy?.(on);
    } else if (!holds && open) {
      open = false;
      services.warnOccupancy?.(over);
    }
  };
}

export function createOccupancy(): Occupancy {
  const failing = lastingState("call_occupancy_failed", "call_occupancy_recovered");
  const slowness = lastingState("call_occupancy_slow", "call_occupancy_slow_over");
  // In memory only (M1 runs one instance): losing it only means waiting longer.
  const watches = new Map<string, Watch>();
  // Calls with an allowed join, since their last question, of somebody whom the last look did not show.
  const arrivals = new Set<string>();

  // Notes one answer and returns whether the call has now been alone long enough.
  function record(call: Accepted, people: ReadonlySet<string>, asked: number, answered: number): boolean {
    const before = watches.get(call.id);
    const watch = before?.sid === call.room_sid ? before : undefined;
    const seen = watch?.seen ?? new Set<string>();
    // Being alone begins anew with each person's first arrival, never with a return.
    const firstArrival = [...people].some((identity) => !seen.has(identity));
    const running = watch?.alone && !firstArrival && answered - watch.alone.last <= MAX_LOOK_GAP_MS
      ? watch.alone : undefined;
    const alone = people.size >= 2 ? undefined : { since: running?.since ?? answered, last: answered };
    watches.set(call.id, { sid: call.room_sid, seen: new Set([...seen, ...people]), shown: people, alone });
    return alone !== undefined && asked - alone.since >= ALONE_LIMIT_MS - ALONE_TOLERANCE_MS;
  }

  // Holds no database connection while it asks.
  async function look(services: Services, call: Accepted, listed: RoomInfo[], clock: () => number): Promise<boolean> {
    arrivals.delete(call.id);
    const rooms = listed.filter((room) => room.name === call.id).length;
    const asked = clock();
    const participants = await services.media.participants(call.id);
    // Two rooms of one name, or people in a room that ListRooms did not show: not an answer.
    if (rooms > 1 || (rooms === 0 && participants.length > 0)) throw new Error("occupancy_unknown");
    return record(call, new Set(participants.map((participant) => participant.identity)), asked, clock());
  }

  async function end(services: Services, call: Accepted, clock: () => number): Promise<void> {
    await change(services.pool, async (db, deliver) => {
      await db.query(`SET LOCAL lock_timeout = ${END_LOCK_TIMEOUT_MS}`);
      const locked = await lockCall(db, call.id, undefined, true);
      if (!locked) return;
      // Past its deadline the call is not the loop's business: expireCall ends it, a practice call as time_up.
      if (locked.now.getTime() >= callDeadline(locked.call, services.config)) return;
      // That was the last wait. One statement now reads what the end depends on.
      const current = await one<{ state: string; room_sid: string | null }>(db,
        "SELECT state, room_sid FROM calls WHERE id = $1", [call.id]);
      const alone = watches.get(call.id)?.alone;
      if (current?.state !== "accepted" || current.room_sid !== call.room_sid || arrivals.has(call.id)
        || !alone || clock() - alone.last > MAX_LOOK_AGE_MS) return;
      await finishCall(db, deliver, services, locked.call, "ended", "lost");
    });
  }

  function forgetAllBut(calls: Accepted[]): void {
    const live = new Set(calls.map((call) => call.id));
    for (const id of watches.keys()) if (!live.has(id)) watches.delete(id);
    for (const id of arrivals) if (!live.has(id)) arrivals.delete(id);
  }

  async function visit(services: Services, clock: () => number, overran: () => boolean): Promise<void> {
    const { rows } = await services.pool.query<Accepted>("SELECT id, room_sid FROM calls WHERE state = 'accepted'");
    forgetAllBut(rows);
    if (rows.length === 0) return;
    const listed = await services.media.rooms(rows.map((call) => call.id));
    const limit = limiter(ASK_CONCURRENCY);
    const failures: unknown[] = [];
    const due: Accepted[] = [];
    const failed = (error: unknown) => { failures.push(error); };
    await Promise.all(rows.map((call) => limit(async () => {
      if (await look(services, call, listed, clock)) due.push(call);
    }).catch(failed)));
    // One at a time, so the loop holds at most one connection.
    for (const call of due) {
      if (overran()) break;
      await end(services, call, clock).catch(failed);
    }
    if (failures.length > 0) throw failures[0];
  }

  return {
    arrived(callId, identity) {
      if (!watches.get(callId)?.shown.has(identity)) arrivals.add(callId);
    },
    async pass(services, clock = () => performance.now()) {
      const started = clock();
      const overran = () => clock() - started > SLOW_PASS_MS;
      let failed = true;
      try {
        await visit(services, clock, overran);
        failed = false;
      } finally {
        const slow = overran();
        // A pass this long leaves no run of looks without a break.
        if (slow) for (const [id, watch] of watches) watches.set(id, { ...watch, alone: undefined });
        failing(services, failed, clock());
        slowness(services, slow, clock());
      }
    },
  };
}

// At startup and then every 3 s, never two passes at once.
export function startOccupancy(services: Services, occupancy: Occupancy): { close(): Promise<void> } {
  let running: Promise<void> | undefined;
  const run = () => {
    if (running) return;
    // The pass logs its own failure.
    running = occupancy.pass(services).catch(() => undefined).finally(() => { running = undefined; });
  };
  run();
  const timer = setInterval(run, OCCUPANCY_INTERVAL_MS);
  timer.unref();
  return { async close() { clearInterval(timer); await running; } };
}
