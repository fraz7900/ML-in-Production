// T-052 F6 review (opus): the real start of staging and production with and without ERASING (no database is needed).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const backend = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
const env = (DEPLOY_ENV: string) => ({
  DEPLOY_ENV, DATABASE_URL: "postgresql://127.0.0.1:1/example", REDIS_URL: "redis://127.0.0.1:1", CONSENT_ERA: "1",
  LIVEKIT_API_KEY: "example", LIVEKIT_API_SECRET: "x".repeat(32), DISCOVERY_CURSOR_SECRET: "x".repeat(32),
  LIVEKIT_URL: "wss://voice.example.com", LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive",
  INVITATION_REQUIRED: "false", FRIEND_CALLS_ENABLED: "false", PORT: "0",
});
it.each(["staging", "production"])("%s says what is wrong with ERASING", (where) => {
  const start = (extra: Record<string, string>) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ["dist/index.js"],
      { cwd: backend, encoding: "utf8", timeout: 20_000, env: { PATH: process.env.PATH, ...env(where), ...extra } as never });
    return [status, stdout, stderr];
  };
  expect(start({})).toEqual([1, "", "erasing_setting_required\n"]);
  expect(start({ ERASING: "all" })).toEqual([1, "", "erasing_all_not_built\n"]);
  expect(start({ ERASING: "chat" })).toEqual([1, "", "startup_failed\n"]);
  expect(start({ ERASING: "" })).toEqual([1, "", "startup_failed\n"]);
  expect(start({ ERASING: "off" })).toEqual([1, "", "startup_failed\n"]);
});
