import { dbNow, one } from "../db.js";
// routes.ts imports this file too: each side takes only functions and types, and calls them after both have loaded.
import { closeCallRoom, expireCall, finishCall } from "./routes.js";
// The caller holds the pair keys (or an exclusive account key) and the call row.
export async function endLiveCall(db, deliver, services, call, now, { cause, by, closeRoom }) {
    const fresh = await expireCall(db, services, deliver, call, now, closeRoom);
    if (fresh.state !== "accepted" && fresh.state !== "ringing")
        return fresh;
    if (fresh.state === "accepted") {
        return finishCall(db, deliver, services, fresh, by === null ? "ended" : "hangup", cause, closeRoom);
    }
    const state = by === null ? "ended" : by === fresh.callee ? "declined" : "cancelled";
    const changed = await one(db, `UPDATE calls SET state = $2 WHERE id = $1 AND state = 'ringing'
    AND ring_expires_at > clock_timestamp() RETURNING *`, [fresh.id, state]);
    // The ring ran out after the look at it.
    if (!changed)
        return expireCall(db, services, deliver, fresh, await dbNow(db), closeRoom);
    await closeCallRoom(db, deliver, services, fresh.id, closeRoom);
    deliver([fresh.caller, fresh.callee], (account) => services.delivery.event([account], state === "ended" ? { type: "call.ended", callId: fresh.id, reason: "ended" } : { type: `call.${state}`, callId: fresh.id }));
    return changed;
}
