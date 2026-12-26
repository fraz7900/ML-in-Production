// Each range the README's table names, tried at its two ends and one past them; run with: node --import tsx, from projects/yaarian.
import { readFileSync } from "node:fs";
const root = new URL("../../../projects/yaarian/services/backend/", import.meta.url);
const { readConfig } = await import(new URL("src/config.ts", root).href);
const readme = readFileSync(new URL("README.md", root), "utf8");
const rows = readme.slice(readme.indexOf("\n## Settings\n"), readme.indexOf("\n### For the first outside test")).split("\n").filter((line) => line.startsWith("| `"))
  .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
const staging = { DEPLOY_ENV: "staging", DATABASE_URL: "postgresql://127.0.0.1/x", REDIS_URL: "redis://127.0.0.1", DISCOVERY_CURSOR_SECRET: "x".repeat(32), CONSENT_ERA: "1",
  INVITATION_REQUIRED: "true", FRIEND_CALLS_ENABLED: "false", LIVEKIT_URL: "wss://livekit.example.invalid", LIVEKIT_API_KEY: "w", LIVEKIT_API_SECRET: "x".repeat(32),
  LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive" };
const ok = (env) => { try { readConfig(env); return true; } catch { return false; } };
console.log("staging as such:", ok(staging));
for (const [name, needed, , claim] of rows) {
  const key = /`([^`]+)`/.exec(name)[1];
  const range = /^(\d+) to (\d+)$/.exec(claim); const least = /^(?:at least (\d+)|(\d+) or more)$/.exec(claim);
  if (range) {
    const [low, high] = [Number(range[1]), Number(range[2])];
    const seen = [low - 1, low, high, high + 1].map((value) => ok({ ...staging, [key]: String(value) }));
    console.log(key, claim, seen.join() === "false,true,true,false" ? "as said" : `NOT AS SAID ${seen}`);
  } else if (least) {
    const low = Number(least[1] ?? least[2]);
    const seen = [low - 1, low].map((value) => ok({ ...staging, [key]: String(value) }));
    console.log(key, claim, seen.join() === "false,true" ? "as said" : `NOT AS SAID ${seen}`);
  } else console.log(key, `(${needed})`, claim, "| unsaid in staging:", ok({ ...staging, [key]: undefined }), "| unsaid in development:", ok({ DEPLOY_ENV: "development" }));
}
const one = (title, change) => console.log(title, ok({ ...staging, ...change }) ? "starts" : "refused");
one("cursor secret of 31", { DISCOVERY_CURSOR_SECRET: "x".repeat(31) });
one("LiveKit secret of 31", { LIVEKIT_API_SECRET: "x".repeat(31) });
one("the README's text plus one", { DISCOVERY_CURSOR_SECRET: "<random, 32 characters or more>.", LIVEKIT_API_SECRET: "<random, 32 characters or more>." });
one("ws address", { LIVEKIT_URL: "ws://livekit.example.com" }); one("wss number", { LIVEKIT_URL: "wss://10.0.0.1" });
one("room scope own_calls", { LIVEKIT_ROOM_SCOPE: "own_calls" }); one("webhook port as PORT", { LIVEKIT_WEBHOOK_PORT: "3000" }); one("webhook port 0", { LIVEKIT_WEBHOOK_PORT: "0" });
one("sweep on", { LIVEKIT_SWEEP_ENABLED: "true" }); one("occupancy on", { CALL_OCCUPANCY_ENABLED: "true" }); one("consent v3 on", { CONSENT_V3_ENABLED: "true" });
one("webhook off", { LIVEKIT_WEBHOOK_ENABLED: "false" }); one("version 1", { MIN_CLIENT_VERSION: "1" }); one("version 0.1.0", { MIN_CLIENT_VERSION: "0.1.0" });
one("http redis", { REDIS_URL: "http://127.0.0.1" }); one("rediss", { REDIS_URL: "rediss://a.example" });
one("pools too large", { DB_MAX_CONNECTIONS: "31" }); one("pools 32", { DB_MAX_CONNECTIONS: "32" }); one("foreground too small", { DB_FOREGROUND_POOL_SIZE: "7" }); one("foreground 8", { DB_FOREGROUND_POOL_SIZE: "8" });
one("era 0", { CONSENT_ERA: "0" });
