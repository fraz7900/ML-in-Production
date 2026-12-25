import type { ConnectableRoom } from "./liveKitSignaling";

/** An owned local audio track as the app-local capture bridge reports it (never a raw SDK or native object). */
export interface CaptureTrack {
  readonly id: string;
  readonly live: boolean;
  readonly enabled: boolean;
  readonly nativeMuted: boolean;
  /** Synchronous, idempotent local stop of the native source. */
  stop(): void;
  setEnabled(enabled: boolean): void;
  onChange(listener: () => void): () => void;
}

/**
 * What the real room needs to publish a capture track: the raw audio track the bridge owns. Only the room wrapper reads
 * it. A capture bridge declares this as its return type; the room refuses, and stops, a track without it.
 */
export interface PublishableCaptureTrack extends CaptureTrack {
  readonly mediaStreamTrack: MediaStreamTrack;
}

/** The room's view of the one publication this call owns. */
export interface RoomPublication {
  readonly kind: "audio" | "video";
  readonly track: CaptureTrack;
  readonly muted: boolean;
  readonly sdkTrackMuted: boolean;
  /** Mutes or unmutes THIS publication; it must never create a new track. */
  setMuted(muted: boolean): Promise<void>;
  onChange(listener: () => void): () => void;
}

/** The room operations the adapter needs: an audio-only Room with microphone and camera off at connect. */
export interface MediaRoom extends ConnectableRoom {
  readonly connected: boolean;
  disconnect(): Promise<void> | void;
  onDisconnected(listener: () => void): () => void;
  /** Somebody else is in the room now, those who were there before we connected included. */
  readonly hasPeer: boolean;
  onPeerChange(listener: () => void): () => void;
  publishAudio(track: CaptureTrack): Promise<RoomPublication>;
  unpublish(publication: RoomPublication): Promise<void>;
}

/** App-local capture seam: permission and acquisition are separate, and acquisition is fenced to a lease. */
export interface CaptureBridge {
  requestPermission(): Promise<"granted" | "denied">;
  /** Returns one live audio track for `leaseId`, or null. It must not start native capture once `signal` is aborted. */
  acquire(request: { leaseId: number; signal: AbortSignal }): Promise<CaptureTrack | null>;
}
