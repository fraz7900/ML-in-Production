// A friend call's and a practice call's whole life over the wire against an image, with ids, times and tokens replaced, so
// that two runs can be compared line by line. node life.mjs <name> <image tag> <port> <redis number> <friend calls true|false>
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const [name, tag, portText, redisNumber, friendCalls] = process.argv.slice(2);
const port = Number(portText);
const require = createRequire(new URL("../../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Client } = require("pg");
const { Redis } = require("ioredis");
const { AccessToken, RoomServiceClient } = await import(require.resolve("livekit-server-sdk").replace(/index\.cjs$/, "index.js"));
const DB = `yaarian_j2opus_${name}`;
const at = (db) => `postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/${db}`; // pragma: allowlist secret
const REDIS_URL = `redis://127.0.0.1:6379/${redisNumber}`;
const livekit = new RoomServiceClient("http://127.0.0.1:7880", "devkey", "secret"); // pragma: allowlist secret

const known = new Map();
const plain = (value) => JSON.stringify(value ?? null)
  .replace(/"token":"[^"]+"/g, "\"token\":\"JWT\"").replace(/evt_[A-Za-z0-9_-]+/g, "EVT").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME")
  .replace(/\b(?:acct|fr|freq|fshp|call|treq|msg|room|cp|m)_[A-Za-z0-9_-]{8,}/g, (id) => {
    if (!known.has(id)) known.set(id, `${id.split("_")[0]}#${known.size}`);
    return known.get(id);
  }).replace(/\bp_[g-pa-f]{16}\b/g, "HANDLE").replace(/RM_\w+/g, "SID");
const row = (...parts) => console.log(parts.map((part) => typeof part === "string" ? part : plain(part)).join(" | "));

const admin = new Client({ connectionString: at("postgres") });
await admin.connect();
await admin.query(`CREATE DATABASE "${DB}"`);
const redis = new Redis(REDIS_URL);
if ((await redis.dbsize()) !== 0) throw new Error("that Redis number is in use");
const db = new Client({ connectionString: at(DB) });
const env = { DEPLOY_ENV: "development", DATABASE_URL: at(DB), REDIS_URL, PORT: String(port), LIVEKIT_WEBHOOK_PORT: String(port + 1),
  LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_URL: "ws://127.0.0.1:7880", CALL_RING_TIMEOUT_SECONDS: "4", WARMUP_MIN_MESSAGES_EACH: "1",
  WARMUP_MIN_AGE_HOURS: "0", FRIEND_CALLS_ENABLED: friendCalls };
const box = `yaarian-j2r-${name}`;
const child = spawn("docker", ["run", "--rm", "--pull", "never", "--name", box, "--network", "host", "--read-only", "--cap-drop", "ALL",
  "--security-opt", "no-new-privileges", "--memory", "512m", ...Object.keys(env).flatMap((key) => ["--env", key]), `yaarian-backend:${tag}`],
{ env: { ...process.env, ...env } });
let log = "";
child.stdout.on("data", (data) => { log += data; });
child.stderr.on("data", (data) => { log += data; });

const send = async (method, path, as, body) => {
  const reply = await fetch(`http://127.0.0.1:${port}${path}`, { method, signal: AbortSignal.timeout(20_000),
    headers: { ...(as && { authorization: `Bearer ${as.sessionToken}` }), ...(body && { "content-type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }) });
  const text = await reply.text();
  return { status: reply.status, body: text ? JSON.parse(text) : null };
};
const clear = async () => { const keys = await redis.keys("*:limit:*"); if (keys.length) await redis.del(...keys); };
const sockets = [];
const heard = [];
async function person(label) {
  const { body } = await send("POST", "/v1/accounts", undefined, { installId: randomUUID(), clientVersion: "0.1.0",
    handle: `p_${randomBytes(8).toString("hex").replace(/\d/g, (digit) => "ghijklmnop"[digit])}`, declaredAdult: true, acceptedTermsVersion: "2026-12-17" });
  await send("PUT", "/v1/me/profile", body, { interests: [], languages: ["en"] });
  const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", body.sessionToken]);
  await new Promise((resolve) => socket.addEventListener("open", resolve));
  socket.addEventListener("message", (event) => heard.push(`${label} ${plain(JSON.parse(event.data))}`));
  sockets.push(socket);
  return body;
}
const say = async (title, work) => {
  heard.length = 0;
  const reply = await work();
  row(title, reply);
  return reply;
};
const events = async (ms = 500) => { await delay(ms); for (const line of [...heard].sort()) row("    heard", line); heard.length = 0; };
const stored = async (id) => row("    stored", (await db.query(`SELECT kind, state, end_kind, accepted_at IS NOT NULL AS accepted, ended_at IS NOT NULL AS ended,
  room_ready_at IS NOT NULL AS room, (SELECT count(*)::int FROM room_cleanup WHERE call_id = calls.id) AS cleanups FROM calls WHERE id = $1`, [id])).rows,
"rooms at LiveKit", (await livekit.listRooms([id])).length);
async function friends(consent = true) {
  await clear();
  const a = await person("caller"); const b = await person("callee");
  const asked = await send("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "new_here" });
  await send("POST", `/v1/friend-requests/${asked.body.id}/actions`, b, { requestId: asked.body.id, action: "accept" });
  const id = (await send("GET", "/v1/friendships", a)).body.items[0].id;
  for (const who of [a, b]) await send("POST", `/v1/friendships/${id}/messages`, who, { friendshipId: id, text: "x" });
  if (consent) for (const who of [a, b]) await send("PUT", `/v1/friendships/${id}/call-consent`, who, { friendshipId: id, enabled: true });
  await delay(400);
  heard.length = 0;
  plain([a.accountId, b.accountId, id]);
  return { a, b, id };
}
const nothing = "call_AAAAAAAAAAAAAAAAAAAAAA";
const ring = async ({ a, id }) => {
  const call = (await say("ring", () => send("POST", "/v1/calls", a, { friendshipId: id }))).body.id ?? nothing;
  await events(300); // its event goes out behind the reply, and is dropped if the call has gone on by then
  return call;
};
const act = (who, call, action) => say(action, () => send("POST", `/v1/calls/${call}/actions`, who, { callId: call, action }));
const token = (who, call, title) => say(`token ${title}`, () => send("POST", `/v1/calls/${call}/token`, who));
async function webhook(call, identity, participantSid) {
  const sid = (await livekit.listRooms([call]))[0]?.sid ?? "RM_none";
  const body = JSON.stringify({ id: `EV_${randomUUID()}`, event: "participant_joined", createdAt: Math.floor(Date.now() / 1000),
    room: { name: call, sid }, participant: { identity, sid: participantSid } });
  const jwt = new AccessToken("devkey", "secret", { ttl: 60 }); // pragma: allowlist secret
  jwt.sha256 = createHash("sha256").update(body).digest("base64");
  const reply = await fetch(`http://127.0.0.1:${port + 1}/internal/livekit`, { method: "POST", body,
    headers: { "content-type": "application/webhook+json", authorization: await jwt.toJwt() } });
  row("join told by LiveKit", reply.status, "work left", (await db.query("SELECT work, count(*)::int FROM livekit_inbox GROUP BY 1")).rows);
}

try {
  await db.connect();
  for (const from = Date.now(); ; await delay(100)) {
    if (child.exitCode !== null || Date.now() - from > 30_000) throw new Error(`no start: ${log}`);
    if (await fetch(`http://127.0.0.1:${port}/readyz`).then((reply) => reply.ok, () => false)) break;
  }
  row("# decline");
  let pair = await friends();
  let call = await ring(pair); await events();
  await say("read by callee", () => send("GET", `/v1/calls/${call}`, pair.b));
  await act(pair.b, call, "decline"); await events(); await stored(call);
  row("# cancel, and the wrong person's words");
  call = await ring(pair);
  await act(pair.a, call, "accept"); await act(pair.b, call, "cancel");
  await act(pair.a, call, "cancel"); await events(); await stored(call);
  row("# no answer");
  call = await ring(pair); await events(5_500); await stored(call);
  row("# accepted, joined, ended");
  call = await ring(pair); await token(pair.a, call, "before the yes");
  await act(pair.b, call, "accept"); await act(pair.b, call, "accept"); await events(); await stored(call);
  await token(pair.a, call, "caller"); await token(pair.b, call, "callee");
  const identities = (await db.query("SELECT identity FROM call_participants WHERE call_id = $1", [call])).rows;
  if (identities[0]) { await webhook(call, identities[0].identity, "PA_one"); await webhook(call, "somebody", "PA_two"); }
  await ring(pair);
  await act(pair.a, call, "end"); await act(pair.b, call, "end"); await token(pair.b, call, "after the end"); await events(); await stored(call);
  row("# consent withdrawn during the call");
  call = await ring(pair); await act(pair.b, call, "accept");
  await say("consent off", () => send("PUT", `/v1/friendships/${pair.id}/call-consent`, pair.b, { friendshipId: pair.id, enabled: false }));
  await events(1_500); await stored(call); await token(pair.a, call, "caller"); await ring(pair);
  row("# blocked while it rings, and during the call");
  for (const accepted of [false, true]) {
    pair = await friends(); call = await ring(pair);
    if (accepted) await act(pair.b, call, "accept");
    await say("block", () => send("POST", "/v1/blocks", pair.b, { accountId: pair.a.accountId })); await events(1_000); await stored(call);
    await ring(pair);
  }
  row("# account deleted during the call");
  pair = await friends(); call = await ring(pair); await act(pair.b, call, "accept");
  await say("delete", () => send("DELETE", "/v1/account", pair.b)); await events(1_000); await stored(call); await act(pair.a, call, "end");
  row("# suspended by hand during the call");
  pair = await friends(); call = await ring(pair); await act(pair.b, call, "accept");
  await db.query("UPDATE accounts SET status = 'suspended', status_reason = 'rules', suspended_until = NULL WHERE id = $1", [pair.b.accountId])
    .catch((error) => row("suspend", error.message));
  await events(4_500); await stored(call);
  row("# no consent, one consent");
  pair = await friends(false); await ring(pair);
  await say("consent of one", () => send("PUT", `/v1/friendships/${pair.id}/call-consent`, pair.a, { friendshipId: pair.id, enabled: true })); await ring(pair); await events();
  await say("consent of both", () => send("PUT", `/v1/friendships/${pair.id}/call-consent`, pair.b, { friendshipId: pair.id, enabled: true })); await events();
  row("# practice, its switch on");
  await db.query("UPDATE accounts SET email_confirmed_at = now()");
  await db.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  await clear();
  const ask = () => say("ask", () => send("POST", "/v1/talk-requests", pair.a, { to: pair.b.accountId, idempotencyKey: randomUUID(), kind: "practice", promptId: "practice_short", language: "en" }));
  let request = (await ask()).body.id; await events();
  const talk = (action) => say(`talk ${action}`, () => send("POST", `/v1/talk-requests/${request}/actions`, pair.b, { requestId: request, action }));
  call = (await talk("accept")).body.id ?? nothing; await events(); await talk("accept"); await act(pair.b, call, "accept");
  await token(pair.a, call, "caller"); await token(pair.b, call, "callee"); await delay(4_000); await stored(call);
  await ring(pair); await act(pair.b, call, "end"); await events(); await stored(call);
  row("# practice switched off during a call");
  request = (await ask()).body.id; call = (await talk("accept")).body.id ?? nothing;
  await db.query("UPDATE call_kind_switches SET enabled = false WHERE kind = 'practice'");
  await events(4_500); await stored(call); await ask();
  row("# all calls stored", (await db.query("SELECT kind, state, end_kind, count(*)::int FROM calls GROUP BY 1,2,3 ORDER BY 1,2,3")).rows,
    "still live", (await db.query("SELECT count(*)::int FROM calls WHERE state IN ('ringing','accepted')")).rows,
    "clean-ups", (await db.query("SELECT count(*)::int FROM room_cleanup")).rows);
} finally {
  for (const socket of sockets) socket.close();
  spawnSync("docker", ["stop", "--time", "60", box], { stdio: "ignore", timeout: 70_000 });
  const words = log.trim().split("\n").map((line) => { try { const { error, commit, msg, route, status } = JSON.parse(line); return commit ? "commit" : route ? `${route} ${status} ${error ?? ""}` : error ?? msg ?? "?"; } catch { return line; } });
  row("# log words", Object.fromEntries([...new Set(words)].sort().filter((word) => !/ 20\d /.test(word)).map((word) => [word, words.filter((one) => one === word).length])));
  await db.end();
  await redis.flushdb(); // this number was empty before the run
  await redis.quit();
  await admin.query(`DROP DATABASE "${DB}"`);
  await admin.end();
}
