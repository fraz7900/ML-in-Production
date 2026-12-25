// T-041 S6d2, a measurement (not committed): 50 simulated people, the app with all its loops and its webhook listener on
// the pools of its own sizes, the room service stood in with 100 ms for each call. SLOW=maintenance|foreground makes the
// first connection of that pool take 200 ms for each statement. Usage: tsx data/s6d2/load.mts
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import type { Pool } from "../../projects/yaarian/node_modules/@types/pg/index.js";
import { buildApp, createAppPool, startServer } from "../../projects/yaarian/services/backend/src/app.js";
import { postSigned } from "../../projects/yaarian/services/backend/src/join-fixtures.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { againOn503, callPeople, type Person } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";
import { roomStub } from "../../projects/yaarian/services/backend/src/test-room-media.js";

const RUN_MS = Number(process.env.RUN_MS ?? 90_000);
const SLOW = process.env.SLOW ?? "none";
RateLimiter.prototype.check = async () => {};

const suite = await isolatedDatabase();
const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 3, TALK_REQUEST_TTL_SECONDS: 5, TALK_REQUESTS_PER_DAY: 100_000,
  TALK_REQUESTS_PER_PERSON_PER_DAY: 100_000, TALK_REQUEST_RETENTION_HOURS: 0, CALL_OCCUPANCY_ENABLED: true,
  LIVEKIT_WEBHOOK_ENABLED: true, LIVEKIT_WEBHOOK_PORT: 0 };
const url = config.DATABASE_URL;
const pools = {
  foreground: createAppPool(url, config.DB_FOREGROUND_POOL_SIZE, "s6d2_foreground"),
  maintenance: createAppPool(url, config.DB_MAINTENANCE_POOL_SIZE, "s6d2_maintenance"),
  delivery: createAppPool(url, config.DB_DELIVERY_POOL_SIZE, "s6d2_delivery"),
  preAuth: createAppPool(url, config.DB_PRE_AUTH_POOL_SIZE, "s6d2_preauth"),
};

// For each pool: connections in use, requests in line, the longest wait for a connection, checkouts that failed.
let slowNow = false;
const stats: Record<string, { max: number; used: number; waiting: number; wait: number; failed: number; slowed: number }> = {};
function watch(name: string, pool: Pool) {
  const s = stats[name] = { max: 0, used: 0, waiting: 0, wait: 0, failed: 0, slowed: 0 };
  pool.on("acquire", () => { s.max = Math.max(s.max, ++s.used); });
  pool.on("release", () => { s.used--; });
  const connect = pool.connect.bind(pool) as (cb?: (...args: unknown[]) => void) => Promise<unknown>;
  (pool as unknown as { connect: unknown }).connect = (cb?: (...args: unknown[]) => void) => {
    const started = performance.now();
    const done = (error: unknown) => { s.wait = Math.max(s.wait, performance.now() - started); if (error) s.failed++; };
    const queued = () => { s.waiting = Math.max(s.waiting, pool.waitingCount); };
    if (cb) {
      connect((...args) => { done(args[0]); cb(...args); });
      queued();
      return undefined;
    }
    const result = connect().then((client) => { done(undefined); return client; }, (error) => { done(error); throw error; });
    queued();
    return result;
  };
  if (SLOW !== name) return;
  pool.once("connect", (client) => {
    const query = client.query.bind(client) as (...args: unknown[]) => unknown;
    (client as unknown as { query: unknown }).query = (...args: unknown[]) => {
      // Not while the server starts: its migrations on a slow connection pass Fastify's 10 s for a plugin.
      if (!slowNow) return query(...args);
      s.slowed++;
      if (typeof args.at(-1) === "function") { setTimeout(() => query(...args), 200); return undefined; }
      return sleep(200).then(() => query(...args));
    };
  });
}
for (const [name, pool] of Object.entries(pools)) watch(name, pool);

const stub = roomStub();
const media = Object.fromEntries(Object.entries(stub.media).map(([name, call]) => [name, async (...args: unknown[]) => {
  await sleep(100);
  if (name === "participants") return [{ identity: "a", sid: "PA_a" }, { identity: "b", sid: "PA_b" }];
  return (call as (...rest: unknown[]) => unknown)(...args);
}])) as typeof stub.media;

const logged = new Map<string, number>();
const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
const app = buildApp({ config, pools, redisPrefix: suite.redisPrefix, media, maintenance: true,
  push: { standard: async () => undefined, voip: async () => undefined }, log: (line) => {
    const entry = JSON.parse(line) as { error?: string; msg?: string; route?: string };
    if (!entry.route && (entry.error ?? entry.msg)) bump(logged, (entry.error ?? entry.msg)!);
  } });
const port = await startServer(app, 0);
slowNow = true;
const webhook = app.webhookAddress()!.port;
// The people, their sockets and the measurement's own queries use a pool that is not measured.
const people = callPeople(app, suite.pool);
const sql = (text: string, args: unknown[] = []) => suite.pool.query(text, args);

const replies = new Map<string, number>();
const failures = new Map<string, number>();
let longest = { ms: 0, what: "" };
let frames = 0;
async function send(label: string, ask: () => PromiseLike<{ statusCode: number; json<T>(): T }>) {
  const started = performance.now();
  const reply = await ask();
  const ms = performance.now() - started;
  if (ms > longest.ms) longest = { ms, what: label };
  bump(replies, `${label} ${reply.statusCode}${reply.statusCode < 300 ? "" : ` ${reply.json<{ error?: string }>().error}`}`);
  if (reply.statusCode >= 500) bump(failures, `${label} ${reply.statusCode}`);
  return reply;
}

const sockets = new Map<string, WebSocket>();
async function ready(person: Person) {
  await sql("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = $1", [person.accountId]);
  const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", person.sessionToken]);
  socket.addEventListener("message", () => { frames++; });
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  sockets.set(person.accountId, socket);
  return person;
}

const joins: Array<{ ms: number; outcome: string }> = [];
async function join(callId: string, who: Person) {
  const given = await send("token", () => people.send("POST", `/v1/calls/${callId}/token`, who));
  if (given.statusCode !== 200) return;
  const claims = given.json<{ token: string }>().token.split(".")[1]!;
  const identity = (JSON.parse(Buffer.from(claims, "base64url").toString()) as { sub: string }).sub;
  const id = `EV_${randomUUID()}`;
  const started = performance.now();
  const posted = await postSigned(webhook, { id, event: "participant_joined", createdAt: Math.floor(Date.now() / 1000),
    room: { name: callId, sid: `RM_${callId}` }, participant: { identity, sid: `PA_${randomUUID()}` } });
  if (posted.status >= 500) bump(failures, `webhook ${posted.status}`);
  for (;;) {
    const row = (await sql(`SELECT i.state, i.work, c.state AS call FROM livekit_inbox i, calls c WHERE i.event_id = $1 AND c.id = $2`,
      [id, callId])).rows[0];
    const ms = performance.now() - started;
    // `remove` while the call is still live is a person who should have stayed.
    if (row && (row.state === "done" || row.work === "remove")) {
      const refused = row.work === "remove";
      joins.push({ ms, outcome: !refused ? "allowed" : row.call === "accepted" ? "REMOVED_FROM_LIVE_CALL" : "refused_call_over" });
      return;
    }
    if (ms > 12_000) { joins.push({ ms, outcome: "UNDECIDED" }); return; }
    await sleep(100);
  }
}

await sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
const everyone: Person[] = [];
for (let i = 0; i < 50; i++) everyone.push(await ready(await people.person()));
const crowds = [everyone.slice(0, 11), everyone.slice(11, 22)];
const friends: Array<{ a: Person; b: Person; friendshipId: string }> = [];
for (let i = 22; i < 38; i += 2) {
  const [a, b] = [everyone[i]!, everyone[i + 1]!];
  friends.push({ a, b, friendshipId: await people.enabled(a, b) });
}
const spare = everyone.slice(38);
const live = new Map<string, [Person, Person]>();
const counts = new Map<string, number>();
for (const s of Object.values(stats)) Object.assign(s, { max: s.used, waiting: 0, wait: 0 });
const end = Date.now() + RUN_MS;
const running = () => Date.now() < end;

async function talk(callId: string, two: [Person, Person]) {
  live.set(callId, two);
  await Promise.all(two.map((who) => join(callId, who)));
  await sleep(1_000 + Math.random() * 3_000);
  live.delete(callId);
  await send("hang-up", () => people.action(two[0], callId, "end"));
}

// Ten people ask the same person at once; that person says yes to one and "not now" to some; the rest run out.
async function crowd(members: Person[]) {
  while (running()) {
    const [target, ...askers] = members as [Person, ...Person[]];
    const asked = await Promise.all(askers.map((who) => send("ask", () => people.send("POST", "/v1/talk-requests", who,
      { kind: "practice", language: "en", promptId: "practice_short", to: target.accountId,
        idempotencyKey: randomUUID() }))));
    const shown = (await sql("SELECT id, requester FROM talk_requests WHERE recipient = $1 AND status = 'pending' AND NOT held ORDER BY random()",
      [target.accountId])).rows as Array<{ id: string; requester: string }>;
    bump(counts, asked.some((reply) => reply.statusCode === 201) ? "rounds_with_requests" : "rounds_without");
    const answer = (id: string, action: string) => send(action === "accept" ? "yes" : "not now", () =>
      people.send("POST", `/v1/talk-requests/${id}/actions`, target, { requestId: id, action }));
    const [first, ...rest] = shown;
    if (first) {
      const [reply] = await Promise.all([answer(first.id, "accept"), ...rest.slice(0, 3).map((r) => answer(r.id, "decline"))]);
      if (reply.statusCode === 200) {
        bump(counts, "practice_calls");
        const asker = askers.find((who) => who.accountId === first.requester);
        if (asker) await talk(reply.json<{ id: string }>().id, [target, asker]);
      }
    }
    await sleep(500);
  }
}

async function ring({ a, b, friendshipId }: (typeof friends)[number]) {
  await sleep(Math.random() * 3_000);
  while (running()) {
    const rung = await send("ring", () => people.send("POST", "/v1/calls", a, { friendshipId }));
    if (rung.statusCode === 201 || rung.statusCode === 200) {
      const { id } = rung.json<{ id: string }>();
      if (Math.random() < 0.7) {
        const accepted = await send("accept ring", () => people.action(b, id, "accept"));
        if (accepted.statusCode === 200) { bump(counts, "friend_calls"); await talk(id, [a, b]); }
      } else {
        bump(counts, "rings_left_to_run_out");
        await sleep(4_000);
      }
    }
    await sleep(1_000);
  }
}

// The operator restricts somebody who is in a practice call, and takes it back later: the must-end loop ends the call.
async function staff() {
  while (running()) {
    await sleep(3_000);
    const target = [...live.values()][0]?.[1];
    if (!target) continue;
    await sql("INSERT INTO call_kind_restrictions (account_id, kind) VALUES ($1, 'practice') ON CONFLICT DO NOTHING", [target.accountId]);
    bump(counts, "restrictions");
    await sleep(4_000);
    await sql("DELETE FROM call_kind_restrictions WHERE account_id = $1", [target.accountId]);
  }
}

// An account is closed and a new one made on its phone.
async function closings() {
  let next = 0;
  while (running()) {
    await sleep(2_000);
    const at = next++ % spare.length;
    const register = await people.closing(spare[at]!);
    const reply = await send("closing", () => againOn503(register));
    if (reply.statusCode !== 201) continue;
    bump(counts, "closings");
    sockets.get(spare[at]!.accountId)?.close();
    spare[at] = await ready(reply.json<Person>());
  }
}

try {
  await Promise.all([...crowds.map(crowd), ...friends.map(ring), staff(), closings()]);
  await sleep(6_000);
  const ms = joins.map((one) => one.ms).sort((a, b) => a - b);
  const outcomes = new Map<string, number>();
  for (const one of joins) bump(outcomes, one.outcome);
  const left = (await sql(`SELECT (SELECT count(*)::int FROM livekit_inbox WHERE state = 'pending') AS inbox_pending,
    (SELECT count(*)::int FROM room_cleanup) AS cleanups_pending,
    (SELECT count(*)::int FROM calls WHERE state IN ('ringing','accepted')) AS calls_live,
    (SELECT count(*)::int FROM talk_requests) AS requests_kept`)).rows[0];
  process.stdout.write(`RESULT slow=${SLOW} run_ms=${RUN_MS}\n${JSON.stringify({ pools: Object.fromEntries(Object.entries(stats).map(([name, s]) =>
    [name, { size: pools[name as keyof typeof pools].options.max, highest: s.max, inLine: s.waiting, longestWaitMs: Math.round(s.wait),
      checkoutsFailed: s.failed, ...(name === SLOW ? { slowedStatements: s.slowed } : {}) }])),
    requests: Object.fromEntries(replies), failures: Object.fromEntries(failures), longest: { ms: Math.round(longest.ms), what: longest.what },
    joins: { total: joins.length, ...Object.fromEntries(outcomes), medianMs: Math.round(ms[Math.floor(ms.length / 2)] ?? 0),
      p95Ms: Math.round(ms[Math.floor(ms.length * 0.95)] ?? 0), longestMs: Math.round(ms.at(-1) ?? 0) },
    did: Object.fromEntries(counts), frames, logged: Object.fromEntries(logged), left }, null, 1)}\n`);
} finally {
  for (const socket of sockets.values()) socket.close();
  await app.close();
  await Promise.all(Object.values(pools).map((pool) => pool.end()));
  await suite.close();
}
