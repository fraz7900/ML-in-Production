import type { MediaState } from "./callTypes";

/**
 * `connected` is true exactly when the owned room is connected and its owned local audio publication has the expected
 * track, the native track is live and enabled, and none of native, SDK track or publication reports mute.
 * Transport and mute are shown independently by the UI; this is the single predicate for "audio is flowing".
 */
export function isConnected(state: MediaState): boolean {
  const publication = state.publication;
  if (!state.roomConnected || publication === null) return false;
  return (
    publication.present &&
    publication.audio &&
    publication.owned &&
    publication.trackPresent &&
    publication.trackLive &&
    publication.trackEnabled &&
    !publication.nativeMuted &&
    !publication.sdkTrackMuted &&
    !publication.publicationMuted
  );
}
