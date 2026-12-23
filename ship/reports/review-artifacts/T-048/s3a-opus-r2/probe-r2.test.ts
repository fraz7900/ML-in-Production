// Reviewer probes (Opus, T-048 S3a round 2). Goes into src/auth/ of a copy of the backend. Real connections, own schema.
// B1: every signed-in route, with the account closed (its handle taken over) right after its sign-in was checked: no 5xx.
// B2: the room token and a new call as a friend sees them after a closing, a suspension and a block.
import { createHash, randomUUID } from "node:crypto";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER } from "@yaarian/shared";
import { Redis } from "ioredis";
import type { HTTPMethods } from "fastify";
import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PairLockScenario, type User } from "../pair-lock-harness.js";
import type { Media } from "../rooms/media.js";
import { isolatedDatabase } from "../test-db.js";

const HEADER = EXISTING_ACCOUNT_HEADER.toLowerCase();
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

function liveMedia(): Media {
  const rooms = new Map<string, { nonce: string; sid: string }>();
  return {
    probe: async (id) => rooms.get(id) ?? null,
    open: async (id, nonce) => { rooms.set(id, { nonce, sid: `RM_${id}` }); return `RM_${id}`; },
    occupied: async () => true, close: async (id) => { rooms.delete(id); },
    rooms: async () => [], participants: async () => [], remove: async () => undefined,
  };
}

// Runs `act` once, before the first use of `pool` that follows a sign-in check on it.
function afterSignIn(pool: Pool, act: () => Promise<void>) {
  const state = { seen: false, ran: false };
  pool.on("connect", (client: PoolClient) => {
    const query = client.query.bind(client) as (...args: unknown[]) => unknown;
    (client as unknown as { query: unknown }).query = (...args: unknown[]) => {
      const text = typeof args[0] === "string" ? args[0] : String((args[0] as { text?: string })?.text);
      if (text.includes("FROM sessions JOIN accounts")) state.seen = true;
      return query(...args);
    };
  });
  const connect = pool.connect.bind(pool) as (...args: unknown[]) => Promise<PoolClient>;
  (pool as unknown as { connect: unknown }).connect = (callback?: (...args: unknown[]) => void) => {
    const first = state.seen && !state.ran;
    if (first) state.ran = true;
    const ready = first ? act() : Promise.resolve();
    if (callback) { void ready.then(() => connect(callback), callback); return undefined; }
    return ready.then(() => connect());
  };
  return state;
}

describe("round 2 probes", { timeout: 40_000 }, () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let redis: Redis;
  beforeAll(async () => { db = await isolatedDatabase(); redis = new Redis(db.config.REDIS_URL); }, 20_000);
  const forget = async () => {
    const keys = await redis.keys(`${db.redisPrefix}:limit:*`);
    if (keys.length > 0) await redis.del(...keys);
  };
  beforeEach(forget);
  afterAll(async () => { await redis?.quit(); await db?.close(); });

  const scenario = async (test: (s: PairLockScenario) => Promise<void>) => {
    const s = new PairLockScenario(db, { CONSENT_V3_ENABLED: true }, liveMedia());
    try { await test(s); } finally { await s.finish(); }
  };
  const pair = async (s: PairLockScenario) => {
    const [me, friend] = await s.users(2) as [User, User];
    const id = await s.callEnabled(me, friend);
    const setup = s.role("setup");
    for (const user of [me, friend]) await s.send(setup, "PUT", "/v1/me/profile", user, { interests: ["music"], languages: ["en"] });
    const phone = randomUUID();
    await db.pool.query("UPDATE accounts SET install_hash = $2 WHERE id = $1", [me.accountId, hash(phone)]);
    return { me, friend, id, phone };
  };
  const replace = async (s: PairLockScenario, phone: string, handle: string) => {
    const setup = s.role("setup");
    const payload = { installId: phone, handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true };
    const asked = await s.send(setup, "POST", "/v1/accounts", undefined, payload);
    const done = await s.send(setup, "POST", "/v1/accounts", undefined, payload, { [CLOSE_ACCOUNT_HEADER]: String(asked.headers[HEADER]) });
    expect([asked.statusCode, done.statusCode]).toEqual([409, 201]);
  };
  const liveCall = async (s: PairLockScenario, caller: User, callee: User, friendshipId: string) => {
    const setup = s.role("setup");
    const made = await s.send(setup, "POST", "/v1/calls", caller, { friendshipId });
    expect(made.statusCode, made.body).toBe(201);
    const callId = made.json<{ id: string }>().id;
    expect((await s.send(setup, "POST", `/v1/calls/${callId}/actions`, callee, { callId, action: "accept" })).statusCode).toBe(200);
    return callId;
  };

  type Ids = { me: User; friend: User; id: string; other: User; request: string; call: string };
  const v3 = (i: Ids) => `/v3/friendships/${i.id}/call-consent`;
  const routes: Array<[string, HTTPMethods, (i: Ids) => string, ((i: Ids) => object)?, Record<string, string>?]> = [
    ["own profile", "GET", () => "/v1/me/profile"],
    ["save profile", "PUT", () => "/v1/me/profile", () => ({ interests: ["music"], languages: ["en"] })],
    ["own id as a profile", "GET", (i) => `/v1/profiles/${i.me.accountId}`],
    ["friend's profile", "GET", (i) => `/v1/profiles/${i.friend.accountId}`],
    ["discovery", "GET", () => "/v1/discovery"],
    ["requests", "GET", () => "/v1/friend-requests"],
    ["send request", "POST", () => "/v1/friend-requests", (i) => ({ to: i.other.accountId, introPromptId: "new_here" })],
    ["answer request", "POST", (i) => `/v1/friend-requests/${i.request}/actions`, (i) => ({ requestId: i.request, action: "accept" })],
    ["friends", "GET", () => "/v1/friendships"],
    ["chat read", "GET", (i) => `/v1/friendships/${i.id}/messages`],
    ["chat send", "POST", (i) => `/v1/friendships/${i.id}/messages`, (i) => ({ friendshipId: i.id, text: "hi" })],
    ["block", "POST", () => "/v1/blocks", (i) => ({ accountId: i.friend.accountId })],
    ["report", "POST", () => "/v1/reports", (i) => ({ targetAccountId: i.friend.accountId, context: "profile", category: "harassment" })],
    ["own call settings", "GET", () => "/v1/me/call-settings"],
    ["save call settings", "PUT", () => "/v1/me/call-settings", () => ({ receiveCalls: false, quietHours: null })],
    ["consent v1", "GET", (i) => `/v1/friendships/${i.id}/call-consent`],
    ["consent v1 save", "PUT", (i) => `/v1/friendships/${i.id}/call-consent`, (i) => ({ friendshipId: i.id, enabled: false })],
    ["consent v2", "GET", (i) => `/v2/friendships/${i.id}/call-consent`],
    ["consent v3", "GET", v3, undefined, { "consent-writer": randomUUID() }],
    ["new call", "POST", () => "/v1/calls", (i) => ({ friendshipId: i.id })],
    ["read call", "GET", (i) => `/v1/calls/${i.call}`],
    ["end call", "POST", (i) => `/v1/calls/${i.call}/actions`, (i) => ({ callId: i.call, action: "end" })],
    ["room token", "POST", (i) => `/v1/calls/${i.call}/token`],
    ["renew", "POST", () => "/v1/session/renew"],
    ["sign out", "DELETE", () => "/v1/session"],
  ];
  it("B1 every signed-in route when the account is closed right after its sign-in was checked", () => scenario(async (s) => {
    const seen: string[] = [];
    for (const [name, method, url, payload, headers] of routes) {
      await forget();
      const { me, friend, id, phone } = await pair(s);
      const [other] = await s.users(1) as [User];
      const sent = await s.send(s.role("setup"), "POST", "/v1/friend-requests", other, { to: me.accountId, introPromptId: "new_here" });
      const ids: Ids = { me, friend, id, other: (await s.users(1))[0]!, request: sent.json<{ id: string }>().id, call: await liveCall(s, me, friend, id) };
      const act = s.role(`a${seen.length}`);
      const state = afterSignIn(act.pool, () => replace(s, phone, me.handle));
      const during = await s.send(act, method, url(ids), me, payload?.(ids), headers);
      const next = await s.send(s.role("setup"), "GET", "/v1/me/profile", me);
      expect(next.statusCode).toBe(401);
      seen.push(`${during.statusCode} | closed under it: ${state.ran} | ${name} | ${during.body.includes("closed.") ? "INTERNAL NAME " : ""}${during.body.slice(0, 90)}`);
    }
    console.log(`B1\n${seen.join("\n")}`);
    expect(seen.filter((line) => line.startsWith("5") || line.includes("INTERNAL NAME"))).toEqual([]);
  }), 60_000);

  it.each(["closing", "suspension", "block"])("B2 what a friend with a running call reads after a %s", (kind) => scenario(async (s) => {
    const { me, friend, id, phone } = await pair(s);
    const call = await liveCall(s, me, friend, id);
    const setup = s.role("setup");
    if (kind === "closing") await replace(s, phone, me.handle);
    else if (kind === "suspension") await db.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [me.accountId]);
    else expect((await s.send(setup, "POST", "/v1/blocks", me, { accountId: friend.accountId })).statusCode).toBeLessThan(300);
    const show = (r: { statusCode: number; body: string }) => `${r.statusCode} ${r.body.slice(0, 60)}`;
    console.log(`B2 after ${kind}: token ${show(await s.send(setup, "POST", `/v1/calls/${call}/token`, friend))}`
      + ` | read ${show(await s.send(setup, "GET", `/v1/calls/${call}`, friend)).replace(/call_\w+/g, "")}`
      + ` | state ${(await s.send(setup, "GET", `/v1/calls/${call}`, friend)).json<{ state: string }>().state}`
      + ` | new call ${show(await s.send(setup, "POST", "/v1/calls", friend, { friendshipId: id }))}`
      + ` | chat ${show(await s.chat(id, friend))}`);
  }));
});
