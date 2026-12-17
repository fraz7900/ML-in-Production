import type { AccountId, Call, CallId, ServerEvent } from "@yaarian/shared";

import { ringSecondsLeft } from "./ring";

export type CallPhase =
  | { kind: "idle" }
  | { kind: "outgoing"; call: Call }
  | { kind: "incoming"; call: Call }
  | { kind: "active"; call: Call }
  | { kind: "ended"; callId: CallId; message: string };

export const IDLE: CallPhase = { kind: "idle" };

export type CallInput =
  | { type: "server"; event: ServerEvent }
  /** The server's answer to our own `POST /v1/calls` or action. */
  | { type: "call"; call: Call }
  | { type: "dismiss" };

const ENDED_TEXT = {
  "call.declined": "Call declined",
  "call.expired": "The call wasn't answered in time",
  "call.cancelled": "Call cancelled",
  "call.ended": "Call ended",
} as const;

function fromCall(call: Call, me: AccountId): CallPhase {
  switch (call.state) {
    case "ringing":
      return call.caller === me ? { kind: "outgoing", call } : { kind: "incoming", call };
    case "accepted":
      return { kind: "active", call };
    case "declined":
      return { kind: "ended", callId: call.id, message: ENDED_TEXT["call.declined"] };
    case "expired":
      return { kind: "ended", callId: call.id, message: ENDED_TEXT["call.expired"] };
    case "cancelled":
      return { kind: "ended", callId: call.id, message: ENDED_TEXT["call.cancelled"] };
    case "ended":
      return { kind: "ended", callId: call.id, message: ENDED_TEXT["call.ended"] };
  }
}

function currentCall(phase: CallPhase): Call | null {
  return phase.kind === "outgoing" || phase.kind === "incoming" || phase.kind === "active" ? phase.call : null;
}

/** Applies a server event to the current call; events for another call id are ignored. */
function applyEvent(phase: CallPhase, event: ServerEvent, me: AccountId, nowMs: number): CallPhase {
  if (event.type === "call.ringing") {
    // Never ring over a call in progress, and never show an already expired ring.
    if (phase.kind === "outgoing" || phase.kind === "incoming" || phase.kind === "active") return phase;
    return ringSecondsLeft(event.call, nowMs) === 0 ? phase : fromCall(event.call, me);
  }
  const call = currentCall(phase);
  if (call === null) return phase;
  switch (event.type) {
    case "call.accepted":
      return event.callId === call.id ? { kind: "active", call: { ...call, state: "accepted" } } : phase;
    case "call.declined":
    case "call.expired":
    case "call.cancelled":
    case "call.ended":
      return event.callId === call.id ? { kind: "ended", callId: call.id, message: ENDED_TEXT[event.type] } : phase;
    default:
      return phase;
  }
}

export function callReducer(phase: CallPhase, input: CallInput, me: AccountId, nowMs: number): CallPhase {
  switch (input.type) {
    case "server":
      return applyEvent(phase, input.event, me, nowMs);
    case "call":
      return fromCall(input.call, me);
    case "dismiss":
      return IDLE;
  }
}

/** The room token is requested only once a call is `accepted`. */
export function shouldRequestToken(phase: CallPhase): phase is { kind: "active"; call: Call } {
  return phase.kind === "active";
}

export interface SpeakingView {
  me: boolean;
  friend: boolean;
}

export interface SpeakerSample {
  isLocal: boolean;
}

/** Speaking indicators from the active-speaker list reported by the room. */
export function speakingView(activeSpeakers: readonly SpeakerSample[]): SpeakingView {
  return {
    me: activeSpeakers.some((speaker) => speaker.isLocal),
    friend: activeSpeakers.some((speaker) => !speaker.isLocal),
  };
}
