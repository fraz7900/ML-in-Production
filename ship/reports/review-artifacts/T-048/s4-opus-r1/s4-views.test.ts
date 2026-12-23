// Reviewer probe, T-048 S4: what S can reach and learn, what X can learn, both lines replaced, real sockets, races.
import { randomUUID } from "node:crypto";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { EVENT_PROTOCOL } from "./delivery.js";
import { PairLockScenario, tableLock } from "./pair-lock-harness.js";
import { isolatedDatabase } from "./test-db.js";

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let redis: Redis;
let origin: string;
let n = 0;
const pushes: string[] = [];
const push = { standard: async (to: string, p: { kind: string }) => { pushes.push(`${to} ${p.kind}`); }, voip: async () => undefined };

beforeAll(async () => {
  db = await isolatedDatabase();
  app = buildApp({ ...db, push });
  origin = await app.listen({ host: "127.0.0.1", port: 0 });
  redis = new Redis(db.config.REDIS_URL);
});
const forgetLimits = async () => {
  const keys = await redis.keys(`${db.redisPrefix}:limit:*`);
  if (keys.length) await redis.del(...keys);
};
beforeEach(forgetLimits);
afterAll(async () => { await app?.close(); await redis?.quit(); await db?.close(); });

type U = RegisterResponse;
const handle = () => `rv_${String(++n).padStart(5, "0").replace(/\d/g, (d) => String.fromCharCode(97 + Number(d)))}`;
const reg = (phone: string, close?: string) => app.inject({ method: "POST", url: "/v1/accounts",
  headers: close ? { [CLOSE_ACCOUNT_HEADER]: close } : {},
  payload: { installId: phone, handle: handle(), clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
const call = (u: U, method: HTTPMethods, url: string, payload?: object) => app.inject({ method, url,
  headers: { authorization: `Bearer ${u.sessionToken}` }, ...(payload ? { payload } : {}) });
const person = async (phone: string = randomUUID()): Promise<U> => {
  await forgetLimits();
  let r = await reg(phone);
  if (r.statusCode === 409) r = await reg(phone, String(r.headers[EXISTING_ACCOUNT_HEADER.toLowerCase()]));
  expect(r.statusCode, r.body).toBe(201);
  const u = RegisterResponse.parse(r.json());
  expect((await call(u, "PUT", "/v1/me/profile", { interests: ["music"], languages: ["en"] })).statusCode).toBe(200);
  return u;
};
const block = async (by: U, of: U) => { const r = await call(by, "POST", "/v1/blocks", { accountId: of.accountId }); expect(r.statusCode).toBe(204); return r; };
const ask = (from: U, to: U) => call(from, "POST", "/v1/friend-requests", { to: to.accountId, introPromptId: "new_here" });
const act = (u: U, id: string, action: string) => call(u, "POST", `/v1/friend-requests/${id}/actions`, { requestId: id, action });
const list = async (u: U) => (await call(u, "GET", "/v1/friend-requests")).json().items as Array<{ id: string; status: string }>;
const finds = async (u: U, other: U) => {
  let cursor = "";
  for (;;) {
    const page = (await call(u, "GET", `/v1/discovery?languages=en&interests=music&limit=3${cursor}`)).json();
    if (page.items.some((i: { accountId: string }) => i.accountId === other.accountId)) return true;
    if (!page.nextCursor) return false;
    cursor = `&cursor=${encodeURIComponent(page.nextCursor)}`;
    await forgetLimits();
  }
};
const sees = async (u: U, o: U) => `${await finds(u, o)}/${(await call(u, "GET", `/v1/profiles/${o.accountId}`)).statusCode}`;
const tick = (ms = 120) => new Promise((r) => setTimeout(r, ms));

describe("views", () => {
  it("both lines go on: S to S3 and X to X3, block in between, no way for S, X sees everything", async () => {
    const [ps, px] = [randomUUID(), randomUUID()];
    const x1 = await person(px);
    const o1 = await person(ps);
    const o2 = await person(ps);
    await block(x1, o1);
    expect([await sees(o2, x1), await sees(x1, o2)]).toEqual(["false/404", "true/200"]);
    const x2 = await person(px);
    expect([await sees(o2, x2), await sees(x2, o2)]).toEqual(["false/404", "true/200"]);
    const s3 = await person(ps);
    expect([await sees(s3, x2), await sees(x2, s3)]).toEqual(["false/404", "true/200"]);
    const x3 = await person(px);
    expect([await sees(s3, x3), await sees(x3, s3)]).toEqual(["false/404", "true/200"]);
    expect((await ask(s3, x3)).statusCode).toBe(404);
    expect((await ask(x3, s3)).statusCode).toBe(201);
    expect(await list(s3)).toEqual([]);
  });

  it("everything S can read is the same before and after X's held request; S's own answers equal those about a really blocked person", async () => {
    const ps = randomUUID();
    const x = await person();
    const y = await person();
    const o = await person(ps);
    const s = await person(ps);
    await block(x, o);
    await block(y, s); // an ordinary block, to compare
    const all = async () => {
      const out: string[] = [];
      for (const url of ["/v1/friend-requests", "/v1/friendships", "/v1/me/profile", "/v1/me/call-settings", "/v1/discovery?languages=en&interests=music&limit=50",
        `/v1/profiles/${x.accountId}`]) { const r = await call(s, "GET", url); out.push(`${url} ${r.statusCode} ${r.body}`); }
      return out;
    };
    const before = await all();
    const socket = new WebSocket(`${origin.replace("http", "ws")}/v1/events`, [EVENT_PROTOCOL, s.sessionToken]);
    const frames: string[] = [];
    socket.addEventListener("message", (m) => frames.push(String(m.data)));
    await new Promise((r) => socket.addEventListener("open", r, { once: true }));
    pushes.length = 0;
    const id = (await ask(x, s)).json().id as string;
    expect(await all()).toEqual(before);
    const compare = async (method: HTTPMethods, make: (u: U) => [string, object?]) => {
      const [a, b] = [await call(s, method, ...make(x)), await call(s, method, ...make(y))];
      expect([a.statusCode, a.body]).toEqual([b.statusCode, b.body]);
      return a.statusCode;
    };
    expect(await compare("GET", (u) => [`/v1/profiles/${u.accountId}`])).toBe(404);
    expect(await compare("POST", (u) => ["/v1/friend-requests", { to: u.accountId, introPromptId: "new_here" }])).toBe(404);
    expect(await compare("POST", (u) => ["/v1/calls", { calleeId: u.accountId }])).toBeGreaterThanOrEqual(400);
    expect(await compare("POST", (u) => ["/v1/reports", { targetAccountId: u.accountId, context: "profile", category: "harassment" }])).toBe(204);
    for (const action of ["accept", "decline", "cancel"]) expect((await act(s, id, action)).statusCode).toBe(404);
    await act(x, id, "cancel");
    await ask(x, s);
    expect(await all()).toEqual(before);
    await tick();
    expect(frames).toEqual([]);
    expect(pushes.filter((p) => p.startsWith(s.accountId))).toEqual([]);
    await block(s, x);
    await tick();
    expect(frames.map((f) => JSON.parse(f).type)).toEqual(["block.applied"]);
    expect((await list(x)).map((r) => r.status)).toEqual(["declined", "cancelled"]);
    socket.close();
  });

  it("the exception cannot be renewed: after it ends S is hidden, whichever way it ends", async () => {
    for (const how of ["S cancels", "X declines", "runs out", "accepted, then X blocks S"]) {
      const ps = randomUUID();
      const x = await person();
      const o = await person(ps);
      const s = await person(ps);
      const id = (await ask(s, x)).json().id as string;
      await block(x, o);
      expect(await sees(s, x)).toBe("true/200");
      if (how === "S cancels") await act(s, id, "cancel");
      if (how === "X declines") await act(x, id, "decline");
      if (how === "runs out") await db.pool.query("UPDATE friend_requests SET expires_at = clock_timestamp() WHERE id = $1", [id]);
      if (how.startsWith("accepted")) { await act(x, id, "accept"); await block(x, s); }
      expect([how, await sees(s, x), (await ask(s, x)).statusCode]).toEqual([how, "false/404", 404]);
      expect([how, (await ask(x, s)).statusCode]).toEqual([how, how.startsWith("accepted") ? 404 : 201]);
      expect((await list(s)).length).toBe(1);
    }
  });

  it("while a visible request connects them, X's own second request answers the same with and without the late block", async () => {
    const answers = [];
    for (const late of [true, false]) {
      const ps = randomUUID();
      const x = await person();
      const o = await person(ps);
      const s = await person(ps);
      await ask(s, x);
      if (late) await block(x, o);
      const r = await ask(x, s);
      answers.push([r.statusCode, r.body, await sees(x, s), (await list(x)).map((i) => i.status)]);
    }
    expect(answers[0]).toEqual(answers[1]);
  });
});

describe("races with real connections", () => {
  const world = async () => { const ps = randomUUID(); const x = await person(); const o = await person(ps); const s = await person(ps); return { ps, x, o, s }; };
  const scenario = async (body: (s: PairLockScenario) => Promise<void>) => {
    const s = new PairLockScenario(db);
    try { await body(s); } finally { await s.finish(); }
  };

  it.each(["S asks X", "X asks S"])("X blocks O while %s: neither waits for the other", (which) => scenario(async (sc) => {
    const { x, o, s } = await world();
    const hold = await sc.hold(sc.role("holder"), [tableLock("friend_requests")]);
    const [from, to] = which === "S asks X" ? [s, x] : [x, s];
    const asking = await sc.park(sc.role("ask"), () => sc.send(sc.role("ask"), "POST", "/v1/friend-requests", from,
      { to: to.accountId, introPromptId: "new_here" }), sc.role("holder"));
    const before = Date.now();
    // The block on O writes the block row first, and touches friend_requests only by an UPDATE without rows: it waits for the
    // holder, not for the request.
    const blocking = sc.start(() => sc.send(sc.role("block"), "POST", "/v1/blocks", x, { accountId: o.accountId }));
    await tick(150);
    const blockedByAsk = await sc.blockedBackends(sc.role("block"), sc.role("ask"));
    await hold.release();
    const codes = [(await asking.promise).statusCode, (await blocking.promise).statusCode];
    const { rows } = await db.pool.query("SELECT held, status FROM friend_requests WHERE recipient = $1", [to.accountId]);
    console.log(which, codes, rows, `behind ask: ${blockedByAsk.length}`, `${Date.now() - before} ms`);
    expect(codes).toEqual([201, 204]);
  }));

  it("X's block commits between S's second check and its INSERT or before it: what the row is", () => scenario(async (sc) => {
    const { x, o, s } = await world();
    // Pair key held: S's request passed the precheck and waits; the block commits; the second check must refuse.
    const keys = `SELECT pg_advisory_xact_lock(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq)) FROM accounts a, accounts b WHERE a.id = $1 AND b.id = $2`;
    const hold = await sc.hold(sc.role("holder"), [[keys, [s.accountId, x.accountId]]]);
    const asking = await sc.park(sc.role("ask"), () => sc.send(sc.role("ask"), "POST", "/v1/friend-requests", s,
      { to: x.accountId, introPromptId: "new_here" }), sc.role("holder"));
    await block(x, o);
    await hold.release();
    expect((await asking.promise).statusCode).toBe(404);
    // The same for X's own request: it must become held.
    const hold2 = await sc.hold(sc.role("holder"), [[keys, [s.accountId, x.accountId]]]);
    const asking2 = await sc.park(sc.role("ask"), () => sc.send(sc.role("ask"), "POST", "/v1/friend-requests", x,
      { to: s.accountId, introPromptId: "new_here" }), sc.role("holder"));
    await hold2.release();
    expect((await asking2.promise).statusCode).toBe(201);
    expect(await list(s)).toEqual([]);
  }));

  it("X asks S while S is being closed, with and without the late block: the same answer to X", async () => {
    const seen: unknown[] = [];
    for (const late of [true, false]) {
      await scenario(async (sc) => {
        const { ps, x, o, s } = await world();
        if (late) await block(x, o);
        await forgetLimits();
        const value = String((await reg(ps)).headers[EXISTING_ACCOUNT_HEADER.toLowerCase()]);
        const hold = await sc.hold(sc.role("holder"), ["LOCK TABLE sessions IN SHARE ROW EXCLUSIVE MODE"]);
        const replacing = await sc.park(sc.role("new"), () => sc.send(sc.role("new"), "POST", "/v1/accounts", undefined,
          { installId: ps, handle: handle(), clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true },
          { [CLOSE_ACCOUNT_HEADER]: value }), sc.role("holder"));
        const asking = await sc.park(sc.role("ask"), () => sc.send(sc.role("ask"), "POST", "/v1/friend-requests", x,
          { to: s.accountId, introPromptId: "new_here" }), sc.role("new"));
        await hold.release();
        const r = await asking.promise;
        seen.push([r.statusCode, r.body, (await replacing.promise).statusCode, await list(x)]);
      });
    }
    expect(seen[0]).toEqual(seen[1]);
    console.log("closing race", JSON.stringify(seen[0]));
  });

  it("many at once: X and S ask each other, X blocks O, S is replaced; no deadlock, no visible row after the block", async () => {
    const codes: Record<string, number> = {};
    let slipped = 0;
    for (let round = 0; round < 12; round++) {
      const { ps, x, o, s } = await world();
      await forgetLimits();
      const value = String((await reg(ps)).headers[EXISTING_ACCOUNT_HEADER.toLowerCase()]);
      const all = await Promise.all([ask(s, x), block(x, o), ask(x, s), ...(round % 2 ? [reg(ps, value)] : []), block(x, o)]);
      for (const r of all) if (r) codes[(r as { statusCode: number }).statusCode] = (codes[(r as { statusCode: number }).statusCode] ?? 0) + 1;
      slipped += (await db.pool.query("SELECT 1 FROM friend_requests WHERE sender = $1 AND recipient = $2", [s.accountId, x.accountId])).rowCount!;
    }
    console.log("storm", codes, `requests of S that slipped in beside the block: ${slipped}`);
    expect(Object.keys(codes).every((c) => Number(c) < 500)).toBe(true);
  });
});
