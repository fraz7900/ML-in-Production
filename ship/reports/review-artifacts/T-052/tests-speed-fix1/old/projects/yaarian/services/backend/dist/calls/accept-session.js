import { createHash, timingSafeEqual } from "node:crypto";
import { CALL_VIEW_HEADER, CALL_VIEW_HEADER_VALUE, CallView, TalkCallView } from "@yaarian/shared";
import { markSignedIn } from "../auth/barred.js";
import { authenticate } from "../auth/routes.js";
// T-014 Backend A (D-112; accept-marker-design.md Part A). Only the digest of the accepting login session is stored,
// and only the REST projection for the authenticated callee ever reveals one bit of it.
const ACCEPT_DOMAIN = "yaarian.call.accept-session.v1";
const BEARER = /^Bearer ([^ ]+)$/i;
const VIEW_HEADER = CALL_VIEW_HEADER.toLowerCase();
/** The authenticated session behind a request (same bearer rule as `viewer`, but it keeps the token hash). */
export function bearerSession(pool, request) {
    return authenticate(pool, BEARER.exec(request.headers.authorization ?? "")?.[1])
        .then((session) => markSignedIn(request, session));
}
/** SHA-256 over an unambiguous (JSON array) encoding of a fixed domain, the call and the session's token hash. */
export function acceptDigest(callId, tokenHash) {
    return createHash("sha256").update(JSON.stringify([ACCEPT_DOMAIN, callId, tokenHash])).digest("hex");
}
export function isAcceptingSession(stored, callId, tokenHash) {
    if (stored === null)
        return false;
    const [expected, actual] = [Buffer.from(acceptDigest(callId, tokenHash)), Buffer.from(stored)];
    return expected.length === actual.length && timingSafeEqual(expected, actual);
}
/** True only for the exact header value, independent of viewer or device (fixed capability, never per account). */
export function wantsCallView(request) {
    return request.headers[VIEW_HEADER] === CALL_VIEW_HEADER_VALUE;
}
/**
 * Adds `acceptedByThisSession` to an already validated `Call` or `TalkCallView` for a requester that asked for the view.
 * The server, not the schema, enforces the viewer rule: callee winner true, callee other session or unknown winner false,
 * caller false, any other state absent.
 */
export function withMarker(call, row, session, requested) {
    if (!requested || row.state !== "accepted")
        return call;
    const acceptedByThisSession = row.callee === session.accountId &&
        isAcceptingSession(row.accept_session_digest, row.id, session.tokenHash);
    if ("kind" in call && call.kind === "practice")
        return TalkCallView.parse({ ...call, acceptedByThisSession });
    return CallView.parse({ ...call, acceptedByThisSession });
}
