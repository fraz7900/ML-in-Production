// Real sources of the PR, bundled by Metro with the app's Expo config; only the native libraries are stand-ins.
import * as nativeBridges from "../../../projects/yaarian/apps/mobile/src/calls/nativeBridges";
import * as audio from "../../../projects/yaarian/apps/mobile/src/calls/androidAudioBridge";
import * as capture from "../../../projects/yaarian/apps/mobile/src/calls/androidCapture";
import { resolveAppEnvironment } from "../../../projects/yaarian/apps/mobile/src/config";

(globalThis as any).probe = {
  nativeBridges,
  audio,
  capture,
  dev: __DEV__,
  configSays: () => resolveAppEnvironment(process.env.EXPO_PUBLIC_APP_ENV, __DEV__),
  setEnv: (value: string) => {
    (process.env as any).EXPO_PUBLIC_APP_ENV = value;
  },
};
