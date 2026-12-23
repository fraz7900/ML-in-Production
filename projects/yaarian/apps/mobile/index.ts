import { registerGlobals } from "@livekit/react-native";
import { registerRootComponent } from "expo";

import App from "./App";
import { installFetchGuard } from "./src/calls/fetchGuard";
import { createCallNativeInit } from "./src/calls/nativeInit";

// The credential egress guard (D-113) goes in before the LiveKit globals are registered and before any call can start.
createCallNativeInit({ installGuard: installFetchGuard, registerGlobals })();

// The two-phone test screen (T-039 S4.1). A `require` inside this condition, so that Metro leaves `dev/` out of a
// release bundle: it folds `__DEV__` to false before it collects what is required.
if (__DEV__ && process.env.EXPO_PUBLIC_CALL_HARNESS === "1") {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  registerRootComponent((require("./dev/CallHarness") as typeof import("./dev/CallHarness")).default);
} else {
  registerRootComponent(App);
}
