import type { PoolClient } from "pg";

import { isAcceptingSession } from "@src/calls/accept-session.js";
import { callDeadline, type CallRow } from "@src/calls/routes.js";
import { dbNow, one, readAccounts } from "@src/db.js";
import type { FriendRow } from "@src/friends.js";
import { HttpError } from "@src/http.js";
import { callKnownSql } from "@src/safety/erase/ended.js";
import type { Services } from "@src/services.js";
import { refuseEndedCall, roomDecision, roomRefusal } from "@src/rooms/eligibility.js";
import { readMintSnapshot, type MintSnapshot } from "./base-mint-snapshot.js";

// The plain-read refusal of the token mint (T-029 S4 round 1, F-T-029-1821, 1822, 1843; the pattern of the POST call precheck, #159
// F-T-029-1781). It runs in one snapshot (`snapshot()` in db.ts), before the room probe and before any key or row lock, and it throws
// the reply for every DEFINITIVE refusal: a stranger (404), a call that is over, the accept-session rule (D-112), and any
// relationship reason (the requester's own consent OFF, not friends, blocked, suspended, not declared 18+, not warmed up). A refused
// requester therefore waits on nobody and costs no LiveKit call, and a room rotating during the probe cannot turn the refusal into
// a 503.
// A ringing call is not accepted yet, which is left to the decision under the locks, and so is a call that is past its ring window
// or deadline: persisting its expiry is a write, with its own 503 when the cleanup is pending.
// It returns the snapshot the probe will be compared against and `due`, true for such a call: the mint then takes no probe at all
// (F-T-029-1901) and goes straight to the locked path, where expiry and its cleanup decide the reply exactly as main does.
export interface MintPrecheck { snapshot: MintSnapshot; due: boolean }

export async function mintPrecheck(db: PoolClient, services: Services, callId: string, me: string, tokenHash: string): Promise<MintPrecheck> {
  const snapshot = await readMintSnapshot(db, callId);
  if (!snapshot || (me !== snapshot.caller && me !== snapshot.callee)) throw new HttpError(404, "not_found");
  const call = (await one<CallRow & { known: boolean }>(db,
    `SELECT c.*, ${callKnownSql("c", "$2")} AS known FROM calls c WHERE c.id = $1`, [callId, me]))!;
  if (!call.known) throw new HttpError(404, "not_found");
  const now = await dbNow(db);
  const due = call.state === "ringing" ? now.getTime() >= call.ring_expires_at.getTime()
    : call.state === "accepted" && now.getTime() >= callDeadline(call, services.config);
  if (due) return { snapshot, due };
  refuseEndedCall(call);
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
  if (!eligibility.eligible) throw roomRefusal(call.kind, eligibility.reason, accounts.get(me)!);
  return { snapshot, due };
}

