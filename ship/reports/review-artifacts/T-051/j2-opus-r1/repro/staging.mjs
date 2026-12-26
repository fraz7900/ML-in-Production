// The image as it would run for the first test: main's server fills a database, the image upgrades it beside that server,
// then a tester's whole path with staging settings. Own database and Redis number; the containers end with the run.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const require = createRequire(new URL("../../../projects/yaarian/package.json", import.meta.url));
const { Client } = require("pg");
const { Redis } = require("ioredis");
const DB = "yaarian_j2opus_stage";
const at = (name) => `postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/${name}`; // pragma: allowlist secret
const REDIS_URL = "redis://127.0.0.1:6379/11";
const row = (...parts) => console.log(parts.map((part) => typeof part === "string" ? part : JSON.stringify(part)).join(" | "));

function run(name, image, env) {
  const child = spawn("docker", ["run", "--rm", "--pull", "never", "--name", name, "--network", "host", "--read-only",
    "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--memory", "512m",
    ...Object.keys(env).flatMap((key) => ["--env", key]), image], { env: { ...process.env, ...env } });
  const box = { out: "", child, exit: new Promise((resolve) => child.on("exit", (code) => resolve(code))) };
  child.stdout.on("data", (data) => { box.out += data; });
  child.stderr.on("data", (data) => { box.out += data; });
  box.stop = async () => {
    const from = Date.now();
    spawnSync("docker", ["stop", "--time", "60", name], { stdio: "ignore", timeout: 70_000 });
    return { code: await box.exit, ms: Date.now() - from };
  };
  return box;
}
const inImage = (name, code, ...args) => spawnSync("docker", ["exec", name, "node", "--input-type=module", "-e", code, ...args],
  { encoding: "utf8", timeout: 20_000 });

const api = (port) => async (method, path, { as, body, headers } = {}) => {
  const reply = await fetch(`http://127.0.0.1:${port}${path}`, { method, signal: AbortSignal.timeout(15_000),
    headers: { ...(as && { authorization: `Bearer ${as.sessionToken}` }), "client-version": "0.1.0", ...(body && { "content-type": "application/json" }), ...headers },
    ...(body && { body: JSON.stringify(body) }) });
  const text = await reply.text();
  return { status: reply.status, body: text ? JSON.parse(text) : null, headers: reply.headers };
};
const word = (reply) => reply.body?.error ? `${reply.status} ${reply.body.error}` : `${reply.status}`;
const handle = () => `p_${randomBytes(8).toString("hex").replace(/\d/g, (digit) => "ghijklmnop"[digit])}`;
const form = (installId = randomUUID()) => ({ installId, clientVersion: "0.1.0", handle: handle(), declaredAdult: true, acceptedTermsVersion: "2026-12-17" });
async function ready(port, box, path) {
  const from = Date.now();
  while (Date.now() - from < 30_000) {
    if (box.child.exitCode !== null) throw new Error(`ended: ${box.out}`);
    const ok = await fetch(`http://127.0.0.1:${port}${path}`).then((reply) => reply.ok, () => false);
    if (ok) return Date.now() - from;
    await delay(50);
  }
  throw new Error(`not ready: ${box.out}`);
}
async function befriend(send, a, b) {
  const asked = await send("POST", "/v1/friend-requests", { as: a, body: { to: b.accountId, introPromptId: "new_here" } });
  const yes = await send("POST", `/v1/friend-requests/${asked.body.id}/actions`, { as: b, body: { requestId: asked.body.id, action: "accept" } });
  const { items } = (await send("GET", "/v1/friendships", { as: a })).body;
  return { words: [word(asked), word(yes)], id: items.at(-1)?.id };
}
const chat = (send, who, id, text) => send("POST", `/v1/friendships/${id}/messages`, { as: who, body: { friendshipId: id, text } });

const admin = new Client({ connectionString: at("postgres") });
await admin.connect();
await admin.query(`CREATE DATABASE "${DB}"`);
const redis = new Redis(REDIS_URL);
const clearLimits = async () => { const keys = await redis.keys("*:limit:*"); if (keys.length) await redis.del(...keys); };
const boxes = [];
const db = new Client({ connectionString: at(DB) });
try {
  await db.connect();
  // 1. main's server on an empty database, filled.
  const old = run("yaarian-j2r-main", "yaarian-backend:first-test", { DEPLOY_ENV: "development", DATABASE_URL: at(DB), REDIS_URL, PORT: "18431" });
  boxes.push(old);
  row("main's server up after ms", await ready(18431, old, "/readyz"));
  const o = api(18431);
  const people = [];
  for (let i = 0; i < 4; i++) {
    const installId = randomUUID();
    const made = await o("POST", "/v1/accounts", { body: form(installId) });
    people.push({ ...made.body, installId });
    await o("PUT", "/v1/me/profile", { as: made.body, body: { interests: [], languages: ["en"] } });
  }
  const oldPair = await befriend(o, people[0], people[1]);
  await chat(o, people[0], oldPair.id, "written on main");
  await o("POST", "/v1/friend-requests", { as: people[2], body: { to: people[0].accountId, introPromptId: "new_here" } });
  await o("POST", "/v1/blocks", { as: people[3], body: { accountId: people[2].accountId } });
  await o("POST", "/v1/reports", { as: people[3], body: { targetAccountId: people[2].accountId, context: "profile", category: "other", text: "x" } });
  row("migrations by main", (await db.query("SELECT count(*)::int, max(filename) FROM schema_migrations")).rows[0]);

  // 2. the image upgrades it while main's server goes on serving.
  const beside = {};
  let going = true;
  const load = (async () => {
    while (going) {
      const reply = await o("GET", "/v1/friendships", { as: people[0] }).catch((error) => ({ status: error.name }));
      beside[reply.status] = (beside[reply.status] ?? 0) + 1;
      await delay(10);
    }
  })();
  const staging = { DEPLOY_ENV: "staging", DATABASE_URL: at(DB), REDIS_URL, PORT: "18432", LIVEKIT_WEBHOOK_PORT: "18433",
    LIVEKIT_URL: "wss://livekit.example.invalid", LIVEKIT_API_KEY: "j1r", LIVEKIT_API_SECRET: "x".repeat(32), // pragma: allowlist secret
    DISCOVERY_CURSOR_SECRET: "y".repeat(32), CONSENT_ERA: "1", LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive", // pragma: allowlist secret
    INVITATION_REQUIRED: "true", FRIEND_CALLS_ENABLED: "false", MIN_CLIENT_VERSION: "0.1.0" };
  const stage = run("yaarian-j2r-stage", "yaarian-backend:first-test-2", staging);
  boxes.push(stage);
  row("image ready after ms, upgrading beside main", await ready(18432, stage, "/readyz"));
  await delay(500);
  going = false;
  await load;
  row("main's server during and after the upgrade", beside);
  row("migrations by the image", (await db.query("SELECT count(*)::int, max(filename) FROM schema_migrations")).rows[0]);
  row("main's server still: message", word(await chat(o, people[1], oldPair.id, "main, after the upgrade")));
  row("stop of main's server", await old.stop());

  const s = api(18432);
  row("old people on the image: friends, messages, requests", ...await Promise.all([
    s("GET", "/v1/friendships", { as: people[0] }), s("GET", `/v1/friendships/${oldPair.id}/messages`, { as: people[0] }),
    s("GET", "/v1/friend-requests", { as: people[0] })]).then((all) => all.map((reply) => [reply.status, reply.body.items.length])));

  // 3. the tester's path.
  await clearLimits();
  row("register without a code", word(await s("POST", "/v1/accounts", { body: form() })));
  const makeCode = `import { createAppPool } from "./dist/app.js"; import { createInvitation } from "./dist/auth/invitations.js";
    const pool = createAppPool(process.env.DATABASE_URL, 1); console.log(await createInvitation(pool, 86400)); await pool.end();`;
  const code = () => { const made = inImage("yaarian-j2r-stage", makeCode); return made.stdout.trim() || `FAILED ${made.stderr}`; };
  const register = async (installId = randomUUID(), more = {}) => {
    await clearLimits();
    const reply = await s("POST", "/v1/accounts", { body: form(installId), headers: { "Invitation-Code": code(), ...more } });
    return { ...reply.body, installId, reply };
  };
  const [ann, ben, cat, dan] = [await register(), await register(), await register(), await register()];
  row("register with a code", ...[ann, ben, cat, dan].map(({ reply }) => word(reply)));
  for (const who of [ann, ben, cat, dan]) await s("PUT", "/v1/me/profile", { as: who, body: { interests: [], languages: ["en"] } });
  const found = await s("GET", "/v1/discovery?languages=en&limit=20", { as: ann });
  row("discovery", word(found), found.body.items?.length ?? Object.keys(found.body));
  const heard = { ben: [], dan: [] };
  const sockets = [["ben", ben], ["dan", dan]].map(([name, who]) => {
    const socket = new WebSocket("ws://127.0.0.1:18432/v1/events", ["yaarian.v1", who.sessionToken]);
    socket.addEventListener("message", (event) => heard[name].push(JSON.parse(event.data).type));
    socket.addEventListener("close", (event) => heard[name].push(`closed ${event.code}`));
    return socket;
  });
  await delay(300);
  const pair = await befriend(s, ann, ben);
  const other = await befriend(s, dan, ann);
  row("friends", pair.words, other.words);
  row("chat", word(await chat(s, ann, pair.id, "hello")), word(await chat(s, ben, pair.id, "hello")));

  // Calls and practice, over the wire, with nothing switched on.
  for (let i = 0; i < 5; i++) { await chat(s, ann, pair.id, `a${i}`); await chat(s, ben, pair.id, `b${i}`); }
  row("practice state", (await s("GET", "/v1/me/practice", { as: ann })).body);
  row("ask for practice", word(await s("POST", "/v1/talk-requests", { as: ann, body: { to: ben.accountId, idempotencyKey: randomUUID(),
    kind: "practice", promptId: "practice_short", language: "en" } })));
  row("practice switch in the database", (await db.query("SELECT * FROM call_kind_switches")).rows);
  row("consent of both", ...await Promise.all([ann, ben].map(async (who) => word(await s("PUT", `/v1/friendships/${pair.id}/call-consent`,
    { as: who, body: { friendshipId: pair.id, enabled: true } })))));
  const ring = await s("POST", "/v1/calls", { as: ann, body: { friendshipId: pair.id } });
  row("a friend call by a changed app", word(ring), ring.body?.state ?? null);
  if (ring.body?.id) {
    const act = (who, action) => s("POST", `/v1/calls/${ring.body.id}/actions`, { as: who, body: { callId: ring.body.id, action } });
    const timed = async (work) => { const from = Date.now(); const reply = await work(); return [word(reply), `${Date.now() - from} ms`]; };
    row("accept, token, end with a LiveKit that has no address", await timed(() => act(ben, "accept")),
      await timed(() => s("POST", `/v1/calls/${ring.body.id}/token`, { as: ben })), await timed(() => act(ben, "end")));
  }

  row("report, block", word(await s("POST", "/v1/reports", { as: ben, body: { targetAccountId: ann.accountId, context: "chat", category: "other" } })),
    word(await s("POST", "/v1/blocks", { as: ben, body: { accountId: ann.accountId } })),
    "then a message", word(await chat(s, ann, pair.id, "after")));

  // Signed out, and anew on the same phone.
  row("sign out", word(await s("DELETE", "/v1/session", { as: cat })), "then", word(await s("GET", "/v1/me/profile", { as: cat })));
  const asked = await register(cat.installId);
  const named = asked.reply.headers.get("Existing-Account");
  row("anew on the phone", word(asked.reply), named ? "asks about the old account" : "no question");
  const again = await register(cat.installId, { "Close-Account": named ?? "" });
  row("anew, the old one named", word(again.reply));

  // Suspended by the staff function, run in the image as an operator would.
  const suspend = `import { createAppPool } from "./dist/app.js"; import { Delivery } from "./dist/delivery.js"; import { suspend } from "./dist/staff/decide.js";
    const pool = createAppPool(process.env.DATABASE_URL, 1);
    console.log(JSON.stringify(await suspend({ pool, delivery: new Delivery(undefined) }, "s1", process.argv[1], { reason: "rules", until: "until_lifted" })));
    await pool.end();`;
  const inside = inImage("yaarian-j2r-stage", suspend, dan.accountId);
  row("staff suspend in the image", inside.stdout.trim() || inside.stderr.match(/Cannot find module '[^']+'/)?.[0] || inside.stderr);
  const root = new URL("../../../projects/yaarian/", import.meta.url).pathname;
  row("staff suspend from the source", spawnSync(process.execPath, ["--import", "tsx", "services/backend/src/staff/test-decide-command.ts", dan.accountId],
    { cwd: root, encoding: "utf8", timeout: 20_000, env: { ...process.env, DECIDE_DATABASE_URL: at(DB) } }).stdout.trim());
  await delay(500);
  row("suspended", word(await s("GET", "/v1/friendships", { as: dan })), (await s("GET", "/v1/account/status", { as: dan })).body);
  row("suspended, same phone with a code", word((await register(dan.installId)).reply));
  row("suspended deletes", word(await s("DELETE", "/v1/account", { as: dan })), "same phone after", word((await register(dan.installId)).reply));
  const gone = await s("DELETE", "/v1/account", { as: ann });
  const repeat = await s("DELETE", "/v1/account", { as: ann });
  row("delete, asked twice", word(gone), gone.body, word(repeat), repeat.body);
  row("deleted, same phone without and with a code", word(await s("POST", "/v1/accounts", { body: form(ann.installId) })), word((await register(ann.installId)).reply));
  row("events heard", heard);
  for (const socket of sockets) socket.close();
  row("over HTTP: readyz, staff-like paths", word(await s("GET", "/readyz")), word(await s("GET", "/v1/staff")), word(await s("POST", "/v1/invitations", { body: {} })));
  row("reports kept", (await db.query("SELECT count(*)::int FROM reports")).rows[0]);

  // Settings that are missing or wrong.
  row("connections of the image", (await db.query("SELECT application_name, count(*)::int FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid() GROUP BY 1", [DB])).rows);
  row("stop of the image", await stage.stop());
  const codes = stage.out.trim().split("\n").map((line) => { try { const { error, code, msg } = JSON.parse(line); return error ?? code ?? msg ?? "?"; } catch { return line; } });
  row("log lines by word", codes.reduce((all, key) => ({ ...all, [key]: (all[key] ?? 0) + 1 }), {}));
  for (const [name, change] of [["INVITATION_REQUIRED unsaid", { INVITATION_REQUIRED: undefined }], ["FRIEND_CALLS_ENABLED unsaid", { FRIEND_CALLS_ENABLED: undefined }], ["MIN_CLIENT_VERSION=1", { MIN_CLIENT_VERSION: "1" }],
    ["LIVEKIT_URL unsaid", { LIVEKIT_URL: undefined }], ["CONSENT_ERA unsaid", { CONSENT_ERA: undefined }]]) {
    const env = Object.fromEntries(Object.entries({ ...staging, ...change }).filter(([, value]) => value !== undefined));
    const bad = run("yaarian-j2r-bad", "yaarian-backend:first-test-2", env);
    boxes.push(bad);
    row(`start with ${name}`, { exit: await Promise.race([bad.exit, delay(8_000, "still running")]) }, bad.out.trim());
  }
  const lines = stage.out.split("\n");
  const secrets = [ann, ben, cat, dan].flatMap((who) => [who.accountId, who.handle, who.sessionToken, who.installId]);
  row("log lines that hold an id, a handle, a key or an install id", lines.filter((line) => secrets.some((secret) => line.includes(secret))).length, "of", lines.length);
} finally {
  for (const box of boxes) if (box.child.exitCode === null) await box.stop();
  await db.end();
  const keys = await redis.keys("*");
  if (keys.length) await redis.del(...keys); // number 11 was empty before the run (checked by hand)
  await redis.quit();
  await admin.query(`DROP DATABASE "${DB}"`);
  await admin.end();
}
