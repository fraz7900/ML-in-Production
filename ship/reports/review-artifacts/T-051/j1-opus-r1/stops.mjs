// SIGTERM while a deletion, a registration and a staff decision wait for a lock; /readyz while connections are held.
// The branch's own build (services/backend/dist), several servers beside each other on one database of this run.
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import net from "node:net";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const root = new URL("../../../projects/yaarian/", import.meta.url).pathname;
const require = createRequire(`${root}package.json`);
const { Client } = require("pg");
const { Redis } = require("ioredis");
const DB = "yaarian_j1opus_stops";
const at = (name) => `postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/${name}`; // pragma: allowlist secret
const REDIS_URL = "redis://127.0.0.1:6379/11";
const row = (...parts) => console.log(parts.map((part) => typeof part === "string" ? part : JSON.stringify(part)).join(" | "));
const kids = [];

async function server(port) {
  const child = spawn(process.execPath, [`${root}services/backend/dist/index.js`], { cwd: `${root}services/backend`, stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, DEPLOY_ENV: "development", DATABASE_URL: at(DB), REDIS_URL, PORT: String(port) } });
  kids.push(child);
  const box = { child, out: "", port, exit: new Promise((resolve) => child.on("exit", (code, signal) => resolve(code ?? signal))) };
  child.stdout.on("data", (data) => { box.out += data; });
  child.stderr.on("data", (data) => { box.out += data; });
  const from = Date.now();
  while (!await fetch(`http://127.0.0.1:${port}/readyz`).then((reply) => reply.ok, () => false)) {
    if (child.exitCode !== null || Date.now() - from > 20_000) throw new Error(`not up: ${box.out}`);
    await delay(50);
  }
  box.send = async (method, path, { as, body } = {}) => {
    const begun = Date.now();
    try {
      const reply = await fetch(`http://127.0.0.1:${port}${path}`, { method, signal: AbortSignal.timeout(20_000),
        headers: { ...(as && { authorization: `Bearer ${as.sessionToken}` }), ...(body && { "content-type": "application/json" }) },
        ...(body && { body: JSON.stringify(body) }) });
      const text = await reply.text();
      return { status: reply.status, body: text ? JSON.parse(text) : null, ms: Date.now() - begun };
    } catch (error) { return { status: `no answer: ${error.cause?.code ?? error.name}`, ms: Date.now() - begun }; }
  };
  return box;
}
const form = () => ({ installId: randomUUID(), clientVersion: "0.1.0", declaredAdult: true, acceptedTermsVersion: "2026-12-17",
  handle: `p_${randomBytes(8).toString("hex").replace(/\d/g, (digit) => "ghijklmnop"[digit])}` });
const short = ({ status, ms }) => [status, `${ms} ms`];

const admin = new Client({ connectionString: at("postgres") });
await admin.connect();
await admin.query(`CREATE DATABASE "${DB}"`);
const redis = new Redis(REDIS_URL);
if (await redis.dbsize() !== 0) throw new Error("Redis number 11 is not empty");
const db = new Client({ connectionString: at(DB) });
const holder = new Client({ connectionString: at(DB) });
try {
  const first = await server(18441);
  await db.connect();
  await holder.connect();
  const [second, third, fourth, patient] = await Promise.all([server(18443), server(18445), server(18447), server(18449)]);
  const people = [];
  for (let i = 0; i < 6; i++) people.push((await first.send("POST", "/v1/accounts", { body: form() })).body);
  const status = async (id) => (await db.query(`SELECT status, (SELECT count(*)::int FROM account_erasures WHERE account_id = a.id) AS erasures,
    (SELECT count(*)::int FROM sessions WHERE account_id = a.id) AS sessions FROM accounts a WHERE id = $1`, [id])).rows[0];
  const waiting = async (n) => { for (let i = 0; i < 100; i++) {
    const { rows } = await db.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1 AND wait_event_type = 'Lock'", [DB]);
    if (rows[0].n >= n) return rows[0].n;
    await delay(20);
  } return "fewer than asked"; };
  const stop = async (box, signal = "SIGTERM") => { const from = Date.now(); box.child.kill(signal); const code = await box.exit; return [code, `${Date.now() - from} ms`]; };

  // 1. The lock goes after 1.2 s: what was running is answered, written, and the server ends with 0.
  await holder.query("BEGIN; LOCK TABLE accounts IN SHARE ROW EXCLUSIVE MODE");
  const newcomer = form();
  const late = form();
  const decide = spawn(process.execPath, ["--import", "tsx", "services/backend/src/staff/test-decide-command.ts", people[2].accountId],
    { cwd: root, env: { ...process.env, DECIDE_DATABASE_URL: at(DB) } });
  kids.push(decide);
  let said = "";
  decide.stdout.on("data", (data) => { said += data; });
  const decided = new Promise((resolve) => decide.on("exit", (code) => resolve(code)));
  const running = [first.send("DELETE", "/v1/account", { as: people[0] }), second.send("POST", "/v1/accounts", { body: newcomer }),
    third.send("DELETE", "/v1/account", { as: people[1] })];
  row("requests that wait for the lock", await waiting(4));
  const ends = [stop(first), stop(second), stop(third, "SIGKILL")];
  await delay(200);
  row("a new request to a server that is stopping", short(await first.send("GET", "/healthz")));
  await delay(1_000);
  await holder.query("ROLLBACK");
  const [gone, made, cut] = await Promise.all(running);
  const [a, b, c] = await Promise.all(ends);
  row("deletion, SIGTERM meanwhile", short(gone), "exit", a, await status(people[0].accountId));
  row("registration, SIGTERM meanwhile", short(made), "exit", b, "accounts of that name", (await db.query("SELECT count(*)::int AS n FROM accounts WHERE handle = $1", [newcomer.handle])).rows[0].n);
  row("deletion, SIGKILL meanwhile", short(cut), "exit", c, await status(people[1].accountId));
  row("staff decision beside the stops", { exit: await decided }, said.trim(), await status(people[2].accountId));

  // 2. The lock never goes: how long the stop takes then, and /readyz of a server whose ten connections all wait.
  await holder.query("BEGIN; LOCK TABLE accounts IN SHARE ROW EXCLUSIVE MODE");
  const stuck = [fourth.send("DELETE", "/v1/account", { as: people[3] }), fourth.send("POST", "/v1/accounts", { body: late })];
  const full = Array.from({ length: 14 }, () => patient.send("DELETE", "/v1/account", { as: people[4] }));
  await waiting(3);
  const slow = [];
  const end = stop(fourth);
  for (let i = 0; i < 8; i++) { slow.push(short(await patient.send("GET", "/readyz"))); await delay(100); }
  row("/readyz while the foreground connections wait", slow);
  row("a lock that never goes: deletion, registration", ...(await Promise.all(stuck)).map(short), "exit", await end);
  row("the fourteen that asked", (await Promise.all(full)).reduce((all, { status: s }) => ({ ...all, [s]: (all[s] ?? 0) + 1 }), {}));
  await holder.query("ROLLBACK");
  row("nothing half done", await status(people[3].accountId), await status(people[4].accountId));

  // 3. Connections that say nothing or only half a request, then /readyz and a stop.
  const held = Array.from({ length: 400 }, (_, i) => { const socket = net.connect(patient.port, "127.0.0.1"); socket.on("error", () => undefined);
    if (i % 2) socket.write("GET /readyz HTTP/1.1\r\nHost: x\r\n"); return socket; });
  await delay(300);
  row("/readyz beside 400 held connections", short(await patient.send("GET", "/readyz")), "still open", held.filter((socket) => !socket.destroyed).length);
  row("stop beside them: exit", await stop(patient), "still open", held.filter((socket) => !socket.destroyed).length);
  held.forEach((socket) => socket.destroy());
  row("words logged", [first, second, fourth, patient].map((box) => [...new Set(box.out.trim().split("\n").map((line) => { try { const { error, code, msg } = JSON.parse(line); return error ?? code ?? msg; } catch { return line; } }))]));
} finally {
  for (const kid of kids) if (kid.exitCode === null && kid.signalCode === null) kid.kill("SIGKILL");
  await holder.end().catch(() => undefined);
  await db.end().catch(() => undefined);
  const keys = await redis.keys("*");
  if (keys.length) await redis.del(...keys); // number 11 was empty before the run, asked above
  await redis.quit();
  await admin.query(`DROP DATABASE "${DB}" WITH (FORCE)`);
  await admin.end();
}
