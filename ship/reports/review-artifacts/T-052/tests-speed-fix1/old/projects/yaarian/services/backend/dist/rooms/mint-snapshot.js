import { one } from "../db.js";
// One statement, so the fields describe one instant.
export function readMintSnapshot(db, callId) {
    return one(db, `
    SELECT c.caller, c.callee, c.state, c.accept_session_digest, c.room_provisioned_once AS provisioned_once,
      c.room_nonce AS nonce, c.room_sid AS sid,
      (SELECT nonce FROM room_provisioning WHERE call_id = c.id) AS provisioning,
      EXISTS (SELECT 1 FROM room_cleanup WHERE call_id = c.id) AS cleanup
    FROM calls c WHERE c.id = $1`, [callId]);
}
export const sameMintSnapshot = (a, b) => a.state === b.state && a.accept_session_digest === b.accept_session_digest && a.provisioned_once === b.provisioned_once
    && a.nonce === b.nonce && a.sid === b.sid && a.provisioning === b.provisioning && a.cleanup === b.cleanup;
// A mint that is refused before it needs the room (call not accepted, a cleanup fence, no room ever provisioned) takes no probe.
export const needsProbe = (snapshot) => snapshot.state === "accepted" && snapshot.provisioned_once && !snapshot.cleanup;
