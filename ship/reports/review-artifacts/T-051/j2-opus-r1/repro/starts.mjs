// Starts of the image with the README's own block: filled, as it stands, one setting less, wrong ones; what stdout and stderr say.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const require = createRequire(new URL("../../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Client } = require("pg");
const { Redis } = require("ioredis");
const DB = "yaarian_j2opus_starts";
const at = (db) => `postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/${db}`; // pragma: allowlist secret
const row = (...parts) => console.log(parts.map((part) => typeof part === "string" ? part : JSON.stringify(part)).join(" | "));
const readme = readFileSync(new URL("../../../projects/yaarian/services/backend/README.md", import.meta.url), "utf8");
const block = Object.fromEntries(/```env\n([\s\S]*?)```/.exec(readme)[1].trim().split("\n").map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
const filled = { ...block, DATABASE_URL: at(DB), REDIS_URL: "redis://127.0.0.1:6379/15", DISCOVERY_CURSOR_SECRET: randomBytes(24).toString("hex"),
  LIVEKIT_API_KEY: "word", LIVEKIT_API_SECRET: randomBytes(24).toString("hex") };
const admin = new Client({ connectionString: at("postgres") });
await admin.connect();
await admin.query(`CREATE DATABASE "${DB}"`);
const redis = new Redis("redis://127.0.0.1:6379/15");
if ((await redis.dbsize()) !== 0) throw new Error("that Redis number is in use");
let next = 18450;
const envDir = new URL("../logs/", import.meta.url).pathname;

async function start(title, change = {}, { base = filled, stay = false, ports = true } = {}) {
  const port = next; next += 2;
  const env = Object.fromEntries(Object.entries({ ...base, ...(ports && { PORT: String(port), LIVEKIT_WEBHOOK_PORT: String(port + 1) }), ...change }).filter(([, value]) => value !== undefined));
  const box = `yaarian-j2r-start-${port}`;
  const file = `${envDir}start-${port}.env`;
  writeFileSync(file, Object.entries(env).map(([key, value]) => `${key}=${value}\n`).join(""));
  const from = Date.now();
  const child = spawn("docker", ["run", "--rm", "--pull", "never", "--name", box, "--network", "host", "--read-only", "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges", "--memory", "512m", "--env-file", file, "yaarian-backend:first-test-2"]);
  const said = { out: "", err: "" };
  child.stdout.on("data", (data) => { said.out += data; });
  child.stderr.on("data", (data) => { said.err += data; });
  const exit = new Promise((resolve) => child.on("exit", (code) => resolve(code)));
  let ended; void exit.then((code) => { ended = code; });
  while (ended === undefined && Date.now() - from < 25_000) {
    if (await fetch(`http://127.0.0.1:${env.PORT ?? 3000}/readyz`, { signal: AbortSignal.timeout(1_000) }).then((reply) => reply.ok, () => false)) break;
    await delay(100);
  }
  const up = ended === undefined;
  const ms = Date.now() - from;
  if (stay && up) return { port, said, box, exit };
  let stopMs;
  if (up) { const stopping = Date.now(); spawnSync("docker", ["stop", "--time", "60", box], { stdio: "ignore", timeout: 70_000 }); stopMs = Date.now() - stopping; }
  row(title, up ? `up, stopped in ${stopMs} ms` : "no start", { exit: await exit, ms }, "stdout", said.out.trim().slice(0, 300), "stderr", said.err.trim().slice(0, 300));
  return undefined;
}
const taken = async (port) => { const server = createServer(); await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve)); return server; };

try {
  // The first alone: it migrates the database.
  await start("the block, filled");
  const [one, two] = [await taken(18550), await taken(18551)];
  const jobs = [
    () => start("the block as it stands", {}, { base: block }),
    () => start("as it stands, but the database filled in", { DATABASE_URL: at(DB) }, { base: block }),
    () => start("as it stands, database and cursor secret filled in", { DATABASE_URL: at(DB), DISCOVERY_CURSOR_SECRET: filled.DISCOVERY_CURSOR_SECRET }, { base: block }),
    ...Object.keys(block).map((name) => () => start(`without ${name}`, { [name]: undefined })),
    () => start("Redis not there", { REDIS_URL: "redis://127.0.0.1:1" }),
    () => start("database not there", { DATABASE_URL: "postgresql://a:b@127.0.0.1:1/c" }), // pragma: allowlist secret
    () => start("database password wrong", { DATABASE_URL: at(DB).replace("yaarian_dev_only", "wrong") }),
    () => start("no such database", { DATABASE_URL: at("yaarian_j2opus_none") }),
    () => start("PORT taken", { PORT: "18550" }),
    () => start("LIVEKIT_WEBHOOK_PORT taken", { LIVEKIT_WEBHOOK_PORT: "18551" }),
    () => start("CONSENT_ERA=0", { CONSENT_ERA: "0" }),
    () => start("FRIEND_CALLS_ENABLED=TRUE", { FRIEND_CALLS_ENABLED: "TRUE" }),
    () => start("FRIEND_CALLS_ENABLED empty", { FRIEND_CALLS_ENABLED: "" }),
    () => start("a commit that is none", { YAARIAN_COMMIT: "a secret" }),
    () => start("neither invitation nor friend-calls setting", { INVITATION_REQUIRED: undefined, FRIEND_CALLS_ENABLED: undefined }),
  ];
  if (process.argv[2] === "rest") jobs.splice(0, jobs.length, () => start("PORT taken", { PORT: "18550" }), () => start("LIVEKIT_WEBHOOK_PORT taken", { LIVEKIT_WEBHOOK_PORT: "18551" }));
  // Four at a time.
  await Promise.all([0, 1, 2, 3].map(async () => { for (let job; (job = jobs.shift());) await job(); }));
  one.close(); two.close();
  const db = new Client({ connectionString: at(DB) });
  await db.connect();
  row("era stored", (await db.query("SELECT * FROM consent_era").catch((error) => ({ rows: error.message }))).rows);
  await db.end();
  await start("CONSENT_ERA=2, by mistake", { CONSENT_ERA: "2" });
  await start("CONSENT_ERA=1 again", { CONSENT_ERA: "1" });
} finally {
  await redis.flushdb(); // this number was empty before the run
  await redis.quit();
  await admin.query(`DROP DATABASE "${DB}"`);
  await admin.end();
}
