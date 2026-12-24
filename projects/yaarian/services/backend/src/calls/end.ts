// T-041 S5a (design t041-s5-design.md section 4; D-345, D-363): one way to end a call, so that a block writes and sends
// what a hang-up, a cancel or a decline does.
import type { PoolClient } from "pg";

import { dbNow, one } from "../db.js";
import type { Deliver } from "../delivery.js";
import type { Services } from "../services.js";
// routes.ts imports this file too: each side takes only functions and types, and calls them after both have loaded.
import { closeCallRoom, expireCall, finishCall, type CallEndKind, type CallRow, type CloseRoom } from "./routes.js";

// `by` is the person whose act or account ends the call, also for a staff cause (D-364 (a), D-379): the other person cannot
// tell it from that person's own hang-up, cancel or decline. null when it concerns nobody, such as a kind switched off.
export interface EndOptions { cause: CallEndKind; by: string | null; closeRoom: CloseRoom }

// The caller holds the pair keys (or an exclusive account key) and the call row.
export async function endLiveCall(db: PoolClient, deliver: Deliver, services: Services, call: CallRow, now: Date,
  { cause, by, closeRoom }: EndOptions): Promise<CallRow> {
  const fresh = await expireCall(db, services, deliver, call, now, closeRoom);
  if (fresh.state !== "accepted" && fresh.state !== "ringing") return fresh;
  if (fresh.state === "accepted") {
    return finishCall(db, deliver, services, fresh, by === null ? "ended" : "hangup", cause, closeRoom);
  }
  const state = by === null ? "ended" : by === fresh.callee ? "declined" : "cancelled";
  const changed = await one<CallRow>(db, `UPDATE calls SET state = $2 WHERE id = $1 AND state = 'ringing'
    AND ring_expires_at > clock_timestamp() RETURNING *`, [fresh.id, state]);
  // The ring ran out after the look at it.
  if (!changed) return expireCall(db, services, deliver, fresh, await dbNow(db), closeRoom);
  await closeCallRoom(db, deliver, services, fresh.id, closeRoom);
  deliver([fresh.caller, fresh.callee], (account) => services.delivery.event([account],
    state === "ended" ? { type: "call.ended", callId: fresh.id, reason: "ended" } : { type: `call.${state}`, callId: fresh.id }));
  return changed;
}
