import type { CallRow } from "../calls/routes.js";
import { one, type Db } from "../db.js";
import { callKnownSql } from "../safety/erase/ended.js";

// What a room probe is compared against (T-029 S4, design section 3 class "Call mutation": probe before the locks, decide in one
// step). Read without a lock before the probe and again under the call lock; any difference means the probe describes an older call
// state or room generation and the mint starts again from the probe. Modelled on the join check's generation compare (F-T-019-203).
export interface MintSnapshot {
  caller: string;
  callee: string;
  state: string;
  accept_session_digest: string | null;
  provisioned_once: boolean;
  nonce: string | null;
  sid: string | null;
  provisioning: string | null;
  cleanup: boolean;
}

// One statement, so the fields describe one instant.
type ViewerSnapshot = MintSnapshot & CallRow & { known: boolean };
export function readMintSnapshot(db: Db, callId: string): Promise<MintSnapshot | undefined>;
export function readMintSnapshot(db: Db, callId: string, viewer: string): Promise<ViewerSnapshot | undefined>;
export function readMintSnapshot(db: Db, callId: string, viewer?: string): Promise<MintSnapshot | ViewerSnapshot | undefined> {
  const fields = viewer === undefined ? "c.caller, c.callee, c.state, c.accept_session_digest"
    : `c.*, ${callKnownSql("c", "$2")} AS known`;
  return one<MintSnapshot | ViewerSnapshot>(db, `
    SELECT ${fields}, c.room_provisioned_once AS provisioned_once,
      c.room_nonce AS nonce, c.room_sid AS sid,
      (SELECT nonce FROM room_provisioning WHERE call_id = c.id) AS provisioning,
      EXISTS (SELECT 1 FROM room_cleanup WHERE call_id = c.id) AS cleanup
    FROM calls c WHERE c.id = $1`, viewer === undefined ? [callId] : [callId, viewer]);
}

export const sameMintSnapshot = (a: MintSnapshot, b: MintSnapshot): boolean =>
  a.state === b.state && a.accept_session_digest === b.accept_session_digest && a.provisioned_once === b.provisioned_once
  && a.nonce === b.nonce && a.sid === b.sid && a.provisioning === b.provisioning && a.cleanup === b.cleanup;

// A mint that is refused before it needs the room (call not accepted, a cleanup fence, no room ever provisioned) takes no probe.
export const needsProbe = (snapshot: MintSnapshot): boolean =>
  snapshot.state === "accepted" && snapshot.provisioned_once && !snapshot.cleanup;
