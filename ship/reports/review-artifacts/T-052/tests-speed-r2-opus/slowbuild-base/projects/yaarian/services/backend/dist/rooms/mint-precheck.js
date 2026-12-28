import { isAcceptingSession } from "../calls/accept-session.js";
import { callDeadline } from "../calls/routes.js";
import { dbNow, one, readAccounts } from "../db.js";
import { HttpError } from "../http.js";
import { callKnownSql } from "../safety/erase/ended.js";
import { refuseEndedCall, roomDecision, roomRefusal } from "./eligibility.js";
import { readMintSnapshot } from "./mint-snapshot.js";
export async function mintPrecheck(db, services, callId, me, tokenHash) {
    const snapshot = await readMintSnapshot(db, callId);
    if (!snapshot || (me !== snapshot.caller && me !== snapshot.callee))
        throw new HttpError(404, "not_found");
    const call = (await one(db, `SELECT c.*, ${callKnownSql("c", "$2")} AS known FROM calls c WHERE c.id = $1`, [callId, me]));
    if (!call.known)
        throw new HttpError(404, "not_found");
    const now = await dbNow(db);
    const due = call.state === "ringing" ? now.getTime() >= call.ring_expires_at.getTime()
        : call.state === "accepted" && now.getTime() >= callDeadline(call, services.config);
    if (due)
        return { snapshot, due };
    refuseEndedCall(call);
    const sessionAllowed = me !== call.callee || isAcceptingSession(call.accept_session_digest, callId, tokenHash);
    if (call.state === "accepted" && !sessionAllowed) {
        throw new HttpError(403, "not_accepted", true, call.kind === "friend" ? undefined : "other_session");
    }
    const friendship = call.kind === "friend"
        ? await one(db, "SELECT * FROM friendships WHERE id = $1", [call.friendship_id]) : null;
    const accounts = await readAccounts(db, call.caller, call.callee);
    // The call state is fixed to "accepted" so that only a relationship reason can refuse here.
    const eligibility = await roomDecision(db, services, "token", { call, friendship, accounts, now, callState: "accepted", requesterIsParticipant: true, sessionAllowed, precheck: true });
    if (!eligibility.eligible)
        throw roomRefusal(call.kind, eligibility.reason, accounts.get(me));
    return { snapshot, due };
}
