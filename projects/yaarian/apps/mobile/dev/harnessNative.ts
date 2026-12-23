/** T-039 S4.2a: the real Android parts for the app's own call runtime. The bridges check `__DEV__` and the rest again. */
import { installFetchGuard } from "../src/calls/fetchGuard";
import { createAndroidDevNative, type NativeCallDeps } from "../src/calls/nativeBridges";
import { createSdkMediaRoom, type SdkRoomLike } from "../src/calls/sdkMediaRoom";

export function createHarnessNative(): NativeCallDeps {
  // Loaded now and not at the first join: the first configuration of the sound has a 2-second limit.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const sdk = require("livekit-client") as typeof import("livekit-client");
  require("@livekit/react-native");
  /* eslint-enable @typescript-eslint/no-require-imports */
  return createAndroidDevNative({
    guard: installFetchGuard(),
    sdk: { setLogLevel: (level) => sdk.setLogLevel(level as never) },
    createRoom: () => createSdkMediaRoom(new sdk.Room() as unknown as SdkRoomLike),
  });
}
