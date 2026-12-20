import type { CallIneligibleReason } from "@yaarian/shared";

export type CallPhase =
  | "idle"
  | "outgoingStarting"
  | "outgoingRinging"
  | "incomingRinging"
  | "accepting"
  | "joining"
  | "active"
  | "ended";

/** Fixed codes only: nothing here can carry a body, URL, token or user text. */
export type EndedReason =
  | "hangup"
  | "declined"
  | "cancelled"
  | "expired"
  | "ended"
  | "answeredElsewhere"
  | "blocked"
  | "connection_error"
  | "mismatch"
  | "unavailable"
  | CallIneligibleReason;

export type CallRole = "caller" | "callee";

/** What React sees: display-safe, no media handles and no credentials. */
export interface CallSnapshot {
  phase: CallPhase;
  /** Bumps on every slot transition. UI intents carry the displayed `gen` and `callId` (null before an id exists). */
  gen: number;
  callId: string | null;
  role: CallRole | null;
  peerId: string | null;
  friendshipId: string | null;
  endedReason: EndedReason | null;
  /** The call overlay is visible. False when idle and after a local expiry. */
  overlay: boolean;
  /** The server ring deadline once the id is bound; null before. */
  ringExpiresAtMs: number | null;
}

/** An owned room connection with its local audio. `release` stops local tracks first, then starts the disconnect. */
export interface MediaJoin {
  release(): void;
}

export interface MediaJoinRequest {
  callId: string;
  gen: number;
  /** Aborted when the slot is retired: the join must stop and release whatever it gained. */
  signal: AbortSignal;
}

/** Joins the room for an accepted call. Resolves only when the room is connected and capture is leased to this call. */
export interface MediaPort {
  join(request: MediaJoinRequest): Promise<MediaJoin>;
}
