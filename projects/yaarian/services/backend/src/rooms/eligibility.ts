import type { CallDecision, CallStage } from "@yaarian/shared";
import type { PoolClient } from "pg";

import type { CallRow } from "../calls/routes.js";
import type { Account } from "../db.js";
import type { FriendRow } from "../friends.js";
import type { Services } from "../services.js";

/** The token route and the join check: the two places that let somebody into a room. */
export type RoomStage = Extract<CallStage, "token" | "join">;

/** What the caller of `roomDecision` holds. For a friend call these are all the facts, with the rows its reads need. */
export interface RoomContext {
  call: CallRow;
  friendship: FriendRow | null | undefined;
  accounts: Map<string, Account>;
  now: Date;
  callState: CallRow["state"];
  requesterIsParticipant: boolean;
  /** Token: the caller, or the callee's session that accepted (D-112). Missing means no. */
  sessionAllowed?: boolean;
  /** Join: the room that was joined is the call's current one. Missing means no. */
  roomCurrent?: boolean;
  /** The mint's plain-read refusal: what depends on the call's moving state is left to the decision under the locks. */
  precheck?: true;
}

export async function roomDecision(_db: PoolClient, _services: Services, _stage: RoomStage, _context: RoomContext): Promise<CallDecision> {
  throw new Error("not built");
}
