// Question 2: every way to write the setting, asked of readConfig, of the real start and of the operator command.
// The executables get a database address where nothing listens (port 9), so none can touch a database.
// @ts-nocheck
import { spawnSync } from "node:child_process";
import { readConfig } from "@src/config.js";

const BACKEND = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend";
const NOWHERE = "postgresql://nobody:x@127.0.0.1:9/yaarian_nowhere_test";
const deployed = (DEPLOY_ENV) => ({ DEPLOY_ENV, DATABASE_URL: NOWHERE, REDIS_URL: "redis://127.0.0.1:9", LIVEKIT_URL: "wss://livekit.example.org",
  LIVEKIT_API_KEY: "a-key", LIVEKIT_API_SECRET: "s".repeat(40), DISCOVERY_CURSOR_SECRET: "c".repeat(40), CONSENT_ERA: "1", INVITATION_REQUIRED: "true",
  FRIEND_CALLS_ENABLED: "true", LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive" });
const local = (DEPLOY_ENV) => ({ DEPLOY_ENV, DATABASE_URL: NOWHERE, REDIS_URL: "redis://127.0.0.1:9" });
const VALUES = [undefined, "", " ", "off", "chats", "all", "ALL", "All", " all", "all ", "all\n", "\tall", "\"all\"", "'all'", "true", "1", "on", "chats,all", "0", "false", "none", "any", "all #x"];

it("readConfig", () => {
  const table = {};
  for (const env of ["development", "test", "staging", "production"]) for (const value of VALUES) {
    let said;
    try {
      const c = readConfig({ ...(env === "development" || env === "test" ? local(env) : deployed(env)), ...(value !== undefined && { ERASING: value }) });
      said = `${c.ERASING}${c.erasingSettingMissing ? " (missing: refused by index.ts)" : ""}`;
    } catch { said = "refused"; }
    (table[JSON.stringify(value) ?? "unsaid"] ??= {})[env] = said;
  }
  console.log(JSON.stringify(table, null, 1));
  const on = Object.entries(table).filter(([, row]) => Object.values(row).some((v) => v.startsWith("all"))).map(([v]) => v);
  expect(on).toEqual(['"all"']);
});

it("the real start and the command", () => {
  const out = [];
  for (const env of ["development", "production"]) for (const value of [undefined, "", "All", "all ", "off", "all"]) {
    const run = (file, args) => {
      const r = spawnSync(process.execPath, ["--import", "tsx", file, ...args], { cwd: BACKEND, encoding: "utf8", timeout: 60_000,
        env: { PATH: process.env.PATH, ...(env === "development" ? local(env) : deployed(env)), LIVEKIT_WEBHOOK_PORT: "3917", PORT: "3918", ...(value !== undefined && { ERASING: value }) } });
      return [r.status, r.stdout.trim(), r.stderr.trim()].join("|");
    };
    out.push(`${env} ${JSON.stringify(value)}: start ${run("src/index.ts", [])}  check ${run("src/safety/erase/main.ts", ["check"])}`);
  }
  console.log(out.join("\n"));
});
