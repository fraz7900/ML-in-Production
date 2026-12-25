// F-T-052-162: how long "End" waits after the other person deleted the account, while LiveKit is well, silent or slow.
// node --import tsx, from projects/yaarian. The runner's own database (yaarian_e2e_...), a proxy in front of LiveKit.
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

const root = new URL("../../../projects/yaarian/", import.meta.url);
const { withBackend, isolatedStorage } = await import(new URL("scripts/e2e-backend.ts", root).href);
const require = createRequire(new URL("package.json", root));
const { Client } = require("pg");
const { Redis } = require("ioredis");
const row = (...parts) => console.log(parts.map((part) => typeof part === "string" ? part : JSON.stringify(part)).join(" | "));

const plainOnly = process.argv[2] === "plain"; // only the twelve at once, with nobody deleted
let mode = 0; // ms before a request goes on; Infinity: never answered
let asked = 0;
const proxy = http.createServer((request, response) => {
  asked += 1;
  if (mode === Infinity) return;
  setTimeout(() => {
    const on = http.request({ host: "127.0.0.1", port: 7880, method: request.method, path: request.url, headers: request.headers },
      (reply) => { response.writeHead(reply.statusCode, reply.headers); reply.pipe(response); });
    on.on("error", () => response.destroy());
    request.pipe(on);
  }, mode);
});
proxy.listen(0, "127.0.0.1");
await once(proxy, "listening");

let base; let name;
const send = async (method, path, { as, body } = {}) => {
  const reply = await fetch(new URL(path, base), { method, signal: AbortSignal.timeout(40_000),
    headers: { ...(as && { authorization: `Bearer ${as.sessionToken}` }), ...(body && { "content-type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }) });
  const text = await reply.text();
  return { status: reply.status, body: text ? JSON.parse(text) : null };
};
const must = (reply, what) => { if (reply.status >= 300) throw new Error(`${what}: ${reply.status} ${JSON.stringify(reply.body)}`); return reply.body; };
const timed = async (work) => { const from = performance.now(); const reply = await work(); return { status: reply.status, ms: Math.round(performance.now() - from) }; };

await withBackend(async (url) => {
  base = url;
  const storage = isolatedStorage(name);
  const redis = new Redis(storage.REDIS_URL);
  const db = new Client({ connectionString: storage.DATABASE_URL });
  await db.connect();
  const clear = async () => { const keys = await redis.keys(`${name}:limit:*`); if (keys.length) await redis.del(...keys); };
  const letters = () => `p_${randomBytes(8).toString("hex").replace(/\d/g, (digit) => "ghijklmnop"[digit])}`;
  async function pair() {
    await clear();
    const [a, b] = await Promise.all([0, 1].map(async () => must(await send("POST", "/v1/accounts", { body: { installId: randomUUID(),
      clientVersion: "0.1.0", handle: letters(), declaredAdult: true, acceptedTermsVersion: "2026-12-17" } }), "register")));
    for (const who of [a, b]) must(await send("PUT", "/v1/me/profile", { as: who, body: { interests: [], languages: ["en"] } }), "profile");
    const request = must(await send("POST", "/v1/friend-requests", { as: a, body: { to: b.accountId, introPromptId: "new_here" } }), "ask");
    must(await send("POST", `/v1/friend-requests/${request.id}/actions`, { as: b, body: { requestId: request.id, action: "accept" } }), "yes");
    const id = must(await send("GET", "/v1/friendships", { as: a }), "friends").items[0].id;
    for (const who of [a, b, a, b]) must(await send("POST", `/v1/friendships/${id}/messages`, { as: who, body: { friendshipId: id, text: "x" } }), "text");
    for (const who of [a, b]) must(await send("PUT", `/v1/friendships/${id}/call-consent`, { as: who, body: { friendshipId: id, enabled: true } }), "consent");
    const call = must(await send("POST", "/v1/calls", { as: a, body: { friendshipId: id } }), "ring");
    const act = (who, action) => send("POST", `/v1/calls/${call.id}/actions`, { as: who, body: { callId: call.id, action } });
    must(await act(b, "accept"), "accept");
    must(await send("POST", `/v1/calls/${call.id}/token`, { as: b }), "token");
    return { a, b, call: call.id, end: () => timed(() => act(b, "end")), gone: () => timed(() => send("DELETE", "/v1/account", { as: a })) };
  }
  const state = async (call) => (await db.query(`SELECT (SELECT state FROM calls WHERE id = $1) AS state,
    (SELECT attempts FROM room_cleanup WHERE call_id = $1) AS attempts`, [call])).rows[0];
  try {
    const bystander = (await pair()).b;
    for (const [word, ms] of [["well", 0], ["1 s late each time", 1_000], ["1.8 s late each time", 1_800], ["silent", Infinity]]) {
      if (plainOnly) break;
      mode = 0;
      const [plain, one, twice] = [await pair(), await pair(), await pair()];
      mode = ms;
      row(`LiveKit ${word}: End with nobody deleted`, await plain.end(), await state(plain.call));
      let from = asked;
      const gone = await one.gone();
      row(`LiveKit ${word}: deletion`, gone, "requests to LiveKit by then", asked - from, await state(one.call));
      from = asked;
      row(`LiveKit ${word}: End after it`, await one.end(), "requests to LiveKit", asked - from, await state(one.call), "asked again", await one.end());
      await twice.gone();
      row(`LiveKit ${word}: two Ends at once`, await Promise.all([twice.end(), twice.end()]), await state(twice.call));
    }
    // Many at once while LiveKit is silent, and somebody else who only reads.
    mode = 0;
    const many = [];
    for (let i = 0; i < 12; i++) many.push(await pair());
    mode = Infinity;
    await clear();
    if (!plainOnly) await Promise.all(many.map((each) => each.gone()));
    let going = true; let most = 0; const reads = [];
    const watch = (async () => { while (going) {
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = $1 AND state = 'idle in transaction'`, [name]);
      most = Math.max(most, rows[0].n);
      await delay(50);
    } })();
    const reading = (async () => { while (going) { reads.push(await timed(() => send("GET", "/v1/friendships", { as: bystander }))); await delay(100); } })();
    const ends = await Promise.all(many.map((each) => each.end()));
    going = false;
    await Promise.all([watch, reading]);
    row(plainOnly ? "12 ordinary Ends at once, LiveKit silent" : "12 Ends at once, LiveKit silent", ends.map(({ status, ms }) => [status, ms]));
    row("most connections held in a transaction", most, "somebody else's reads: number, slowest ms, by status", reads.length,
      Math.max(...reads.map(({ ms }) => ms)), reads.reduce((all, { status }) => ({ ...all, [status]: (all[status] ?? 0) + 1 }), {}));
    mode = 0;
    const from = performance.now();
    while (performance.now() - from < 45_000 && (await db.query("SELECT count(*)::int AS n FROM room_cleanup")).rows[0].n > 0) await delay(250);
    row("LiveKit well again: clean-ups left", (await db.query("SELECT count(*)::int AS n FROM room_cleanup")).rows[0].n, "after ms", Math.round(performance.now() - from));
  } finally {
    await db.end();
    await redis.quit();
  }
}, { liveKitUrl: `ws://127.0.0.1:${proxy.address().port}`, callRingTimeoutSeconds: "30", onDatabasePlanned: (planned) => { name = planned; } });
proxy.closeAllConnections();
proxy.close();
