// Question 5 (F-T-051-283, 391, 281, 371): what a start refuses, and what it must not. Run with tsx from projects/yaarian.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

import { readConfig } from "../../../projects/yaarian/services/backend/src/config.ts";

const yaarian = new URL("../../../projects/yaarian/", import.meta.url).pathname;
const readme = readFileSync(`${yaarian}services/backend/README.md`, "utf8");
const printed = Object.fromEntries(readme.split("```env\n")[1]!.split("```")[0]!.trim().split("\n").map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
const long = "k".repeat(40);
const filled: Record<string, string> = { ...printed, DATABASE_URL: "postgresql://a:b@127.0.0.1:5432/c", DISCOVERY_CURSOR_SECRET: long, LIVEKIT_API_KEY: "word", LIVEKIT_API_SECRET: long };
const judge = (env: Record<string, string | undefined>) => {
  try {
    const config = readConfig(env as NodeJS.ProcessEnv);
    if (config.invitationSettingMissing) return "invitation_setting_required";
    if (config.friendCallsSettingMissing) return "friend_calls_setting_required";
    if (config.friendCallsWithoutLiveKit) return "friend_calls_need_livekit";
    return "starts";
  } catch (error) { return `refused ${(error as { issues?: Array<{ path: string[] }> }).issues?.map((one) => one.path.join(".")).join() ?? String(error).slice(0, 60)}`; }
};
const say = (title: string, env: Record<string, string | undefined>) => console.log(`${title} | ${judge(env)}`);
say("as printed", printed);
say("filled in", filled);
for (const name of Object.keys(printed)) if (printed[name]!.includes("<")) say(`only ${name} left as printed`, { ...filled, [name]: printed[name] });
for (const name of Object.keys(printed)) say(`${name} left out`, { ...filled, [name]: undefined });
console.log("--- secrets with < or >");
for (const value of ["<", ">", "a<b", "<a", "a>", "<>", "< >", " <x> ", "<a>b", "a<b>", "<a><b>", `"<any word>"`, "'<any word>'"]) say(`LIVEKIT_API_KEY=${JSON.stringify(value)}`, { ...filled, LIVEKIT_API_KEY: value });
for (const value of [`"${printed.DISCOVERY_CURSOR_SECRET}"`, `'${printed.DISCOVERY_CURSOR_SECRET}'`, `${printed.DISCOVERY_CURSOR_SECRET} # comment`, `<${long}`, `${long}>`, `<${long}>`, `<${long}>\n`, "<random, 32\ncharacters or more, please>"]) {
  say(`both secrets=${JSON.stringify(value)}`, { ...filled, DISCOVERY_CURSOR_SECRET: value, LIVEKIT_API_SECRET: value });
}
let hit = 0;
for (let index = 0; index < 200_000; index += 1) if (/^\s*<.*>\s*$/.test(randomBytes(32).toString("base64"))) hit += 1;
console.log(`random base64 secrets refused: ${hit} of 200000`);
console.log("--- hosts, with friend calls on");
for (const url of ["wss://livekit.example.invalid", "wss://LIVEKIT.EXAMPLE.INVALID", "WSS://livekit.example.Invalid:7443", "wss://livekit.example.invalid.", "wss://invalid", "wss://livekit.invalid.example.com", "wss://invalid.example.com", "wss://notinvalid", "wss://live.notinvalid.com", "wss://project.livekit.cloud", "wss://PROJECT.livekit.cloud:443", "wss://192.0.2.10", "wss://192.0.2.10:7880", "wss://[2001:db8::1]", "ws://livekit.example.com", "wss://livekit.example.test", "wss://localhost"]) {
  console.log(`${url} | calls on: ${judge({ ...filled, FRIEND_CALLS_ENABLED: "true", LIVEKIT_URL: url })} | calls off: ${judge({ ...filled, LIVEKIT_URL: url })} | production, on: ${judge({ ...filled, DEPLOY_ENV: "production", FRIEND_CALLS_ENABLED: "true", LIVEKIT_URL: url })}`);
}
say("development, calls on, .invalid", { DEPLOY_ENV: "development", FRIEND_CALLS_ENABLED: "true", LIVEKIT_URL: "wss://livekit.example.invalid" });
say("development, nothing said", { DEPLOY_ENV: "development" });
say("development, <word> key", { DEPLOY_ENV: "development", LIVEKIT_API_KEY: "<any word>" });
console.log("--- pools (10+3+6+3 and one for readiness, 10 in reserve)");
for (const max of ["100", "33", "32", "31"]) say(`DB_MAX_CONNECTIONS=${max}`, { ...filled, DB_MAX_CONNECTIONS: max });
console.log("--- the real start");
const start = (title: string, env: Record<string, string | undefined>) => {
  const got = spawnSync(process.execPath, ["--import", "tsx", "services/backend/src/index.ts"], { cwd: yaarian, encoding: "utf8", timeout: 25_000,
    env: { PATH: process.env.PATH, PORT: "0", LIVEKIT_WEBHOOK_PORT: "39411", ...env } as NodeJS.ProcessEnv });
  console.log(`${title} | exit ${got.status} ${got.signal ?? ""} | ${got.stderr.trim().slice(0, 120)} | ${got.stdout.trim().slice(0, 160).replaceAll("\n", " ")}`);
};
start("as printed", printed);
start("calls on, .invalid", { ...filled, FRIEND_CALLS_ENABLED: "true" });
start("calls unsaid", { ...filled, FRIEND_CALLS_ENABLED: undefined });
start("invitation unsaid", { ...filled, INVITATION_REQUIRED: undefined });
const base = readConfig({ DEPLOY_ENV: "development" }).DATABASE_URL;
start("Redis gone", { ...filled, DATABASE_URL: base.replace(/\/[^/]*$/, "/yaarian_j3opus_test"), REDIS_URL: "redis://127.0.0.1:1" });
