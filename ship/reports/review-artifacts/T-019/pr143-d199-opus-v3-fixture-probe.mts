// PR #143 D-199 (Opus second reviewer), F-T-019-2561 reproduction. Copy into a scratch dir under the worktree and run with
// `npx tsx <path>` from projects/yaarian (adjust the import path to services/backend/src/config.ts).
// Shows why cc3a52c strengthens main's CONSENT_V3_ENABLED fixture, and that the refusal test's bare `toThrow()` would pass
// for the wrong reason with main's original fixture.
//
// Observed at d8bae6d:
//   staging main-fixture v3 undefined THROW [ ... "livekit_webhook_required", then a LIVEKIT_ROOM_SCOPE issue ... ]
//   staging main-fixture v3 true      THROW [ ... "livekit_webhook_required" ... ]        <- refusal test passes vacuously
//   staging pr-fixture   v3 undefined OK port 3001
//   staging pr-fixture   v3 true      THROW consent_v3_not_allowed                    <- the intended reason
//   (production identical)
import { readConfig } from "../../projects/yaarian/services/backend/src/config.ts";

const s = "x".repeat(32);
const base = (DEPLOY_ENV: string, extra: Record<string, string>) => ({
  DEPLOY_ENV, DATABASE_URL: "postgresql://localhost/example", REDIS_URL: "redis://localhost", CONSENT_ERA: "1",
  LIVEKIT_API_KEY: "example", LIVEKIT_API_SECRET: s, DISCOVERY_CURSOR_SECRET: s, // pragma: allowlist secret
  LIVEKIT_URL: "wss://voice.example.com", ...extra,
});
for (const env of ["staging", "production"]) {
  for (const [name, extra] of [["main-fixture", {}], ["pr-fixture", { LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive" }]] as const) {
    for (const v3 of [undefined, "true"]) {
      try {
        const c = readConfig({ ...base(env, extra), ...(v3 ? { CONSENT_V3_ENABLED: v3 } : {}) });
        console.log(env, name, "v3", v3, "OK port", c.LIVEKIT_WEBHOOK_PORT);
      } catch (e) {
        console.log(env, name, "v3", v3, "THROW", String((e as Error).message).slice(0, 220).replace(/\s+/g, " "));
      }
    }
  }
}
