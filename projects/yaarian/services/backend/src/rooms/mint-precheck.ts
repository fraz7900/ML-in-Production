import type { PoolClient } from "pg";

import { isAcceptingSession } from "../calls/accept-session.js";
import { callDeadline, type CallRow } from "../calls/routes.js";
import { dbNow, one, readAccounts } from "../db.js";
import type { FriendRow } from "../friends.js";
import { HttpError } from "../http.js";
import type { Services } from "../services.js";
import { roomDecision, roomRefusal } from "./eligibility.js";
import { readMintSnapshot, type MintSnapshot } from "./mint-snapshot.js";

// The plain-read refusal of the token mint (T-029 S4 round 1, F-T-029-1821, 1822, 1843; the pattern of the POST call precheck, #159
// F-T-029-1781). It runs in one snapshot (`snapshot()` in db.ts), before the room probe and before any key or row lock, and it throws
// main's reply for every DEFINITIVE refusal: a stranger (404), the accept-session rule (D-112), and any relationship reason (the
// requester's own consent OFF, not friends, blocked, suspended, not declared 18+, not warmed up). A refused requester therefore waits
// on nobody and costs no LiveKit call, and a room rotating during the probe cannot turn the refusal into a 503.
// Reasons that depend on the call's moving state (not accepted, ring expired) are left to the decision under the locks, and so is a
// call that is past its ring window or deadline: persisting its expiry is a write, with its own 503 when the cleanup is pending.
// It returns the snapshot the probe will be compared against and `due`, true for such a call: the mint then takes no probe at all
// (F-T-029-1901) and goes straight to the locked path, where expiry and its cleanup decide the reply exactly as main does.
export interface MintPrecheck { snapshot: MintSnapshot; due: boolean }

export async function mintPrecheck(db: PoolClient, services: Services, callId: string, me: string, tokenHash: string): Promise<MintPrecheck> {
  const snapshot = await readMintSnapshot(db, callId);
  if (!snapshot || (me !== snapshot.caller && me !== snapshot.callee)) throw new HttpError(404, "not_found");
  const call = (await one<CallRow>(db, "SELECT * FROM calls WHERE id = $1", [callId]))!;
  const now = await dbNow(db);
  const due = call.state === "ringing" ? now.getTime() >= call.ring_expires_at.getTime()
    : call.state === "accepted" && now.getTime() >= callDeadline(call, services.config);
  if (due) return { snapshot, due };
  // An ended practice call is refused from the plain read, whatever ended it. A block, a hang-up and a planned end then run
  // the same statements and wait for nobody, so the time of a refusal does not tell them apart (F-T-041-701).
  if (call.kind === "practice" && call.state !== "accepted") throw roomRefusal(call.kind, "not_accepted");
  const sessionAllowed = me !== call.callee || isAcceptingSession(call.accept_session_digest, callId, tokenHash);
  if (call.state === "accepted" && !sessionAllowed) {
    throw new HttpError(403, "not_accepted", true, call.kind === "friend" ? undefined : "other_session");
  }
  const friendship = call.kind === "friend"
    ? await one<FriendRow>(db, "SELECT * FROM friendships WHERE id = $1", [call.friendship_id]) : null;
  const accounts = await readAccounts(db, call.caller, call.callee);
  // The call state is fixed to "accepted" so that only a relationship reason can refuse here.
  const eligibility = await roomDecision(db, services, "token",
    { call, friendship, accounts, now, callState: "accepted", requesterIsParticipant: true, sessionAllowed, precheck: true });
  if (!eligibility.eligible) throw roomRefusal(call.kind, eligibility.reason);
  return { snapshot, due };
}
