// Faults that only a started program shows: the start's words, and check:image. Run from projects/yaarian; all at once.
import { spawn } from "node:child_process";
const here = new URL(".", import.meta.url).pathname;
const yaarian = new URL("../../../projects/yaarian/", import.meta.url).pathname;
const run = (fault, args, env) => new Promise((resolve) => {
  const child = spawn(process.execPath, ["--import", "tsx", "--import", `${here}child-hook.mjs`, ...args], { cwd: yaarian, env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env, CHILD_FAULT: fault } });
  let out = "", err = "";
  child.stdout.on("data", (data) => { out += data; });
  child.stderr.on("data", (data) => { err += data; });
  const timer = setTimeout(() => child.kill("SIGKILL"), 40_000);
  child.on("exit", (code) => { clearTimeout(timer); resolve({ code, out, err }); });
});
const long = "k".repeat(40);
const staging = { DEPLOY_ENV: "staging", DATABASE_URL: "postgresql://127.0.0.1:1/x", REDIS_URL: "redis://127.0.0.1:1", DISCOVERY_CURSOR_SECRET: long, CONSENT_ERA: "1",
  INVITATION_REQUIRED: "true", LIVEKIT_URL: "wss://livekit.example.invalid", LIVEKIT_API_KEY: "word", LIVEKIT_API_SECRET: long, LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive", PORT: "0" };
const index = ["services/backend/src/index.ts"];
const words = async (fault, calls) => {
  const { code, err } = await run(fault, index, { ...staging, FRIEND_CALLS_ENABLED: calls });
  return `start, calls ${calls}, ${fault} | exit ${code} | ${err.trim().replaceAll("\n", " ; ")}`;
};
const image = async (fault, folder, commit) => {
  const { code, err } = await run(fault, ["scripts/check-image.ts", ...(folder ? ["stand-in:1"] : [])],
    { PATH: `${here}../standin:${process.env.PATH}`, STANDIN_CASE: folder ?? "", STANDIN_COMMIT: commit ?? "" });
  return `check:image, ${folder ?? "its own rules"}, ${fault} | exit ${code} | ${err.match(/APPLIED[^\n]*/)?.[0] ?? "-"} ; ${err.match(/AssertionError[^\n]*/)?.[0] ?? "no refusal"}`;
};
const head = process.argv[2];
const test = { DEPLOY_ENV: "test", REDIS_URL: "redis://127.0.0.1:1", DATABASE_URL: process.argv[3], PORT: "0" };
const redis = async (fault) => { const { code, err } = await run(fault, index, test); return `no Redis, ${fault} | exit ${code} | ${err.trim().replaceAll("\n", " ; ")}`; };
const lines = await Promise.all([
  words("none", "true"), words("invalid-host-passes", "true"), words("index-does-not-ask", "true"), words("word-not-in-the-list", "true"),
  words("none", "false"), words("invalid-host-with-calls-off", "false"),
  image("none"), image("names-only"), image("extra-passes"), image("commit-is-the-checkout"),
  image("none", "missing", head), image("image-is-not-compared", "missing", head),
]);
for (const fault of ["none", "redis-word-gone"]) lines.push(await redis(fault));
console.log(lines.join("\n"));
