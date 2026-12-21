const { readConfig } = await import(process.argv[2]!);
const base = { DATABASE_URL: "postgresql://localhost/example", REDIS_URL: "redis://localhost", LIVEKIT_API_KEY: "example",
  LIVEKIT_API_SECRET: "x".repeat(32), DISCOVERY_CURSOR_SECRET: "x".repeat(32), LIVEKIT_URL: "wss://voice.example.com" };
const lk = { LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive" };
const cases: Record<string, object> = {
  "no era, no lk": { ...base }, "no era, lk ok": { ...base, ...lk }, "era ok, no lk": { ...base, CONSENT_ERA: "1" },
  "bad era 0, no lk": { ...base, CONSENT_ERA: "0" }, "era ok, sweep on": { ...base, ...lk, CONSENT_ERA: "1", LIVEKIT_SWEEP_ENABLED: "true" },
  "all ok": { ...base, ...lk, CONSENT_ERA: "1" },
};
for (const env of ["staging", "production"]) for (const [name, e] of Object.entries(cases)) {
  try { readConfig({ DEPLOY_ENV: env, ...e }); console.log(env, name, "=> starts"); }
  catch (err: any) { console.log(env, name, "=>", (err.issues ?? []).map((i: any) => `${i.path.join(".")}:${i.message}`).join(" | ")); }
}
