// Is a placeholder that nobody filled in taken as a secret? Run with tsx.
import { readConfig } from "../../../projects/yaarian/services/backend/src/config.ts";
const env = { DEPLOY_ENV: "staging", DATABASE_URL: "postgresql://a:b@127.0.0.1:5432/c", REDIS_URL: "redis://127.0.0.1:6379",
  CONSENT_ERA: "1", INVITATION_REQUIRED: "true", FRIEND_CALLS_ENABLED: "false", MIN_CLIENT_VERSION: "0.1.0",
  LIVEKIT_URL: "wss://livekit.example.invalid", LIVEKIT_API_KEY: "<any word>", LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive" };
for (const text of ["<random, 32 characters or more>", "<random, 32 characters or more.>", "<random, at least 32 characters or more>"]) {
  let answer = "accepted";
  try { readConfig({ ...env, DISCOVERY_CURSOR_SECRET: text, LIVEKIT_API_SECRET: text }); } catch { answer = "refused"; }
  console.log(text.length, answer, text);
}
