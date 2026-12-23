// REVIEW PROTOTYPE of t041-s5-design.md section 4 (not product code): endLiveCall exactly as the design words it.
import type { PoolClient } from "pg";

import { dbNow, one } from "../db.js";
import type { Deliver } from "../delivery.js";
import { queueRoomCleanup } from "../rooms/media.js";
import type { Services } from "../services.js";
import { expireCall, finishCall, type CallEndKind, type CallRow } from "./routes.js";

export interface EndOptions { cause: CallEndKind; by: string | null; closeRoom: "now" | "later" }

export async function recordRoomCleanup(db: PoolClient, callId: string): Promise<void> {
  await db.query(`INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1, NULL)
    ON CONFLICT (call_id) DO UPDATE SET retry_at = clock_timestamp(), stale_sid = EXCLUDED.stale_sid`, [callId]);
}

// "later": the same writes, but no clean-up is queued behind the commit.
const withoutClose = (deliver: Deliver): Deliver =>
  Object.assign((accounts: string[], run: (account: string) => void | Promise<void>) => deliver(accounts, run), { required: () => undefined });

export async function endLiveCall(db: PoolClient, deliver: Deliver, services: Services, call: CallRow, now: Date,
  { cause, by, closeRoom }: EndOptions): Promise<CallRow> {
  const own = closeRoom === "later" ? withoutClose(deliver) : deliver;
  const fresh = await expireCall(db, services, own, call, now);
  if (fresh.state !== "accepted" && fresh.state !== "ringing") return fresh;
  if (fresh.state === "accepted") return finishCall(db, own, services, fresh, by ? "hangup" : "ended", cause);
  const state = by === null ? "ended" : by === fresh.callee ? "declined" : "cancelled";
  const changed = await one<CallRow>(db, `UPDATE calls SET state = $2 WHERE id = $1 AND state = 'ringing'
    AND ring_expires_at > clock_timestamp() RETURNING *`, [fresh.id, state]);
  if (!changed) return expireCall(db, services, own, fresh, await dbNow(db));
  await queueRoomCleanup(db, own, services, fresh.id);
  deliver([fresh.caller, fresh.callee], (account) => services.delivery.event([account],
    state === "ended" ? { type: "call.ended", callId: fresh.id, reason: "ended" } : { type: `call.${state}`, callId: fresh.id }));
  return changed;
}
