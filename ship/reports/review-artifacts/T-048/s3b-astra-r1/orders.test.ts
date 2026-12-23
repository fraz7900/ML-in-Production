import { createHash, randomUUID } from "node:crypto";

import {
  CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, ExistingAccountValue, FriendRequest, RegisterResponse,
} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/services/backend/../../packages/shared/dist/index.js";
import type { HTTPMethods } from "fastify";
import { Redis } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/services/backend/../../node_modules/ioredis/built/index.js";
import { Pool } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/services/backend/../../node_modules/pg/lib/index.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/services/backend/src/app.js";
import { Delivery, EVENT_PROTOCOL } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/services/backend/src/delivery.js";
import { expireRequests } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/services/backend/src/friends.js";
import { PairLockScenario, tableLock, type Role } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/services/backend/src/pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/services/backend/src/test-db.js";
import { REGISTRATION_BUDGET_MS, registrar } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/projects/yaarian/services/backend/src/auth/replace.js";

const sha256 = (value: string, encoding: "hex" | "base64url" = "hex") =>
  createHash("sha256").update(value).digest(encoding);
const HEADER = EXISTING_ACCOUNT_HEADER.toLowerCase();
const body = (installId: string, handle: string) =>
  ({ installId, handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
// The account key of `$1`, shared, as every action of a person with that account takes it.
const SHARE_KEY = "SELECT pg_advisory_xact_lock_shared(0, lock_seq) FROM accounts WHERE id = $1";
const REPLACEMENT_KEY = "SELECT pg_advisory_xact_lock(0, 0)";

describe.skipIf(skipDbTests)("T-048 S3a: a phone may close its old account and make a new one", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let redis: Redis;
  let origin: string;
  let handles = 0;

  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildApp({ ...db });
    origin = await app.listen({ host: "127.0.0.1", port: 0 });
    redis = new Redis(db.config.REDIS_URL);
  });
  // The tests register more often than real phones may in a minute: each starts with fresh counters.
  const forgetLimits = async () => {
    const keys = await redis.keys(`${db.redisPrefix}:limit:*`);
    if (keys.length > 0) await redis.del(...keys);
  };
  beforeEach(forgetLimits);
  afterAll(async () => {
    await app?.close();
    await redis?.quit();
    await db?.close();
  });

  const handle = () => `rp_${String.fromCharCode(...[...String(++handles)].map((digit) => 97 + Number(digit)))}`;
  const register = (installId: string, name: string, close?: string, target = app) => target.inject({ method: "POST",
    url: "/v1/accounts", headers: close === undefined ? {} : { [CLOSE_ACCOUNT_HEADER]: close },
    payload: body(installId, name) });
  const created = async (installId: string = randomUUID(), name = handle(), close?: string) => {
    const response = await register(installId, name, close);
    expect(response.statusCode, response.body).toBe(201);
    return RegisterResponse.parse(response.json());
  };
  const call = (user: RegisterResponse, method: HTTPMethods, url: string, payload?: object) => app.inject({
    method, url, headers: { authorization: `Bearer ${user.sessionToken}` }, ...(payload ? { payload } : {}) });
  const succeed = async (user: RegisterResponse, method: HTTPMethods, url: string, payload?: object) => {
    const response = await call(user, method, url, payload);
    expect(response.statusCode, `${method} ${url} ${response.body}`).toBeLessThan(300);
    return response;
  };
  // A saved profile is the plainest use of an account.
  const use = (user: RegisterResponse) =>
    succeed(user, "PUT", "/v1/me/profile", { interests: ["music"], languages: ["en"] });
  const signedIn = async (user: RegisterResponse) => (await call(user, "GET", "/v1/me/call-settings")).statusCode;
  // What a registration could write: every account and every sign-in of the suite.
  const written = async () => (await db.pool.query(`SELECT
    (SELECT json_agg(a ORDER BY a.id) FROM accounts a) AS accounts,
    (SELECT json_agg(s ORDER BY s.token_hash) FROM sessions s) AS sessions`)).rows[0];
  // A refusal: nothing written. Returns the reply.
  const refused = async (status: number, error: string, installId: string, name = handle(), close?: string) => {
    const before = await written();
    const response = await register(installId, name, close);
    expect([response.statusCode, response.json()]).toEqual([status, { error }]);
    expect(await written()).toEqual(before);
    return response;
  };
  // The refusal that asks: returns the value that would confirm it.
  const asked = async (installId: string, close?: string) => {
    const response = await refused(409, "conflict", installId, handle(), close);
    expect(response.headers["cache-control"]).toBe("no-store");
    return ExistingAccountValue.parse(response.headers[HEADER]);
  };
  const row = async (id: string) => (await db.pool.query<{ status: string; handle: string; line_id: string | null;
    install_hash: string | null; closed_at: Date | null }>("SELECT * FROM accounts WHERE id = $1", [id])).rows[0]!;
  const request = async (from: RegisterResponse, to: RegisterResponse) => FriendRequest.parse((await succeed(from,
    "POST", "/v1/friend-requests", { to: to.accountId, introPromptId: "new_here" })).json()).id;
  const act = (user: RegisterResponse, requestId: string, action: "accept" | "decline" | "cancel") =>
    succeed(user, "POST", `/v1/friend-requests/${requestId}/actions`, { requestId, action });
  const report = (by: RegisterResponse, of: RegisterResponse) => succeed(by, "POST", "/v1/reports",
    { targetAccountId: of.accountId, context: "profile", category: "harassment" });

  // A connection in an open transaction that will commit, as another action or another registration would.
  const holding = async (pool: Pool, sql: string, values: unknown[] = []) => {
    const client = await pool.connect();
    await client.query("BEGIN");
    await client.query(sql, values);
    return { client, commit: async () => { await client.query("COMMIT"); client.release(); } };
  };
  const scenario = async (test: (s: PairLockScenario) => Promise<void>) => {
    const s = new PairLockScenario(db);
    try { await test(s); } finally { await s.finish(); }
  };
  const send = (s: PairLockScenario, role: Role, installId: string) =>
    () => s.send(role, "POST", "/v1/accounts", undefined, body(installId, handle()));
  const start = (s: PairLockScenario, role: Role, installId: string, behind?: Role) =>
    s.park(role, send(s, role, installId), behind);

  // S3b: what carries over to the new account.
  const block = (by: RegisterResponse, of: RegisterResponse) =>
    succeed(by, "POST", "/v1/blocks", { accountId: of.accountId });
  // The next account of a phone, confirmed when the server asks.
  const movedOn = async (phone: string) => {
    await forgetLimits();
    const first = await register(phone, handle());
    if (first.statusCode === 201) return RegisterResponse.parse(first.json());
    return created(phone, handle(), ExistingAccountValue.parse(first.headers[HEADER]));
  };
  const blocked = async (by: RegisterResponse, of: RegisterResponse) => (await db.pool.query(
    "SELECT 1 FROM blocks WHERE blocker = $1 AND target = $2", [by.accountId, of.accountId])).rowCount === 1;
  const asking = (from: RegisterResponse, to: RegisterResponse) =>
    call(from, "POST", "/v1/friend-requests", { to: to.accountId, introPromptId: "new_here" });


  it("keeps both directions and exact elapsed and indefinite restrictions across a real retry", () => scenario(async s => {
    const phone = randomUUID()
    const a = await created(phone), b = await created(), c = await created()
    await block(a,b)
    await block(c,a)
    await db.pool.query("INSERT INTO call_kind_restrictions VALUES ($1,'open',NULL),($1,'practice','2000-01-01 00:00:00.123456+00')",[a.accountId])
    const hold = await s.hold(s.role("holder"),[tableLock("blocks")])
    const first = await start(s,s.role("one"),phone)
    const second = await start(s,s.role("two"),phone,s.role("one"))
    await hold.release()
    for (const op of [first,second]) {
      const response = await op.promise
      expect(response.statusCode).toBe(201)
      const n = RegisterResponse.parse(response.json())
      expect([await blocked(n,b),await blocked(c,n)]).toEqual([true,true])
      expect((await db.pool.query("SELECT kind,restricted_until IS NULL AS indefinite,restricted_until = '2000-01-01 00:00:00.123456+00' AS exact FROM call_kind_restrictions WHERE account_id=$1 ORDER BY kind",[n.accountId])).rows).toEqual([{kind:"open",indefinite:true,exact:null},{kind:"practice",indefinite:false,exact:true}])
    }
  }))
  it.each(["accept","decline","cancel","send"])("closing first, %s queued",action=>scenario(async s=>{
    const phone = randomUUID()
    const a = await created(phone), b = await created()
    await use(a)
    const id = action==="send" ? null : action==="cancel" ? await request(b,a) : await request(a,b)
    const value = await asked(phone)
    const hold = await s.hold(s.role("holder"),[tableLock("blocks")])
    const n = s.role("new"), peer = s.role("peer")
    const close = await s.park(n,()=>s.send(n,"POST","/v1/accounts",undefined,body(phone,handle()),{[CLOSE_ACCOUNT_HEADER]:value}))
    const act = await s.park(peer,()=>id ? s.send(peer,"POST","/v1/friend-requests/"+id+"/actions",b,{requestId:id,action}) : s.send(peer,"POST","/v1/friend-requests",b,{to:a.accountId,introPromptId:"new_here"}),n)
    await hold.release()
    expect((await close.promise).statusCode).toBe(201)
    expect((await act.promise).statusCode).toBe(id ? 409 : 404)
    const list = (await succeed(b,"GET","/v1/friend-requests")).json().items
    expect(list.map(r=>r.status)).toEqual(id ? [action==="cancel"?"declined":"cancelled"] : [])
  }))
  it.each(["accept","decline","cancel","send"])("%s first, closing queued", action=>scenario(async s=>{
    const phone = randomUUID()
    const a = await created(phone), b = await created()
    await use(a)
    const id = action==="send" ? null : action==="cancel" ? await request(b,a) : await request(a,b)
    const value = await asked(phone)
    const hold = await s.hold(s.role("holder"),[tableLock("friend_requests")])
    const n = s.role("new"), peer = s.role("peer")
    const act = await s.park(peer,()=>id ? s.send(peer,"POST","/v1/friend-requests/"+id+"/actions",b,{requestId:id,action}) : s.send(peer,"POST","/v1/friend-requests",b,{to:a.accountId,introPromptId:"new_here"}))
    const close = await s.park(n,()=>s.send(n,"POST","/v1/accounts",undefined,body(phone,handle()),{[CLOSE_ACCOUNT_HEADER]:value}),peer)
    await hold.release()
    expect((await act.promise).statusCode).toBe(id ? 200 : 201)
    expect((await close.promise).statusCode).toBe(201)
    const list = (await succeed(b,"GET","/v1/friend-requests")).json().items
    expect(list.map(r=>r.status)).toEqual([{accept:"accepted",decline:"declined",cancel:"cancelled",send:"declined"}[action]])
    expect((await succeed(b,"GET","/v1/friendships")).json().items).toEqual([])
  }))
})

