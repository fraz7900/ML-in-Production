import {
  callEligibility, talkRequestBindsCall, type CallDecision, type CallRefusalReason, type CallStage,
} from "@yaarian/shared";
import type { PoolClient } from "pg";

import { relationship, type CallRow, type PracticeCallRow } from "../calls/routes.js";
import { warmedProjection } from "../consent/warmup.js";
import { one, type Account } from "../db.js";
import type { FriendRow } from "../friends.js";
import { HttpError } from "../http.js";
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

interface PracticeRow {
  state: string;
  past_deadline: boolean;
  kind_enabled: boolean;
  blocked: boolean;
  suspended: boolean;
  restricted: boolean;
  caller_adult: boolean;
  callee_adult: boolean;
  emails_confirmed: boolean;
  request_id: string | null;
  request_kind: string;
  requester: string;
  recipient: string;
  request_status: string;
}

// One statement, so that every fact is read at one moment, after the caller's last lock wait. The email times stay in the
// database: only whether both are set comes out.
const PRACTICE_FACTS = `
  SELECT c.state,
    COALESCE(c.planned_end_at <= clock_timestamp(), true) AS past_deadline,
    COALESCE((SELECT enabled FROM call_kind_switches WHERE kind = c.kind), false) AS kind_enabled,
    EXISTS (SELECT 1 FROM blocks WHERE (blocker = c.caller AND target = c.callee)
      OR (blocker = c.callee AND target = c.caller)) AS blocked,
    a.status <> 'active' OR b.status <> 'active' AS suspended,
    EXISTS (SELECT 1 FROM call_kind_restrictions WHERE account_id IN (c.caller, c.callee) AND kind = c.kind
      AND (restricted_until IS NULL OR restricted_until > clock_timestamp())) AS restricted,
    a.declared_adult AS caller_adult, b.declared_adult AS callee_adult,
    a.email_confirmed_at IS NOT NULL AND b.email_confirmed_at IS NOT NULL AS emails_confirmed,
    r.id AS request_id, r.kind AS request_kind, r.requester, r.recipient, r.status AS request_status
  FROM calls c
  JOIN accounts a ON a.id = c.caller
  JOIN accounts b ON b.id = c.callee
  LEFT JOIN talk_requests r ON r.id = c.talk_request_id
  WHERE c.id = $1`;

async function practiceDecision(db: PoolClient, stage: RoomStage, call: PracticeCallRow, context: RoomContext): Promise<CallDecision> {
  const row = await one<PracticeRow>(db, PRACTICE_FACTS, [call.id]);
  if (!row) return { eligible: false, reason: "binding_invalid" };
  const bound = row.request_id !== null && row.request_status === "accepted" && talkRequestBindsCall(
    { id: row.request_id, kind: row.request_kind, requester: row.requester, recipient: row.recipient },
    { requestId: call.talk_request_id, kind: call.kind, caller: call.caller, callee: call.callee });
  const facts = {
    kindEnabled: row.kind_enabled,
    blockedEitherWay: row.blocked,
    eitherSuspended: row.suspended,
    eitherRestricted: row.restricted,
    callerDeclaredAdult: row.caller_adult,
    calleeDeclaredAdult: row.callee_adult,
    bothEmailConfirmed: row.emails_confirmed,
    requesterIsParticipant: context.requesterIsParticipant,
    requestBindingValid: bound,
    callAccepted: context.precheck === true || row.state === "accepted",
    pastDeadline: context.precheck !== true && row.past_deadline,
  };
  return callEligibility({ kind: call.kind, stage, facts: stage === "token"
    ? { ...facts, sessionAllowed: context.sessionAllowed === true }
    : { ...facts, identityBound: context.requesterIsParticipant, roomCurrent: context.roomCurrent === true } });
}

/**
 * The one decision of the token route and the join check, by the kind of the call (T-041 S4b). A friend call keeps the
 * facts it always had. A kind this version has no facts for, or a friend call without its friendship, is refused with
 * nothing read.
 */
export async function roomDecision(db: PoolClient, services: Services, stage: RoomStage, context: RoomContext): Promise<CallDecision> {
  const { call, friendship, accounts, now, callState, requesterIsParticipant } = context;
  if (call.kind === "practice") return practiceDecision(db, stage, call, context);
  // The contract refuses "open" and every unknown kind before it looks at any fact.
  if (call.kind !== "friend") return callEligibility({ kind: (call as { kind: string }).kind, stage, facts: null });
  if (!services.config.FRIEND_CALLS_ENABLED) return { eligible: false, reason: "kind_disabled" };
  if (!friendship) return { eligible: false, reason: "not_friends" };
  const warmed = await warmedProjection(db, friendship.id, services.config.warmup, now); // F-T-029-1423: the one projection, a read
  return callEligibility({ kind: call.kind, stage, facts: {
    ...await relationship(db, friendship, accounts, call.caller, call.callee, warmed),
    requesterIsParticipant, callState,
  } });
}

/**
 * Why a practice join was refused, as the log names it (F-T-041-703). `endedHere` says that this very check ended the
 * call because its time was up.
 */
export function joinRefusalReason(decision: CallDecision, endedHere: boolean): CallRefusalReason {
  // The rule passed, so what refused is the second look at the clock.
  if (decision.eligible) return "past_deadline";
  return endedHere && decision.reason === "not_accepted" ? "past_deadline" : decision.reason;
}

/**
 * The token route's reply to a refusal: the words of a call that ended in the ordinary way, so nobody reads a block, a staff
 * act or a withdrawn consent of the other person from it (D-345). Only the log names the reason, as a fixed code. One word
 * is kept: the requester of a friend call hears of its own suspension (F-T-048-243).
 */
export function roomRefusal(kind: CallRow["kind"], reason: CallRefusalReason, requester: Account): HttpError {
  return kind === "friend" && reason === "suspended" && requester.status !== "active"
    ? new HttpError(403, "suspended", true)
    : new HttpError(403, "not_accepted", true, reason);
}

/**
 * A call that is over is refused before anything about the two people is read, whatever ended it: the same words, the same
 * statements and no waiting for the clean-up of its room (F-T-041-701, 821). A friend call's ring that ran out says so to
 * both, whatever happened between them afterwards. A block within the ring's time ends the call in another state, except
 * when it skipped a held row and the ring ran out before the loop got to it: that call is stored and answered as a ring
 * that ran out, which gives nothing away (F-T-041-1743).
 */
export function refuseEndedCall(call: CallRow): void {
  if (call.state === "ringing" || call.state === "accepted") return;
  if (call.kind === "friend" && call.state === "expired") throw new HttpError(403, "ring_expired", true);
  throw new HttpError(403, "not_accepted", true);
}
