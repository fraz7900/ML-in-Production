import { CallIneligibleReason, utcMillis, type Call, type CallState } from "@yaarian/shared";

import { ApiError } from "../api/errors";
import type { PracticeCallView } from "./callApi";
import type { EndedReason } from "./callTypes";

/** The call as this controller expects it: the ids it bound or attempted. */
export interface CallIdentity {
  callId: string | null;
  callerId: string;
  calleeId: string;
  /** Null for a practice call. */
  friendshipId: string | null;
  /** The request a practice call was made from; absent for a friend call. */
  requestId?: string;
}

/** A practice call is this one only if it was made from the expected request. A friend slot expects none. */
export function matchesPracticeIdentity(call: PracticeCallView["call"], expected: CallIdentity): boolean {
  return (
    (expected.callId === null || call.id === expected.callId) &&
    call.caller === expected.callerId &&
    call.callee === expected.calleeId &&
    call.requestId === expected.requestId
  );
}

export function matchesIdentity(call: Call, expected: CallIdentity): boolean {
  return (
    (expected.callId === null || call.id === expected.callId) &&
    call.caller === expected.callerId &&
    call.callee === expected.calleeId &&
    call.friendshipId === expected.friendshipId
  );
}

const TERMINAL: Readonly<Partial<Record<CallState, EndedReason>>> = {
  declined: "declined",
  expired: "expired",
  cancelled: "cancelled",
  ended: "ended",
};

/** The reason a terminal server state ends the slot with, or null while the call is ringing or accepted. */
export function terminalReason(state: CallState): EndedReason | null {
  return TERMINAL[state] ?? null;
}

export function ringDeadlineMs(call: Call): number {
  return utcMillis(call.ringExpiresAt);
}

/** An eligibility refusal other than the ring timing one, which is a race rather than a verdict. */
function eligibilityReason(error: ApiError): EndedReason | null {
  const parsed = CallIneligibleReason.safeParse(error.code);
  return parsed.success && parsed.data !== "ring_expired" ? parsed.data : null;
}

/** Why a refused create ends the slot: the real eligibility reason when the server gave one. */
export function createFailureReason(error: unknown): EndedReason {
  return (error instanceof ApiError ? eligibilityReason(error) : null) ?? "unavailable";
}

export type AcceptFailure = { kind: "ambiguous" } | { kind: "definitive"; reason: EndedReason };

/**
 * F-T-015-301: only `conflict`, `ring_expired`, a server error, a timeout or a transport failure leave the outcome
 * unknown (the accept may have won). An eligibility refusal means the call is still ringing and the answer is no.
 */
export function classifyAcceptFailure(error: unknown): AcceptFailure {
  if (!(error instanceof ApiError)) return { kind: "ambiguous" };
  const reason = eligibilityReason(error);
  if (reason !== null) return { kind: "definitive", reason };
  const unknown = error.code === "conflict" || error.code === "ring_expired" || error.code === "network" || error.code === "invalid_response" || error.status >= 500;
  return unknown ? { kind: "ambiguous" } : { kind: "definitive", reason: "unavailable" };
}
