import { one, readAccounts } from "../db.js";
import { HttpError } from "../http.js";
import { pendingProvisioning } from "../rooms/media.js";
import { callKnownSql } from "../safety/erase/ended.js";
const TERMINAL = new Set(["ended", "expired", "declined", "cancelled"]);
// A plain read, no lock. A call that does not exist, or that the requester is not a party to, is a 404 as on the keyed path.
export async function isTerminalCall(db, id, requester) {
    const call = await one(db, `SELECT c.state, c.caller, c.callee, ${callKnownSql("c", "$2")} AS known FROM calls c WHERE c.id = $1`, [id, requester]);
    if (!call || !call.known || (requester !== call.caller && requester !== call.callee))
        throw new HttpError(404, "not_found");
    return TERMINAL.has(call.state);
}
export async function lockTerminalCall(db, id) {
    return one(db, "SELECT * FROM calls WHERE id = $1 AND state IN ('ended','expired','declined','cancelled') FOR UPDATE", [id]);
}
// The replies the keyed path gives for a terminal call, in the same order. Undefined when the row is not terminal after all.
export async function terminalAction(db, id, me, action) {
    const call = await lockTerminalCall(db, id);
    if (!call)
        return undefined;
    if ((await readAccounts(db, me)).get(me)?.status !== "active")
        throw new HttpError(401, "unauthorized", true);
    if (call.state === "expired")
        throw new HttpError(409, "ring_expired", true);
    if (call.kind !== "friend" && action !== "end")
        throw new HttpError(409, "conflict");
    if (action !== "end" && (action === "cancel" ? call.caller : call.callee) !== me)
        throw new HttpError(404, "not_found");
    if (action === "end" && call.state === "ended")
        return { ...call, cleanupPending: Boolean(await pendingProvisioning(db, id)) };
    throw new HttpError(409, "conflict");
}
