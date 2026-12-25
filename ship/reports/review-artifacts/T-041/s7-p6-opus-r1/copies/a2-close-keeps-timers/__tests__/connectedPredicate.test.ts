import { isConnected } from "../src/calls/connectedPredicate";
import type { MediaState, PublicationState } from "../src/calls/callTypes";
import { CONNECTED_STATE } from "../test-support/callFakes";

const withPublication = (patch: Partial<PublicationState>): MediaState => ({
  roomConnected: true,
  peerPresent: true,
  publication: { ...(CONNECTED_STATE.publication as PublicationState), ...patch },
});

describe("connected predicate (design: Native capture and connectivity)", () => {
  test("is true only for a connected room with an owned, live, enabled, unmuted audio publication", () => {
    expect(isConnected(CONNECTED_STATE)).toBe(true);
  });

  test("is false when the room is not connected, however good the publication is", () => {
    expect(isConnected({ ...CONNECTED_STATE, roomConnected: false })).toBe(false);
  });

  test("is false while there is no publication yet (publication pending)", () => {
    expect(isConnected({ roomConnected: true, peerPresent: true, publication: null })).toBe(false);
    expect(isConnected(withPublication({ present: false }))).toBe(false);
  });

  test.each([
    ["the publication is not audio", { audio: false }],
    ["the publication is not owned by this call", { owned: false }],
    ["the track is missing", { trackPresent: false }],
    ["the native track is not live", { trackLive: false }],
    ["the track is disabled", { trackEnabled: false }],
    ["the native track is muted", { nativeMuted: true }],
    ["the SDK track is muted", { sdkTrackMuted: true }],
    ["the publication is muted", { publicationMuted: true }],
  ] as const)("is false when %s, each condition on its own", (_name, patch) => {
    expect(isConnected(withPublication(patch))).toBe(false);
  });

  test("a disconnected room stays false even with every publication flag at its worst", () => {
    expect(isConnected({ roomConnected: false, peerPresent: true, publication: null })).toBe(false);
  });
});
