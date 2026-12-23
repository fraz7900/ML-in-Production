// REVIEW SCRIPT E4: every path of section 5 at once on one pair and a third person, real code plus the prototype, for about 40 s.
// Counts deadlocks (40P01), other SQL errors, second endings, calls that stay alive although they must end.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { newOpaqueId } from "@yaarian/shared";
import pg from "pg";

import { buildApp } from "./app.js";
import { endLiveCall } from "./calls/end.js";
import { listMustEnd, mustEndPass } from "./calls/must-end.js";
import { expireRingingCalls, reconcileAcceptedCalls, type CallRow } from "./calls/routes.js";
import { one } from "./db.js";
import { change } from "./delivery.js";
import { insertJoin, type World } from "./join-fixtures.js";
import { processInboxEvent } from "./rooms/join-check.js";
import { retryRoomCleanup, type Media } from "./rooms/media.js";
import type { Services } from "./services.js";
import { isolatedDatabase } from "./test-db.js";
import { cancelRequests } from "./friends.js";

const RUN_MS = Number(process.env.RUN_MS ?? 40_000);
const out = (line: string) => process.stdout.write(`${line}\n`);
const errors = new Map<string, number>();
const samples = new Map<string, string>();
type Query = (...args: unknown[]) => unknown;
const proto = pg.Client.prototype as unknown as { query: Query };
const original = proto.query;
proto.query = function patched(this: unknown, ...args: unknown[]) {
  const result = original.apply(this, args);
  if (result instanceof Promise) {
    void result.catch((error: { code?: string; message?: string; detail?: string }) => {
      const code = error.code ?? "no code";
      errors.set(code, (errors.get(code) ?? 0) + 1);
      const text = typeof args[0] === "string" ? args[0] : (args[0] as { text?: string }).text ?? "";
      if (!samples.has(code)) samples.set(code, `${error.message} :: ${text.replace(/\s+/g, " ").slice(0, 100)} :: ${(error.detail ?? "").replace(/\s+/g, " ").slice(0, 300)}`);
    });
  }
  return result;
};

const suite = await isolatedDatabase();
const { pool } = suite;
pool.options.max = 8;
const rooms = new Map<string, { nonce: string; sid: string }>();
const lag = () => sleep(Math.random() * 25);
const media: Media = {
  probe: async (id) => { await lag(); return rooms.get(id) ?? null; }, open: async (id, nonce) => { await lag(); const sid = `RM_${randomUUID()}`; rooms.set(id, { nonce, sid }); return sid; },
  occupied: async () => { await lag(); return true; }, close: async (id) => { await lag(); rooms.delete(id); },
  rooms: async (names) => { await lag(); return names.flatMap((name) => { const r = rooms.get(name); return r ? [{ name, sid: r.sid, metadata: r.nonce }] : []; }); },
  participants: async () => [], remove: async () => undefined,
};
const app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pool, redisPrefix: suite.redisPrefix, media });
const failures = new Map<string, number>();
app.addHook("onError", async (request, _reply, error) => {
  if ((error as { status?: number }).status) return;
  const key = `${request.routeOptions.url} ${error.name} ${error.message.slice(0, 120)} ${(error.stack ?? "").split("\\n")[1]?.trim().slice(-70)}`;
  failures.set(key, (failures.get(key) ?? 0) + 1);
});
await app.ready();
// Positive control: the detector must see a deliberate deadlock between two transactions.
{
  const [x, y] = [await pool.connect(), await pool.connect()];
  await x.query("BEGIN"); await y.query("BEGIN");
  await x.query("SELECT pg_advisory_xact_lock(-7, -7001)"); await y.query("SELECT pg_advisory_xact_lock(-7, -7002)");
  await Promise.allSettled([x.query("SELECT pg_advisory_xact_lock(-7, -7002)"), y.query("SELECT pg_advisory_xact_lock(-7, -7001)")]);
  await x.query("ROLLBACK"); await y.query("ROLLBACK"); x.release(); y.release();
  out(`control: ${JSON.stringify(Object.fromEntries(errors))}`);
  errors.clear(); samples.clear();
}
const ended = new Map<string, number>();
const delivery = { event: async (accounts: string[], body: { type: string; callId?: string }) => {
  if (/^call\.(ended|cancelled|declined|expired)$/.test(body.type)) for (const a of accounts) ended.set(`${body.callId}:${a}`, (ended.get(`${body.callId}:${a}`) ?? 0) + 1);
}, standard: () => undefined, voip: () => undefined, warnDropped: () => undefined };
const services = { pool, config: suite.config, media, delivery, warnRoomCleanup: () => undefined, rate: { check: async () => undefined } } as unknown as Services;

interface Person { id: string; token: string }
async function person(): Promise<Person> {
  const id = newOpaqueId("acct");
  const token = `yr1_${randomBytes(32).toString("base64url")}`;
  await pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1,$2,'2026-12-16',true)", [id, `e_${randomUUID().slice(0, 13)}`]);
  await pool.query("INSERT INTO sessions VALUES ($1,$2,clock_timestamp() + interval '1 day')", [createHash("sha256").update(token).digest("hex"), id]);
  return { id, token };
}
async function befriend(x: Person, y: Person): Promise<string> {
  const id = newOpaqueId("fshp");
  const [a, b] = x.id < y.id ? [x.id, y.id] : [y.id, x.id];
  await pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1,$2,$3,clock_timestamp() - interval '2 days',clock_timestamp())", [id, a, b]);
  await pool.query("INSERT INTO consents (friendship_id, account_id) VALUES ($1,$2),($1,$3)", [id, a, b]);
  return id;
}
const statuses = new Map<string, number>();
const send = async (name: string, method: "GET" | "POST" | "PUT", url: string, who: Person, payload?: object) => {
  const r = await app.inject({ method, url, headers: { authorization: `Bearer ${who.token}` }, ...(payload ? { payload } : {}) });
  const key = `${name} ${r.statusCode}`;
  statuses.set(key, (statuses.get(key) ?? 0) + 1);
  return r.statusCode;
};
// T-048 3.4 in the order of section 5, with SKIP LOCKED instead of the savepoint, inside the real budget helper.
const closing = (o: string) => change(pool, async (db, deliver) => {
  await db.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [o]);
  await db.query("DELETE FROM sessions WHERE account_id = $1", [o]);
  await db.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [o]);
  const others = (await db.query<{ id: string }>("SELECT DISTINCT CASE WHEN sender = $1 THEN recipient ELSE sender END AS id FROM friend_requests WHERE status = 'pending' AND $1 IN (sender, recipient)", [o])).rows;
  for (const x of others) await cancelRequests(db, deliver, services.delivery, o, x.id);
  const call = await one<CallRow>(db, "SELECT * FROM calls WHERE state IN ('ringing','accepted') AND $1 IN (caller, callee) FOR UPDATE SKIP LOCKED", [o]);
  if (call) await endLiveCall(db, deliver, services, call, new Date(), { cause: "hangup", by: o, closeRoom: "later" });
}, 5_000).then(() => { statuses.set("closing ok", (statuses.get("closing ok") ?? 0) + 1); }, (e: Error) => { statuses.set(`closing ${e.message}`, (statuses.get(`closing ${e.message}`) ?? 0) + 1); });

let rounds = 0;
let stuck = 0;
let twice = 0;
const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)]!;
const started = Date.now();
try {
  while (Date.now() - started < RUN_MS) {
    rounds += 1;
    const [a, b, c] = await Promise.all([person(), person(), person()]) as [Person, Person, Person];
    const [ab, bc] = await Promise.all([befriend(a, b), befriend(b, c)]) as [string, string];
    const id = newOpaqueId("call");
    const accepted = Math.random() < 0.6;
    const [nonce, sid] = [newOpaqueId("room"), `RM_${randomUUID()}`];
    await pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at, room_ready_at, room_provisioned_once, room_nonce, room_sid)
      VALUES ($1,$2,$3,$4,$5,clock_timestamp(),clock_timestamp() + $6::int * interval '1 millisecond',CASE WHEN $5 = 'accepted' THEN clock_timestamp() END,clock_timestamp(),$7,$8,$9)`,
    [id, ab, a.id, b.id, accepted ? "accepted" : "ringing", accepted ? 60_000 : pick([15, 60_000]), accepted, accepted ? nonce : null, accepted ? sid : null]);
    if (accepted) {
      rooms.set(id, { nonce, sid });
      await pool.query("INSERT INTO call_participants VALUES ($1,$2,$3),($1,$4,$5)", [id, a.id, `cp_${randomUUID()}`, b.id, `cp_${randomUUID()}`]);
      // Half of the accepted calls have a stale room, so the clean-up repairs a LIVE call and holds its row.
      if (Math.random() < 0.5) { rooms.set(id, { nonce: "x", sid: "RM_stale" }); await pool.query("INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1,'RM_stale')", [id]); }
    }
    const w = { id, sid, identity: { callee: "cp_none" } } as unknown as World;
    const actions: Array<() => Promise<unknown>> = [
      () => send("end", "POST", `/v1/calls/${id}/actions`, pick([a, b]), { callId: id, action: "end" }),
      () => send("answer", "POST", `/v1/calls/${id}/actions`, b, { callId: id, action: pick(["accept", "decline"]) }),
      () => send("cancel", "POST", `/v1/calls/${id}/actions`, a, { callId: id, action: "cancel" }),
      () => send("token", "POST", `/v1/calls/${id}/token`, a),
      () => send("call b", "POST", "/v1/calls", c, { friendshipId: bc }),
      () => send("call again", "POST", "/v1/calls", a, { friendshipId: ab }),
      () => send("consent off", "PUT", `/v1/friendships/${ab}/call-consent`, pick([a, b]), { friendshipId: ab, enabled: false }),
      () => send("chat", "POST", `/v1/friendships/${ab}/messages`, a, { friendshipId: ab, text: "hello" }),
      () => send("report", "POST", "/v1/reports", b, { targetAccountId: a.id, context: "call", category: "other", callId: id }),
      () => closing(pick([a, b]).id),
      () => mustEndPass(services), () => retryRoomCleanup(services), () => expireRingingCalls(services), () => reconcileAcceptedCalls(services),
      () => insertJoin(pool, w).then((e) => processInboxEvent(services, e.id)),
      () => send("block back", "POST", "/v1/blocks", b, { accountId: a.id }),
    ];
    const chosen = [() => send("block", "POST", "/v1/blocks", a, { accountId: b.id }), () => mustEndPass(services), () => retryRoomCleanup(services),
      ...Array.from({ length: 6 }, () => pick(actions))].sort(() => Math.random() - 0.5);
    await Promise.allSettled(chosen.map(async (run) => { await sleep(Math.random() * 12); await run(); }));
    await mustEndPass(services);
    await mustEndPass(services);
    stuck += (await listMustEnd(pool)).length;
  }
  twice = [...ended.values()].filter((n) => n > 1).length;
  out(`rounds ${rounds} in ${((Date.now() - started) / 1000).toFixed(0)} s; calls that must end and still live after two passes: ${stuck}; people with two endings of one call (events seen by the loops): ${twice}`);
  out(`SQL errors: ${JSON.stringify(Object.fromEntries(errors))}`);
  for (const [code, text] of samples) out(`  ${code}: ${text}`);
  for (const [key, n] of failures) out(`  500 x${n}: ${key}`);
  out(`replies: ${[...statuses].sort().map(([k, n]) => `${k}=${n}`).join(", ")}`);
} finally {
  await app.close();
  await suite.close();
}
