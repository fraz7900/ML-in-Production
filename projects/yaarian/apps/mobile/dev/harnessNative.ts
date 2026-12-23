/** T-039 S4.2a: the real Android parts for the app's own call runtime. The bridges check `__DEV__` and the rest again. */
import { installFetchGuard } from "../src/calls/fetchGuard";
import { createAndroidDevNative, type NativeCallDeps } from "../src/calls/nativeBridges";
import { createSdkMediaRoom, type SdkRoomLike } from "../src/calls/sdkMediaRoom";
import type { Probed } from "./harnessStats";

/** `probed` is the room and the microphone of the newest call, for reading only. */
export function createHarnessNative(): NativeCallDeps & { probed: () => Probed } {
  const probed: Probed = { room: null, track: null };
  // Loaded now and not at the first join: the first configuration of the sound has a 2-second limit.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const sdk = require("livekit-client") as typeof import("livekit-client");
  require("@livekit/react-native");
  /* eslint-enable @typescript-eslint/no-require-imports */
  const native = createAndroidDevNative({
    guard: installFetchGuard(),
    sdk: { setLogLevel: (level) => sdk.setLogLevel(level as never) },
    createRoom: () => {
      const room = new sdk.Room();
      probed.room = room as unknown as Probed["room"];
      probed.track = null;
      return createSdkMediaRoom(room as unknown as SdkRoomLike);
    },
  });
  return {
    ...native,
    capture: {
      requestPermission: native.capture.requestPermission,
      acquire: async (request) => (probed.track = await native.capture.acquire(request)),
    },
    probed: () => ({ ...probed }),
  };
}
