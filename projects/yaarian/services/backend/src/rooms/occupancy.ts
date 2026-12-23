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
// Counted from the question of the last look: LiveKit may have read the room right after it was asked.
const MAX_LOOK_AGE_MS = 3_000;
const SLOW_PASS_MS = 10_000;
// Passes start every 3 s, never two at once: after one of more than 9 s the next starts 12 s after it, which is past
// MAX_LOOK_GAP_MS, so from then on no wait lasts. The slow warning starts here.
const WARN_PASS_MS = 9_000;
const END_LOCK_TIMEOUT_MS = 2_000;
const ASK_CONCURRENCY = 8;
const LOCK_NOT_AVAILABLE = "55P03";

export interface Occupancy {
  // The join check allowed this join; it still holds the call row.
  arrived(callId: string, identity: string): void;
  // One pass. Logs its own failures and slowness; rejects, after doing all it can, when LiveKit or the database gave no
  // answer for some call, or a call row stayed locked (which is not logged). Once `closing` is aborted it starts no new
  // question and no new end.
  pass(services: Services, clock?: () => number, closing?: AbortSignal): Promise<void>;
}

interface Accepted { id: string; room_sid: string | null }
// The run of looks, without a break, that showed fewer than two people. `since` and `last` are when the first and the last
// answer of the run arrived, `asked` is when the last question was put.
interface Alone { since: number; asked: number; last: number }
// One call in one room: the count of the 30 s. `seen` is everybody an answer or an allowed join named in this room,
// `shown` is who the last answer had, `newcomers` were first named here by a join since the last question.
interface Watch {
  sid: string | null;
  seen: ReadonlySet<string>;
  shown: ReadonlySet<string>;
  newcomers: ReadonlySet<string>;
  alone?: Alone | undefined;
}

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

const rowLocked = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === LOCK_NOT_AVAILABLE;

export function createOccupancy(): Occupancy {
  const failing = lastingState("call_occupancy_failed", "call_occupancy_recovered");
  const slowness = lastingState("call_occupancy_slow", "call_occupancy_slow_over");
  // In memory only (M1 runs one instance): losing it only means waiting longer.
  const watches = new Map<string, Watch>();
  // Calls with an allowed join since their last question that the answer to it may not have seen.
  const arrivals = new Set<string>();
  // Who has arrived, for the CALL: everybody an answer or an allowed join ever named. A look without a room, or a new room,
  // forgets nobody, so only a first arrival begins the 30 s anew (F-T-041-1081, 1301; D-431). Gone with the call.
  const arrived = new Map<string, ReadonlySet<string>>();
  const note = (callId: string, people: Iterable<string>) => {
    arrived.set(callId, new Set([...(arrived.get(callId) ?? []), ...people]));
  };

  // Notes one answer and returns whether the call has now been alone long enough.
  function record(call: Accepted, people: ReadonlySet<string>, asked: number, answered: number): boolean {
    const watch = watches.get(call.id) as Watch; // look() set it down before the question
    // Being alone begins anew with each person's first arrival, never with a return.
    const firstArrival = [...people].some((identity) => !arrived.get(call.id)?.has(identity));
    const running = watch.alone && !firstArrival && answered - watch.alone.last <= MAX_LOOK_GAP_MS
      ? watch.alone : undefined;
    // An answer without a newcomer was read before they came: no wait starts with it, also none in place of one that is
    // too old by now (F-T-041-1441). A wait that runs on is left alone: a return into a new room moves nothing.
    const tooOld = !running && [...watch.newcomers].some((identity) => !people.has(identity));
    const alone = people.size >= 2 || tooOld ? undefined : { since: running?.since ?? answered, asked, last: answered };
    note(call.id, people);
    watches.set(call.id, { ...watch, seen: new Set([...watch.seen, ...people]), shown: people, alone });
    return alone !== undefined && asked - alone.since >= ALONE_LIMIT_MS - ALONE_TOLERANCE_MS;
  }

  // Holds no database connection while it asks.
  async function look(services: Services, call: Accepted, listed: RoomInfo[], clock: () => number): Promise<boolean> {
    // Set down before the question, so that a join while it is on its way has somewhere to go. Until the answer is noted
    // it may miss anybody, also somebody whom the look before showed: nobody counts as shown, so every allowed join marks
    // the call. Only a mark from before this question is dropped.
    const before = watches.get(call.id);
    const kept = before?.sid === call.room_sid ? before : undefined;
    // The first watch of a call takes over who arrived before it.
    watches.set(call.id, {
      sid: call.room_sid, seen: kept?.seen ?? new Set(before ? [] : arrived.get(call.id)), alone: kept?.alone,
      shown: new Set(), newcomers: new Set(),
    });
    arrivals.delete(call.id);
    const rooms = listed.filter((room) => room.name === call.id).length;
    const asked = clock();
    const participants = await services.media.participants(call.id);
    // Two rooms of one name, or people in a room that ListRooms did not show: not an answer.
    if (rooms > 1 || (rooms === 0 && participants.length > 0)) throw new Error("occupancy_unknown");
    return record(call, new Set(participants.map((participant) => participant.identity)), asked, clock());
  }

  async function end(services: Services, call: Accepted, clock: () => number, stopped: () => boolean): Promise<void> {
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
      if (stopped() || current?.state !== "accepted" || current.room_sid !== call.room_sid || arrivals.has(call.id)
        || !alone || clock() - alone.asked > MAX_LOOK_AGE_MS) return;
      await finishCall(db, deliver, services, locked.call, "ended", "lost");
    });
  }

  function forgetAllBut(calls: Accepted[], waiting: string[]): void {
    const live = new Set(calls.map((call) => call.id));
    for (const id of watches.keys()) if (!live.has(id)) watches.delete(id);
    for (const id of arrivals) if (!live.has(id)) arrivals.delete(id);
    for (const id of waiting) if (!live.has(id)) arrived.delete(id);
  }

  // Returns whether it asked LiveKit about calls and was not cut short: only then does it say something about LiveKit.
  async function visit(services: Services, clock: () => number, overran: () => boolean, stopped: () => boolean): Promise<boolean> {
    // Only what was there before the read: a call accepted and joined while it is under way is not in it.
    const waiting = [...arrived.keys()];
    const { rows } = await services.pool.query<Accepted>("SELECT id, room_sid FROM calls WHERE state = 'accepted'");
    forgetAllBut(rows, waiting);
    if (rows.length === 0 || stopped()) return false;
    const listed = await services.media.rooms(rows.map((call) => call.id));
    const limit = limiter(ASK_CONCURRENCY);
    const failures: unknown[] = [];
    const due: Accepted[] = [];
    const failed = (error: unknown) => { failures.push(error); };
    // Calls that may be due are asked last, the longest wait at the very end, so that the slow answers of others do not
    // make their picture too old. A wait that no answer has carried for MAX_LOOK_GAP_MS is over: its room may hang.
    const sorted = clock();
    const waited = (call: Accepted) => {
      const alone = watches.get(call.id)?.alone;
      return alone && sorted - alone.last <= MAX_LOOK_GAP_MS ? alone.last - alone.since + 1 : 0;
    };
    await Promise.all([...rows].sort((a, b) => waited(a) - waited(b)).map((call) => limit(async () => {
      if (!stopped() && await look(services, call, listed, clock)) due.push(call);
    }).catch(failed)));
    // One at a time, so the loop holds at most one connection.
    for (const call of due) {
      if (overran() || stopped()) break;
      await end(services, call, clock, stopped).catch(failed);
    }
    // A locked row is reported only when there is nothing worse.
    if (failures.length > 0) throw failures.find((error) => !rowLocked(error)) ?? failures[0];
    return !stopped();
  }

  return {
    arrived(callId, identity) {
      const watch = watches.get(callId);
      if (!watch?.shown.has(identity)) arrivals.add(callId);
      const first = !arrived.get(callId)?.has(identity);
      note(callId, [identity]);
      if (!watch || watch.seen.has(identity)) return;
      // Somebody new to the call: being alone begins anew now, also when no answer ever shows them (F-T-041-861).
      watches.set(callId, {
        ...watch, alone: first ? undefined : watch.alone,
        seen: new Set([...watch.seen, identity]), newcomers: new Set([...watch.newcomers, identity]),
      });
    },
    async pass(services, clock = () => performance.now(), closing) {
      const started = clock();
      const overran = () => clock() - started > SLOW_PASS_MS;
      let asked = true;
      let failed = false;
      try {
        asked = await visit(services, clock, overran, () => closing?.aborted === true);
      } catch (error) {
        // A row that stayed locked (a hang-up or a join check holds it) is no failure of LiveKit: no line.
        failed = !rowLocked(error);
        throw error;
      } finally {
        const slow = overran();
        // A pass this long leaves no run of looks without a break.
        if (slow) for (const [id, watch] of watches) watches.set(id, { ...watch, alone: undefined });
        // A pass that asked nothing changes neither state.
        if (asked) {
          failing(services, failed, clock());
          slowness(services, clock() - started > WARN_PASS_MS, clock());
        }
      }
    },
  };
}

// Every 3 s, never two passes at once. No pass at the start itself: a close that began while the server was starting
// stops the loop before anything is asked (F-T-041-1082), and after a restart every wait begins anew anyway.
export function startOccupancy(services: Services, occupancy: Occupancy): { close(): Promise<void> } {
  const closing = new AbortController();
  let running: Promise<void> | undefined;
  const run = () => {
    if (running) return;
    // The pass logs its own failure.
    running = occupancy.pass(services, undefined, closing.signal).catch(() => undefined)
      .finally(() => { running = undefined; });
  };
  const timer = setInterval(run, OCCUPANCY_INTERVAL_MS);
  timer.unref();
  // No new question and no new end; only what is on its way is awaited.
  return { async close() { closing.abort(); clearInterval(timer); await running; } };
}
