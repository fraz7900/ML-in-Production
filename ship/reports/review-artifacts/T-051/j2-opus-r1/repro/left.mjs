// What is left from before the switch: the image with friend calls on makes rings, calls, rooms and tokens; the same image on
// the same database is started again with friend calls off. Real LiveKit of the compose stack, real joins (rtc-node).
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const require = createRequire(new URL("../../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Client } = require("pg");
const { Redis } = require("ioredis");
const { AccessToken, RoomServiceClient } = await import(require.resolve("livekit-server-sdk").replace(/index\.cjs$/, "index.js"));
const { Room, RoomEvent, dispose } = createRequire(new URL("../../../projects/yaarian/package.json", import.meta.url))("@livekit/rtc-node");
const DB = "yaarian_j2opus_left"; const port = 18441;
const at = (db) => `postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/${db}`; // pragma: allowlist secret
const REDIS_URL = "redis://127.0.0.1:6379/14";
const livekit = new RoomServiceClient("http://127.0.0.1:7880", "devkey", "secret"); // pragma: allowlist secret
const row = (...parts) => console.log(parts.map((part) => typeof part === "string" ? part : JSON.stringify(part)).join(" | "));
const admin = new Client({ connectionString: at("postgres") });
await admin.connect();
await admin.query(`CREATE DATABASE "${DB}"`);
const redis = new Redis(REDIS_URL);
if ((await redis.dbsize()) !== 0) throw new Error("that Redis number is in use");
const db = new Client({ connectionString: at(DB) });
const running = new Set();
async function start(name, friendCalls) {
  const env = { DEPLOY_ENV: "development", DATABASE_URL: at(DB), REDIS_URL, PORT: String(port), LIVEKIT_WEBHOOK_PORT: String(port + 1),
    LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_URL: "ws://127.0.0.1:7880", CALL_RING_TIMEOUT_SECONDS: "120", WARMUP_MIN_MESSAGES_EACH: "1",
    WARMUP_MIN_AGE_HOURS: "0", FRIEND_CALLS_ENABLED: friendCalls };
  const box = `yaarian-j2r-${name}`;
  const child = spawn("docker", ["run", "--rm", "--pull", "never", "--name", box, "--network", "host", "--read-only", "--cap-drop", "ALL",
    "--security-opt", "no-new-privileges", "--memory", "512m", ...Object.keys(env).flatMap((key) => ["--env", key]), "yaarian-backend:first-test-2"],
  { env: { ...process.env, ...env } });
  running.add(box);
  const it = { log: "", exit: new Promise((resolve) => child.on("exit", resolve)) };
  child.stdout.on("data", (data) => { it.log += data; });
  child.stderr.on("data", (data) => { it.log += data; });
  it.stop = async () => { spawnSync("docker", ["stop", "--time", "60", box], { stdio: "ignore", timeout: 70_000 }); running.delete(box); return it.exit; };
  for (const from = Date.now(); ; await delay(10)) {
    if (child.exitCode !== null || Date.now() - from > 30_000) throw new Error(`no start: ${it.log}`);
    if (await fetch(`http://127.0.0.1:${port}/health`).then((reply) => reply.ok, () => false)) break;
  }
  return it;
}
const send = async (method, path, as, body) => {
  const from = performance.now();
  const reply = await fetch(`http://127.0.0.1:${port}${path}`, { method, signal: AbortSignal.timeout(20_000),
    headers: { ...(as && { authorization: `Bearer ${as.sessionToken}` }), ...(body && { "content-type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }) });
  const text = await reply.text();
  return { status: reply.status, body: text ? JSON.parse(text) : null, ms: performance.now() - from };
};
const word = (reply) => `${reply.status} ${reply.body?.error ?? reply.body?.state ?? ""}`.trim();
const clear = async () => { const keys = await redis.keys("*:limit:*"); if (keys.length) await redis.del(...keys); };
async function person() {
  const { body } = await send("POST", "/v1/accounts", undefined, { installId: randomUUID(), clientVersion: "0.1.0",
    handle: `p_${randomBytes(8).toString("hex").replace(/\d/g, (digit) => "ghijklmnop"[digit])}`, declaredAdult: true, acceptedTermsVersion: "2026-12-17" });
  await send("PUT", "/v1/me/profile", body, { interests: [], languages: ["en"] });
  return body;
}
async function friends() {
  await clear();
  const [a, b] = await Promise.all([person(), person()]);
  const asked = await send("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "new_here" });
  await send("POST", `/v1/friend-requests/${asked.body.id}/actions`, b, { requestId: asked.body.id, action: "accept" });
  const id = (await send("GET", "/v1/friendships", a)).body.items[0].id;
  for (const who of [a, b]) await send("POST", `/v1/friendships/${id}/messages`, who, { friendshipId: id, text: "x" });
  for (const who of [a, b]) await send("PUT", `/v1/friendships/${id}/call-consent`, who, { friendshipId: id, enabled: true });
  return { a, b, id };
}
const act = (who, call, action) => send("POST", `/v1/calls/${call}/actions`, who, { callId: call, action });
async function called(accept) {
  const pair = await friends();
  const reply = await send("POST", "/v1/calls", pair.a, { friendshipId: pair.id });
  if (reply.status !== 201) throw new Error(`ring: ${word(reply)}`);
  const call = reply.body.id;
  if (!accept) return { ...pair, call };
  const yes = await act(pair.b, call, "accept");
  const token = await send("POST", `/v1/calls/${call}/token`, pair.b);
  if (yes.status !== 200 || token.status !== 200) throw new Error(`accept: ${word(yes)} ${word(token)}`);
  return { ...pair, call, token: token.body.token };
}
const states = async (calls) => Object.fromEntries(await Promise.all(Object.entries(calls).map(async ([name, { call }]) => {
  const { rows: [one] } = await db.query("SELECT state, end_kind, room_ready_at IS NOT NULL AS room FROM calls WHERE id = $1", [call]);
  return [name, `${one.state}${one.end_kind ? ` ${one.end_kind}` : ""}, room at LiveKit ${(await livekit.listRooms([call])).length}`];
})));
async function told(call, participant) {
  const [{ sid }] = await livekit.listRooms([call]);
  const body = JSON.stringify({ id: `EV_${randomUUID()}`, event: "participant_joined", createdAt: Math.floor(Date.now() / 1000),
    room: { name: call, sid }, participant: { identity: participant.identity, sid: participant.sid } });
  const jwt = new AccessToken("devkey", "secret", { ttl: 60 }); // pragma: allowlist secret
  jwt.sha256 = createHash("sha256").update(body).digest("base64");
  return (await fetch(`http://127.0.0.1:${port + 1}/internal/livekit`, { method: "POST", body,
    headers: { "content-type": "application/webhook+json", authorization: await jwt.toJwt() } })).status;
}
const join = async (token) => {
  const room = new Room();
  const box = { room, out: undefined };
  room.on(RoomEvent.Disconnected, () => { box.out = Date.now(); });
  try { await Promise.race([room.connect("ws://127.0.0.1:7880", token, { autoSubscribe: true, dynacast: false }), delay(5_000).then(() => { throw new Error("no answer"); })]); box.in = true; } catch { box.in = false; }
  return box;
};

const rooms = [];
try {
  await db.connect();
  const on = await start("on", "true");
  await db.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  const calls = {};
  for (const name of ["ringing", "ringing2", "ringing3"]) calls[name] = await called(false);
  for (const name of ["roomless", "blocked", "deleted", "ended", "held", "joined"]) calls[name] = await called(true);
  const practice = await friends();
  await db.query("UPDATE accounts SET email_confirmed_at = now()");
  const request = (await send("POST", "/v1/talk-requests", practice.a, { to: practice.b.accountId, idempotencyKey: randomUUID(), kind: "practice", promptId: "practice_short", language: "en" })).body;
  practice.call = (await send("POST", `/v1/talk-requests/${request.id}/actions`, practice.b, { requestId: request.id, action: "accept" })).body.id;
  const free = await friends();
  const joined = await join(calls.joined.token); rooms.push(joined);
  row("joined before the switch", joined.in);
  // One accepted call whose room was never made.
  await livekit.deleteRoom(calls.roomless.call);
  await db.query("UPDATE calls SET room_ready_at = NULL, room_retry_at = clock_timestamp() WHERE id = $1", [calls.roomless.call]);
  // The loop must not be there first: these rows are held while the requests go out.
  await on.stop();
  row("before", await states({ ...calls, practice }));
  await clear();

  const off = await start("off", "false");
  const up = Date.now();
  const heard = [];
  for (const [name, who] of [["callee of the ring", calls.ringing.b], ["callee of the free pair", free.b], ["callee of the joined call", calls.joined.b]]) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", who.sessionToken]);
    socket.addEventListener("message", (event) => { const { type, reason } = JSON.parse(event.data); heard.push(`${name}: ${type} ${reason ?? ""} after ${Date.now() - up} ms`); });
  }
  const late = join(calls.held.token);
  const first = await Promise.all([
    act(calls.ringing.b, calls.ringing.call, "accept"), act(calls.roomless.b, calls.roomless.call, "accept"),
    send("POST", `/v1/calls/${calls.held.call}/token`, calls.held.b), send("POST", "/v1/calls", free.a, { friendshipId: free.id }),
    act(calls.ringing2.b, calls.ringing2.call, "decline"), act(calls.ringing3.a, calls.ringing3.call, "cancel"), act(calls.ended.a, calls.ended.call, "end"),
    send("POST", "/v1/blocks", calls.blocked.b, { accountId: calls.blocked.a.accountId }), send("DELETE", "/v1/account", calls.deleted.b)]);
  row("asked by ms after the start", Date.now() - up, ["accept a ring", "accept again, no room", "token", "new call", "decline", "cancel", "end", "block", "delete account"]
    .map((name, i) => `${name}: ${word(first[i])}`));
  const held = await late; rooms.push(held);
  row("the old token joins the old room, not yet closed", held.in);
  if (held.in) row("LiveKit tells of it", await told(calls.held.call, held.room.localParticipant).catch((error) => error.name));
  await delay(500);
  row("half a second later", { ms: Date.now() - up, connected: held.out === undefined });
  await delay(5_000 - Math.min(5_000, Date.now() - up));
  row("5 s after the start", await states({ ...calls, practice }));
  row("the joined one was cut off after ms", joined.out ? joined.out - up : "never", "the late one", held.out ? held.out - up : "never");
  const again = await join(calls.held.token); rooms.push(again);
  row("the old token once more", again.in);
  row("clean-ups left", (await db.query("SELECT count(*)::int FROM room_cleanup")).rows[0].count, "rooms being made", (await db.query("SELECT count(*)::int FROM room_provisioning")).rows[0].count);
  row("practice call: token", word(await send("POST", `/v1/calls/${practice.call}/token`, practice.b)), "end", word(await act(practice.a, practice.call, "end")));
  row("heard", heard);

  // The refusal for each kind of id: the words, and the time in ms (median, 90 of 100).
  const stranger = await friends();
  const away = await friends(); await send("POST", "/v1/blocks", away.b, { accountId: away.a.accountId });
  const out = await friends(); await db.query("UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [out.b.accountId]);
  const gone = await friends(); await send("DELETE", "/v1/account", gone.b);
  const kinds = { friend: [free.a, free.id], "of others": [free.a, stranger.id], "blocked by": [away.a, away.id], "friend suspended": [out.a, out.id],
    "friend deleted": [gone.a, gone.id], "no such id": [free.a, `${free.id.slice(0, -4)}AAAA`] };
  const times = Object.fromEntries(Object.keys(kinds).map((name) => [name, []])); const words = {};
  for (let i = 0; i < 60; i++) {
    if (i % 3 === 0) await clear();
    for (const [name, [by, id]] of Object.entries(kinds).sort(() => Math.random() - 0.5)) {
      if (by === free.a) await clear();
      const reply = await send("POST", "/v1/calls", by, { friendshipId: id });
      times[name].push(reply.ms); words[`${name}: ${reply.status} ${JSON.stringify(reply.body)}`] = (words[`${name}: ${reply.status} ${JSON.stringify(reply.body)}`] ?? 0) + 1;
    }
  }
  row("the refusal", words);
  row("its time in ms", Object.fromEntries(Object.entries(times).map(([name, all]) => { all.sort((x, y) => x - y); return [name, [all[30].toFixed(1), all[54].toFixed(1)]]; })));
  await off.stop();

  const back = await start("back", "true");
  await clear();
  row("switched on again: a new call", word(await send("POST", "/v1/calls", free.a, { friendshipId: free.id })),
    "the pair of the ring", word(await send("POST", "/v1/calls", calls.ringing.a, { friendshipId: calls.ringing.id })), "states", await states(calls));
  await back.stop();
  row("lines without a route", (on.log + off.log + back.log).split("\n").filter((line) => line && !line.includes("\"route\"")).map((line) => line.slice(0, 120)));
} finally {
  for (const { room } of rooms) await room.disconnect().catch(() => undefined);
  await dispose();
  for (const box of running) spawnSync("docker", ["stop", "--time", "60", box], { stdio: "ignore", timeout: 70_000 });
  await db.end();
  await redis.flushdb(); // this number was empty before the run
  await redis.quit();
  await admin.query(`DROP DATABASE "${DB}"`);
  await admin.end();
}
process.exit(0);
