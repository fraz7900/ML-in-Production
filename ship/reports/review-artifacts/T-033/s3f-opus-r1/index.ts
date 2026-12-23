import { registerGlobals } from "@livekit/react-native";
import { registerRootComponent } from "expo";

import App from "./App";
import { installFetchGuard } from "./src/calls/fetchGuard";
import { createCallNativeInit } from "./src/calls/nativeInit";

// The credential egress guard (D-113) goes in before the LiveKit globals are registered and before any call can start.
createCallNativeInit({ installGuard: installFetchGuard, registerGlobals })();

registerRootComponent(App);
