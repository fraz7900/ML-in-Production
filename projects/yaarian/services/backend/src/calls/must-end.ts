// T-041 S5c1 (design t041-s5-design.md sections 2 and 4): ends every live call that may not go on, as if the person
// concerned had hung up, within about 3 seconds plus the time to work through the list (51 calls: 0.3 s). Nothing else
// ends a call when an operator writes a suspension, a ban, a restriction or a switch by SQL.
import { change } from "../delivery.js";
import type { Services } from "../services.js";
import { endLiveCall } from "./end.js";
import { lockCall, type CallEndKind } from "./routes.js";

export const MUST_END_INTERVAL_MS = 3_000;
const BATCH = 25;
const LOCK_TIMEOUT_MS = 250;
const LOCK_NOT_AVAILABLE = "55P03";

// One row for each live call that must end. Causes in the order block, account, restriction, switch; `by` is the person
// concerned, the caller if both fit, and null for a switch. A closing ends its account's call itself (T-041 S5c3), so
// `closed` is seen here for a call whose row it could not take, because another writer held it. An open or unknown kind has
// no deadline, so the usual expiry ends it. Email, consent and friendship are not looked at.
// Each switch ends its own kind only: practice has a row in the database, friend calls a setting of the server.
// $1: the list goes on after this id. $2: this one call, or null. $3: whether friend calls are on.
// The live calls are read first, from their own index, so that the ended ones cost nothing (F-T-041-1221).
const MUST_END = `WITH c AS MATERIALIZED (SELECT id, caller, callee, kind FROM calls
    WHERE state IN ('ringing','accepted') AND id > $1 AND ($2::text IS NULL OR id = $2))
  SELECT c.id, f.cause, f.who AS by FROM c CROSS JOIN LATERAL (
    SELECT x.cause, x.who FROM (
      SELECT 1 AS rank, 'blocked' AS cause, blocker AS who FROM blocks
        WHERE (blocker = c.caller AND target = c.callee) OR (blocker = c.callee AND target = c.caller)
      UNION ALL SELECT 2, CASE WHEN status = 'closed' THEN 'hangup' ELSE 'staff' END, id FROM accounts
        WHERE id IN (c.caller, c.callee) AND (status <> 'active' OR NOT declared_adult)
      UNION ALL SELECT 3, 'staff', account_id FROM call_kind_restrictions WHERE account_id IN (c.caller, c.callee)
        AND kind = c.kind AND (restricted_until IS NULL OR restricted_until > clock_timestamp())
      UNION ALL SELECT 4, 'staff', NULL WHERE c.kind = 'practice'
        AND NOT EXISTS (SELECT 1 FROM call_kind_switches WHERE kind = c.kind AND enabled)
      UNION ALL SELECT 4, 'staff', NULL WHERE c.kind = 'friend' AND NOT $3::boolean
    ) x ORDER BY x.rank, x.who = c.caller DESC LIMIT 1) f
  ORDER BY c.id LIMIT ${BATCH}`;

interface MustEnd { id: string; cause: CallEndKind; by: string | null }

const rowLocked = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === LOCK_NOT_AVAILABLE;

// The list is only a hint: the same query, after the last wait, decides whether and why the call ends.
const endOne = (services: Services, id: string): Promise<void> => change(services.pool, async (db, deliver) => {
  await db.query(`SET LOCAL lock_timeout = ${LOCK_TIMEOUT_MS}`);
  const locked = await lockCall(db, id, undefined, true);
  if (!locked) return;
  const { rows } = await db.query<MustEnd>(MUST_END, ["", id, services.config.FRIEND_CALLS_ENABLED]);
  const found = rows[0];
  if (!found) return;
  // `later`: no wait for LiveKit; the clean-up closes the room.
  await endLiveCall(db, deliver, services, locked.call, locked.now, { cause: found.cause, by: found.by, closeRoom: "later" });
});

// One pass for each call of the returned function. A pass works through one page of the list after the other, until a
// page is not full. It rejects, after all its calls, if one of them failed, and at once if the list cannot be read.
export function mustEndPasses(services: Services, stop: AbortSignal): () => Promise<void> {
  return async () => {
    // The last id tried. It only goes up: a pass ends, and tries each call once, also one that stays.
    let after = "";
    let listed = BATCH;
    let failure: unknown;
    while (listed === BATCH && !stop.aborted) {
      const { rows } = await services.pool.query<MustEnd>(MUST_END, [after, null, services.config.FRIEND_CALLS_ENABLED]);
      listed = rows.length;
      for (const { id } of rows) {
        if (stop.aborted) break;
        after = id;
        try {
          await endOne(services, id);
        } catch (error) {
          if (!rowLocked(error)) failure = error; // a held row comes again in the next pass
        }
      }
    }
    if (failure) throw failure;
  };
}

// Its own timer, never two passes at once, and no pass at startup. `now` is for a staff decision the server has just heard
// of (F-T-053-237): a pass at once, or one more after the running one, whose list may be past the decision's call. A database that stops answering in the middle of a
// page keeps the pass going for the rest of it: each call left waits 2.5 s for a connection (POOL_CHECKOUT_TIMEOUT_MS),
// and onFailure hears of it only when the pass ends (F-T-041-1382).
export function startMustEnd(services: Services, onFailure: () => void): { now(): void; close(): Promise<void> } {
  const closing = new AbortController();
  const pass = mustEndPasses(services, closing.signal);
  let running: Promise<void> | undefined;
  let again = false;
  const run = (): void => {
    if (closing.signal.aborted) return;
    running ??= pass().catch(onFailure).finally(() => {
      running = undefined;
      if (!again) return;
      again = false;
      run();
    });
  };
  const timer = setInterval(run, MUST_END_INTERVAL_MS);
  timer.unref();
  return {
    now() {
      if (running) again = true;
      else run();
    },
    // No new call is begun; only what is on its way is awaited.
    async close() { closing.abort(); clearInterval(timer); await running; },
  };
}
