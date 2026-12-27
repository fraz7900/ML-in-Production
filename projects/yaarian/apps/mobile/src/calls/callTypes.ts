import type { CallIneligibleReason } from "@yaarian/shared";

import type { RoomToken } from "./callApi";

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
  | "rate_limited"
  | "mismatch"
  | "unavailable"
  /** The call ended by itself after a long wait for the other person (T-041 S4e). */
  | "peerAbsent"
  | CallIneligibleReason;

export type CallRole = "caller" | "callee";

/** A practice call's times, as the server sent them, and the name it was joined with. */
export interface PracticeFacts {
  createdAt: string;
  endsAt: string;
  peerName: string | null;
  /** Absent until something is to be said of the call's time: two minutes before its end, or ended by it. */
  time?: "twoMinutesLeft" | "timeOver";
}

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
  /** Present only for a practice call. */
  practice?: PracticeFacts;
  /** The call overlay is visible. False when idle and after a local expiry. */
  overlay: boolean;
  /** The server ring deadline once the id is bound; null before. */
  ringExpiresAtMs: number | null;
  /** True only in `active`, while the owned room is connected and its owned audio publication is live and unmuted. */
  connected: boolean;
  /** Only in `active`, while the other person is not in the room: not there yet, or gone for `PEER_GONE_SHOWN_MS`. */
  peerAbsence: "notYet" | "left" | null;
}

/** What the room adapter reports about one owned audio publication. Every flag is a separate fact. */
export interface PublicationState {
  present: boolean;
  audio: boolean;
  /** The publication belongs to this call's room and capture lease. */
  owned: boolean;
  trackPresent: boolean;
  /** The native track's ready state is live. */
  trackLive: boolean;
  trackEnabled: boolean;
  nativeMuted: boolean;
  sdkTrackMuted: boolean;
  publicationMuted: boolean;
}

export interface MediaState {
  roomConnected: boolean;
  /** Somebody else is in the room. */
  peerPresent: boolean;
  /** Null until a publication exists (publication pending). */
  publication: PublicationState | null;
}

/**
 * An owned room connection with its local audio. `release` stops local tracks first, then starts the disconnect.
 * `state` is read synchronously; `subscribe` notifies after any room, publication, mute or track-end change.
 */
export interface MediaJoin {
  release(): void;
  state(): MediaState;
  subscribe(listener: () => void): () => void;
  /**
   * Starts the capture sequence (permission, acquisition, publication). Called once by the controller after the
   * listener is attached and the room was confirmed connected. First moves the audio lease to the active generation
   * `activeGen` (failing closed when refused); capture itself is a no-op where native capture is disabled.
   */
  beginCapture(activeGen?: number): void;
}

export interface MediaJoinRequest {
  callId: string;
  gen: number;
  /** Aborted when the slot is retired: the join must stop and release whatever it gained. */
  signal: AbortSignal;
  /**
   * The room credentials, acquired lazily with the bounded provisioning retries once the adapter is ready to connect
   * (after audio preparation). One acquisition per join: repeated asks share it. It rejects with `JoinFailure` when
   * acquisition fails, and refuses a token that expired meanwhile: the adapter must then not enter the SDK.
   */
  token: () => Promise<RoomToken>;
}

/** Joins the room for an accepted call. Resolves only when the room is connected and capture is leased to this call. */
export interface MediaPort {
  join(request: MediaJoinRequest): Promise<MediaJoin>;
}
