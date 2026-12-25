// Test fixture only (T-016 fix pass 3, F-T-016-13): a real backend instance in its own process, so a test can
// stop it the way an operator does and confirm it is down. It serves the app on a free loopback port and
// prints one line per event on stdout: "LISTENING <port>" and, when a CreateRoom is about to go out,
// "OPENING". With PAUSE_BEFORE_OPEN=1 it then holds that CreateRoom forever (until killed). With HOP_URL
// set, CreateRoom (and only CreateRoom) goes through that HTTP hop instead of LiveKit directly.
import { buildApp, startServer } from "./app.js";
import type { Config } from "./config.js";
import { liveKitMedia } from "./rooms/media.js";

const config = JSON.parse(process.env.CHILD_CONFIG ?? "null") as Config;
const direct = liveKitMedia(config);
const viaHop = process.env.HOP_URL ? liveKitMedia({ ...config, LIVEKIT_URL: process.env.HOP_URL }) : direct;
const pause = process.env.PAUSE_BEFORE_OPEN === "1";

const app = buildApp({
  config,
  redisPrefix: process.env.CHILD_REDIS_PREFIX ?? "",
  media: {
    ...direct,
    async open(callId, nonce) {
      process.stdout.write("OPENING\n");
      if (pause) await new Promise<never>(() => undefined);
      return viaHop.open(callId, nonce);
    },
  },
});
process.stdout.write(`LISTENING ${await startServer(app, 0)}\n`);
