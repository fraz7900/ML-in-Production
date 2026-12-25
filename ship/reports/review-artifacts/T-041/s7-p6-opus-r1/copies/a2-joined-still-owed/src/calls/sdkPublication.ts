import type { CaptureTrack, RoomPublication } from "./mediaTypes";

/** The slice of the SDK's `LocalAudioTrack` used here. It stays the same object when the SDK republishes it. */
export interface SdkLocalTrack {
  readonly isMuted: boolean;
  readonly isUpstreamPaused: boolean;
  mute(): Promise<unknown>;
  unmute(): Promise<unknown>;
  getRTCStatsReport(): Promise<unknown>;
  on(event: string, handler: () => void): unknown;
  off(event: string, handler: () => void): unknown;
}

export interface SdkPublicationLike {
  readonly track?: unknown;
}

/** The SDK `Room` events and publication list this view reads. */
export interface PublicationRoom {
  on(event: string, handler: (publication?: SdkPublicationLike) => void): unknown;
  off(event: string, handler: (publication?: SdkPublicationLike) => void): unknown;
  readonly localParticipant: { readonly trackPublications: ReadonlyMap<string, SdkPublicationLike> };
}

const TRACK_EVENTS = ["muted", "unmuted", "ended", "upstreamPaused", "upstreamResumed"] as const;
const PUBLISHED_EVENT = "localTrackPublished";
const UNPUBLISHED_EVENT = "localTrackUnpublished";

const noop = (): void => undefined;

export interface MuteIntent {
  wantMuted: boolean;
}

export interface SdkPublicationDeps {
  room: PublicationRoom;
  track: CaptureTrack;
  local: SdkLocalTrack;
  isClosed(): boolean;
  stopTrack(): void;
  muteIntent?: MuteIntent;
  onUnpublished?(): void;
}

export const isLocalTrackPublished = (room: PublicationRoom, local: SdkLocalTrack): boolean =>
  [...room.localParticipant.trackPublications.values()].some((item) => item.track === local);

/**
 * The app's `RoomPublication` over one published SDK track. It looks the SDK publication up by the track each time,
 * because the SDK replaces the publication object when it republishes. A track that is no longer published reads as
 * muted, so the `connected` check can never be true for it.
 */
export function createSdkPublication({ room, track, local, isClosed, stopTrack, muteIntent = { wantMuted: false }, onUnpublished }: SdkPublicationDeps): RoomPublication {
  const isPublished = (): boolean => isLocalTrackPublished(room, local);

  // A server unmute goes through `LocalParticipant.ts:260-269` -> `LocalTrackPublication.ts:71` -> `local.unmute()`,
  // which awaits `muteLock` (`LocalAudioTrack.ts:76-94`) and then enables the raw track (`LocalTrack.ts:484`) before
  // emitting `unmuted`. Gate `unmute` on this instance in the same turn `publishTrack` resolves; `sdkMediaRoom.ts` also
  // gates `enabled` on the raw track itself so an unmute already waiting on the lock cannot reopen the microphone.
  const rawUnmute = local.unmute.bind(local);
  local.unmute = async () => {
    if (muteIntent.wantMuted || isClosed()) return local;
    return rawUnmute();
  };

  // Further net if anything emits `unmuted` past the gates (or while `enabled` was blocked after `isMuted` flipped to
  // false in `LocalTrack.ts:483`), keeping `publication.muted` true to the track.
  local.on("unmuted", () => {
    if (!muteIntent.wantMuted && !isClosed()) return;
    track.setEnabled(false);
    void local.mute().catch(noop);
  });
  // A server unpublish stops the raw track without an `ended` event, so the owned track is stopped here too.
  room.on(UNPUBLISHED_EVENT, (publication) => {
    if (publication?.track === local) {
      stopTrack();
      onUnpublished?.();
    }
  });

  return {
    kind: "audio",
    track,
    get muted(): boolean {
      return local.isMuted || !isPublished();
    },
    get sdkTrackMuted(): boolean {
      return local.isMuted || local.isUpstreamPaused || !isPublished();
    },
    // Known limit (F-T-039-61): a mute requested before publishAudio finishes returns early in `liveKitMedia.ts`
    // (`applyMute` sees `publication === null`) and reports done while the raw track is still open; the mute applies
    // only after `publishTrack` resolves. Fix in `liveKitMedia.ts` before shipping a mute button (T-039 S5).
    setMuted: async (muted) => {
      muteIntent.wantMuted = muted;
      if (muted) {
        track.setEnabled(false);
        await local.mute();
      } else if (!isClosed()) {
        if (!local.isMuted) track.setEnabled(true);
        await local.unmute();
      }
    },
    onChange: (listener) => {
      const notify = (): void => listener();
      for (const event of TRACK_EVENTS) local.on(event, notify);
      room.on(PUBLISHED_EVENT, notify);
      room.on(UNPUBLISHED_EVENT, notify);
      return () => {
        for (const event of TRACK_EVENTS) local.off(event, notify);
        room.off(PUBLISHED_EVENT, notify);
        room.off(UNPUBLISHED_EVENT, notify);
      };
    },
  };
}
