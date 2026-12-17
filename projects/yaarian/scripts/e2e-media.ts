import type { RoomTokenResponse } from "@yaarian/shared";

export interface MediaPeer {
  access: RoomTokenResponse;
  identity: string;
  name: string;
}

export class MediaVerificationPending extends Error {
  constructor() {
    super("LiveKit media verification pending T-013 integration of @livekit/rtc-node@1.2.4");
  }
}

// The adapter will connect both peers, publish generated audio, and wait for both subscriptions
// and received frames. Each peer must see the other's expected name and empty metadata/attributes.
export const verifyLiveKitMedia: (peers: readonly [MediaPeer, MediaPeer]) => Promise<void> = async () => {
  throw new MediaVerificationPending();
};
