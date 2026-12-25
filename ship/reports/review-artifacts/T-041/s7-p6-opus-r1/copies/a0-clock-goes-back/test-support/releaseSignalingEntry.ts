// Bundled by Metro for releaseBundle.test.ts and run in a bare VM. Never imported by the app.
import { connectRoom } from "../src/calls/liveKitSignaling";
import { resolveAppEnvironment } from "../src/config";

(globalThis as unknown as { releaseProbe: unknown }).releaseProbe = {
  connectRoom,
  // The same expression as App.tsx: what this build makes of the environment variable it was given.
  environment: resolveAppEnvironment(process.env.EXPO_PUBLIC_APP_ENV, __DEV__),
  dev: __DEV__,
};
