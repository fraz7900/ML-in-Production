// check-image.ts and index.ts with faults, each in its own process; nothing tracked is changed. From projects/yaarian.
import { spawnSync } from "node:child_process";
const here = new URL(".", import.meta.url).pathname;
const root = new URL("../../../projects/yaarian/", import.meta.url).pathname;
const say = (title, { status, stdout, stderr }) => console.log(title, "| exit", status, "|", [...new Set([...stderr.matchAll(/APPLIED .*/g)].map(([all]) => all))].join("; "), "|",
  (stderr.match(/AssertionError[^\n]*/)?.[0] ?? stderr.replaceAll(/APPLIED.*\n/g, "").trim().split("\n").at(-1) ?? "").slice(0, 200), "|", stdout.trim().split("\n").at(-1).slice(0, 120));
const run = (fault, args) => spawnSync(process.execPath, ["--import", "tsx", "--import", `${here}load-fault.mjs`, ...args],
  { cwd: root, encoding: "utf8", timeout: 40_000, env: { ...process.env, FAULT: fault } });
for (const fault of ["none", "build-has-one-more", "build-misses-one", "missing-never-found", "unknown-commit-passes", "label-only"]) {
  say(`check-image, ${fault}`, run(fault, ["scripts/check-image.ts"]));
}
const staging = { DEPLOY_ENV: "staging", DATABASE_URL: "postgresql://127.0.0.1:1/x", REDIS_URL: "redis://127.0.0.1:1", DISCOVERY_CURSOR_SECRET: "x".repeat(32), CONSENT_ERA: "1",
  INVITATION_REQUIRED: "true", LIVEKIT_URL: "wss://livekit.example.invalid", LIVEKIT_API_KEY: "w", LIVEKIT_API_SECRET: "x".repeat(32), LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive" };
for (const fault of ["none", "index-no-stop"]) {
  say(`index.ts, friend calls unsaid, ${fault}`, spawnSync(process.execPath, ["--import", "tsx", "--import", `${here}load-fault.mjs`, "services/backend/src/index.ts"],
    { cwd: root, encoding: "utf8", timeout: 40_000, env: { PATH: process.env.PATH, FAULT: fault, PORT: "0", ...staging } }));
}
