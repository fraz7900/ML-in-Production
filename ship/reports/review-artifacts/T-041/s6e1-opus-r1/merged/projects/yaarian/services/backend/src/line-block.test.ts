// T-048 S4 (design 4.2): a block that comes after the account was closed. X blocks an account whose owner has moved on
// to a new one, S. S must not reach X, X must not learn that the two belong together, and S must not learn of the block.
// What X does here is compared with and without that late block: replies, statements and events, never the clock.
import { randomUUID } from "node:crypto";

import {
  CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, ExistingAccountValue, FriendRequest, newOpaqueId, RegisterResponse,
} from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { Redis } from "ioredis";
import { Client, type QueryConfig } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { change, Delivery } from "./delivery.js";
import { expireRequests } from "./friends.js";
import { PairLockScenario } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const CLOSE = CLOSE_ACCOUNT_HEADER;
const HEADER = EXISTING_ACCOUNT_HEADER.toLowerCase();
const body = (installId: string, handle: string) =>
  ({ installId, handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });

interface Sent { to: string; type: string; request?: unknown }
type World = { x: RegisterResponse; s: RegisterResponse; old: RegisterResponse; phone: string; xPhone: string };

describe.skipIf(skipDbTests)("T-048 S4: a block that comes after the account was closed", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let redis: Redis;
  let handles = 0;
  // Every event and push the server hands out, in order. No socket is open: delivery itself runs no statement here.
  let sent: Sent[] = [];

  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildApp({ ...db });
    await app.ready();
    redis = new Redis(db.config.REDIS_URL);
  });
  const forgetLimits = async () => {
    const keys = await redis.keys(`${db.redisPrefix}:limit:*`);
    if (keys.length > 0) await redis.del(...keys);
  };
  beforeEach(async () => {
    await forgetLimits();
    sent = [];
    vi.spyOn(Delivery.prototype, "event").mockImplementation(async (accounts, event) => {
      for (const to of accounts) sent.push({ to, type: event.type, ...("request" in event ? { request: event.request } : {}) });
    });
    vi.spyOn(Delivery.prototype, "standard").mockImplementation((to, payload) => {
      sent.push({ to, type: `push:${payload.kind}` });
    });
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await app?.close();
    await redis?.quit();
    await db?.close();
  });

  // The queue runs after the reply: two turns of the event loop empty it.
  const drained = () => new Promise((resolve) => setImmediate(() => setImmediate(resolve)));
  const got = async (user: RegisterResponse) => {
    await drained();
    return sent.filter((one) => one.to === user.accountId);
  };
  // What was handed out so far is not looked at again.
  const forget = async () => {
    await drained();
    sent = [];
  };
  // All handles are of one length, so two worlds give replies of one length.
  const handle = () => `lb_${String.fromCharCode(...[...String(++handles).padStart(4, "0")].map((d) => 97 + Number(d)))}`;
  const register = (installId: string, close?: string) => app.inject({ method: "POST", url: "/v1/accounts",
    headers: close === undefined ? {} : { [CLOSE]: close }, payload: body(installId, handle()) });
  const call = (user: RegisterResponse, method: HTTPMethods, url: string, payload?: object) => app.inject({
    method, url, headers: { authorization: `Bearer ${user.sessionToken}` }, ...(payload ? { payload } : {}) });
  const succeed = async (user: RegisterResponse, method: HTTPMethods, url: string, payload?: object) => {
    const response = await call(user, method, url, payload);
    expect(response.statusCode, `${method} ${url} ${response.body}`).toBeLessThan(300);
    return response;
  };
  const use = (user: RegisterResponse) =>
    succeed(user, "PUT", "/v1/me/profile", { interests: ["music"], languages: ["en"] });
  // The account of a phone: its first, or the next one, confirmed when the server asks. No profile yet.
  const account = async (phone: string = randomUUID()) => {
    await forgetLimits();
    let response = await register(phone);
    if (response.statusCode === 409) {
      response = await register(phone, ExistingAccountValue.parse(response.headers[HEADER]));
    }
    expect(response.statusCode, response.body).toBe(201);
    return RegisterResponse.parse(response.json());
  };
  const person = async (phone: string = randomUUID()) => {
    const user = await account(phone);
    await use(user);
    return user;
  };
  const block = (by: RegisterResponse, of: RegisterResponse) =>
    succeed(by, "POST", "/v1/blocks", { accountId: of.accountId });
  // X, and somebody whose account `old` was closed for `s`. With `late`, X then blocks the closed one.
  const world = async (late: boolean): Promise<World> => {
    const [phone, xPhone] = [randomUUID(), randomUUID()];
    const x = await person(xPhone);
    const old = await person(phone);
    const s = await person(phone);
    if (late) await block(x, old);
    await forget();
    return { x, s, old, phone, xPhone };
  };

  const asking = (from: RegisterResponse, to: RegisterResponse) =>
    call(from, "POST", "/v1/friend-requests", { to: to.accountId, introPromptId: "new_here" });
  const request = async (from: RegisterResponse, to: RegisterResponse) => {
    const response = await asking(from, to);
    expect(response.statusCode, response.body).toBe(201);
    return FriendRequest.parse(response.json()).id;
  };
  const act = (user: RegisterResponse, requestId: string, action: "accept" | "decline" | "cancel") =>
    call(user, "POST", `/v1/friend-requests/${requestId}/actions`, { requestId, action });
  const listed = async (user: RegisterResponse) =>
    (await succeed(user, "GET", "/v1/friend-requests")).json().items as FriendRequest[];
  const runOut = (id: string) => db.pool.query(
    "UPDATE friend_requests SET expires_at = clock_timestamp() - interval '1 second' WHERE id = $1", [id]);
  const sweep = () => change(db.pool, (tx, deliver) => expireRequests(tx, deliver, new Delivery(undefined)));

  const finds = async (viewer: RegisterResponse, other: RegisterResponse) => {
    let cursor = "";
    for (;;) {
      const page = (await succeed(viewer, "GET", `/v1/discovery?languages=en&interests=music&limit=50${cursor}`)).json();
      if (page.items.some((item: { accountId: string }) => item.accountId === other.accountId)) return true;
      if (!page.nextCursor) return false;
      cursor = `&cursor=${encodeURIComponent(page.nextCursor)}`;
    }
  };
  // What `viewer` sees of `other`: in discovery, and the profile.
  const sees = async (viewer: RegisterResponse, other: RegisterResponse) =>
    [await finds(viewer, other), (await call(viewer, "GET", `/v1/profiles/${other.accountId}`)).statusCode];
  const HIDDEN = [false, 404];
  const SHOWN = [true, 200];

  // A request with every statement the server ran for it, and its reply without the date.
  const traced = async (send: () => ReturnType<typeof call>) => {
    const statements: string[] = [];
    const query = Client.prototype.query as unknown as (this: Client, ...args: unknown[]) => unknown;
    const spy = vi.spyOn(Client.prototype, "query").mockImplementation(function (this: Client, ...args: unknown[]) {
      statements.push(typeof args[0] === "string" ? args[0] : (args[0] as QueryConfig).text);
      return query.apply(this, args);
    } as never);
    try {
      const response = await send();
      const headers = Object.entries(response.headers).filter(([name]) => name !== "date");
      return { response, statements, headers };
    } finally {
      spy.mockRestore();
    }
  };
  // One world's ids, times and handles replaced by names, so two worlds compare.
  const plain = (value: unknown, { x, s }: World) => [[x.accountId, "X"], [s.accountId, "S"], [x.handle, "x"], [s.handle, "s"]]
    .reduce((text, [from, to]) => text.replaceAll(from!, to!), JSON.stringify(value))
    .replace(/freq_[\w-]+/g, "REQUEST").replace(/evt_[\w-]+/g, "EVENT").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME");

  it("answers X the same, with the same statements and events, with and without the late block", async () => {
    const lifeOfX = async (late: boolean) => {
      const w = await world(late);
      const { x, s } = w;
      const seen: string[] = [];
      const step = async (method: HTTPMethods, url: string, payload?: object) => {
        await forget();
        const { response, statements, headers } = await traced(() => call(x, method, url, payload));
        // A page of discovery also lists the accounts of other tests: of it only the status and the statements.
        const reply = url.startsWith("/v1/discovery") ? []
          : [headers, response.body === "" ? "" : response.json()];
        seen.push(plain([method, url, response.statusCode, reply, statements, await got(x)], w));
        return response;
      };
      const toS = { to: s.accountId, introPromptId: "new_here" };
      const actions = (id: string) => [`/v1/friend-requests/${id}/actions`, { requestId: id, action: "cancel" }] as const;
      await step("GET", "/v1/discovery?languages=en&interests=music");
      await step("GET", `/v1/profiles/${s.accountId}`);
      const first = (await step("POST", "/v1/friend-requests", toS)).json().id as string;
      await step("GET", "/v1/friend-requests");
      await step("POST", "/v1/friend-requests", toS);
      await step("POST", ...actions(first));
      await step("GET", "/v1/friend-requests");
      const second = (await step("POST", "/v1/friend-requests", toS)).json().id as string;
      await step("POST", "/v1/reports", { targetAccountId: s.accountId, context: "profile", category: "harassment" });
      await step("POST", "/v1/blocks", { accountId: s.accountId });
      await step("GET", "/v1/friend-requests");
      await step("POST", ...actions(second));
      return seen;
    };
    const late = await lifeOfX(true);
    expect(late).toEqual(await lifeOfX(false));
    expect(late.map((one) => JSON.parse(one)[2])).toEqual([200, 200, 201, 200, 409, 200, 200, 201, 204, 204, 200, 409]);
  });

  // The design names both directions. No request can write a block of a closed account, so SQL writes that one.
  it.each(["X's block of the closed account", "a block of X by the closed account"])(
    "hides X from S in discovery, profile and a new request, and hides nothing from X: %s", async (which) => {
    const { x, s, old } = await world(false);
    const other = await person();
    expect(await sees(s, x)).toEqual(SHOWN);
    if (which.startsWith("X's")) await block(x, old);
    else await db.pool.query("INSERT INTO blocks VALUES ($1, $2)", [old.accountId, x.accountId]);
    expect(await sees(s, x)).toEqual(HIDDEN);
    const refused = await asking(s, x);
    expect([refused.statusCode, refused.json()]).toEqual([404, { error: "not_found" }]);
    expect(await sees(x, s)).toEqual(SHOWN);
    expect(await sees(s, other)).toEqual(SHOWN);
  });

  it("changes nothing between two who are connected: friends, or a pending request that both see", async () => {
    type Link = (w: World) => Promise<unknown>;
    const friends: Link = async ({ x, s }) => expect((await act(x, await request(s, x), "accept")).statusCode).toBe(200);
    const links: Array<[string, boolean, Link]> = [
      ["friends", true, friends],
      ["a pending request of S", true, ({ x, s }) => request(s, x)],
      ["a pending request of X", true, ({ x, s }) => request(x, s)],
      ["a declined request", false, async ({ x, s }) => act(x, await request(s, x), "decline")],
      // It depends on the clock: the row still says pending until the sweep comes.
      ["a request that ran out, not yet swept", false, async ({ x, s }) => runOut(await request(s, x))],
      ["a friendship that was removed", false, async (w) => {
        await friends(w);
        await db.pool.query("UPDATE friendships SET removed_at = clock_timestamp() WHERE $1 IN (account_a, account_b)",
          [w.s.accountId]);
      }],
    ];
    for (const [name, connected, link] of links) {
      const w = await world(false);
      await link(w);
      await block(w.x, w.old);
      expect([name, await sees(w.s, w.x)]).toEqual([name, connected ? SHOWN : HIDDEN]);
    }
  });

  it("lets S answer a request that stood before the block, and hides X once nothing connects them", async () => {
    const { x, s, old } = await world(false);
    const id = await request(x, s);
    await block(x, old);
    expect((await listed(s)).map((one) => one.id)).toEqual([id]);
    expect((await act(s, id, "decline")).statusCode).toBe(200);
    expect(await sees(s, x)).toEqual(HIDDEN);
  });

  type Held = World & { id: string };
  const changes: Record<string, (w: Held) => Promise<unknown>> = {
    "stored": async () => undefined,
    "cancelled by X": ({ x, id }) => act(x, id, "cancel"),
    "run out and swept": async ({ id }) => { await runOut(id); await sweep(); },
    "run out and found at X's cancel": async ({ x, id }) => { await runOut(id); await act(x, id, "cancel"); },
    "run out and tidied at X's next request": async ({ x, s, id }) => { await runOut(id); await request(x, s); },
    "ended by a block from X": ({ x, s }) => block(x, s),
    "ended by a block from S": ({ x, s }) => block(s, x),
    "ended as S is closed": ({ phone }) => account(phone),
  };
  it.each(Object.keys(changes))("tells X what an ordinary request tells, and S nothing: %s", async (name) => {
    const run = async (late: boolean) => {
      const w = await world(late);
      const id = await request(w.x, w.s);
      await changes[name]!({ ...w, id });
      // Of requests only: a block of its own is answered to S as ever.
      const toS = (await got(w.s)).filter((one) => one.type.includes("friend.request"));
      const toX = plain([await got(w.x), await listed(w.x)], w);
      return { w, id, toS, toX };
    };
    const held = await run(true);
    const ordinary = await run(false);
    expect(held.toX).toEqual(ordinary.toX);
    expect(ordinary.toS.length).toBeGreaterThan(0);
    expect(held.toS).toEqual([]);
    if (name === "ended as S is closed") return;
    expect(await listed(held.w.s)).toEqual([]);
    // Every action on it reads for S as on an id that does not exist, also once it has left `pending`.
    for (const action of ["accept", "decline", "cancel"] as const) {
      const [its, unknown] = [await act(held.w.s, held.id, action), await act(held.w.s, newOpaqueId("freq"), action)];
      expect([its.statusCode, its.body]).toEqual([404, unknown.body]);
    }
    expect((await db.pool.query("SELECT 1 FROM friendships WHERE $1 IN (account_a, account_b)",
      [held.w.s.accountId])).rows).toEqual([]);
  });

  it("answers S's own request with the same 404 while a held one from X is pending", async () => {
    const run = async (pending: boolean) => {
      const w = await world(true);
      if (pending) await request(w.x, w.s);
      await forget();
      const { response, statements, headers } = await traced(() => asking(w.s, w.x));
      expect([await got(w.s), await got(w.x)]).toEqual([[], []]);
      expect(await listed(w.s)).toEqual([]);
      expect(await sees(w.s, w.x)).toEqual(HIDDEN);
      expect((await listed(w.x)).map((one) => one.status)).toEqual(pending ? ["pending"] : []);
      expect((await db.pool.query("SELECT 1 FROM friendships WHERE $1 IN (account_a, account_b)",
        [w.s.accountId])).rows).toEqual([]);
      return [response.statusCode, response.json(), headers, statements];
    };
    const beside = await run(true);
    expect(beside[0]).toBe(404);
    expect(beside).toEqual(await run(false));
  });

  it("leaves held requests out before the list is cut at its limit", async () => {
    const { x, s } = await world(true);
    const older = await request(await person(), s);
    await db.pool.query(`INSERT INTO friend_requests
      (id, sender, recipient, intro_prompt_id, status, created_at, expires_at, held)
      SELECT id, $2, $3, 'new_here', 'cancelled', clock_timestamp() + n * interval '1 millisecond',
        clock_timestamp() + interval '14 days', true FROM unnest($1::text[]) WITH ORDINALITY AS t(id, n)`,
    [Array.from({ length: 200 }, () => newOpaqueId("freq")), x.accountId, s.accountId]);
    expect((await listed(s)).map((one) => one.id)).toEqual([older]);
    expect(await listed(x)).toHaveLength(200);
  });

  it("line-blocks S also when X's block waited for the replacement", async () => {
    const phone = randomUUID();
    const x = await person();
    const old = await person(phone);
    await forgetLimits();
    const value = ExistingAccountValue.parse((await register(phone)).headers[HEADER]);
    const s = new PairLockScenario(db);
    try {
      const hold = await s.hold(s.role("holder"), ["LOCK TABLE sessions IN SHARE ROW EXCLUSIVE MODE"]);
      const replacement = await s.park(s.role("new"), () => s.send(s.role("new"), "POST", "/v1/accounts", undefined,
        body(phone, handle()), { [CLOSE]: value }), s.role("holder"));
      const blocking = await s.park(s.role("x"), () => s.send(s.role("x"), "POST", "/v1/blocks", x,
        { accountId: old.accountId }), s.role("new"));
      await hold.release();
      const reply = await replacement.promise;
      expect([reply.statusCode, (await blocking.promise).statusCode]).toEqual([201, 204]);
      const now = RegisterResponse.parse(reply.json());
      await use(now);
      // The block came too late to be copied: only the line rule holds.
      expect((await db.pool.query("SELECT target FROM blocks WHERE blocker = $1", [x.accountId])).rows)
        .toEqual([{ target: old.accountId }]);
      expect(await sees(now, x)).toEqual(HIDDEN);
    } finally {
      await s.finish();
    }
  });

  it("goes on for the account after S, and for the account after X", async () => {
    const { x, phone, xPhone } = await world(true);
    const next = await person(phone);
    expect(await sees(next, x)).toEqual(HIDDEN);
    const nextX = await person(xPhone);
    expect(await sees(next, nextX)).toEqual(HIDDEN);
    await request(nextX, next);
    expect(await listed(next)).toEqual([]);
  });

  it("does not count a held request that S never saw as a use of its account", async () => {
    const answer = async (late: boolean) => {
      const x = await person();
      const phone = randomUUID();
      const old = await person(phone);
      const s = await account(phone);
      if (late) await block(x, old);
      await request(x, s);
      await block(s, x);
      await forgetLimits();
      return (await register(phone)).statusCode;
    };
    // 201 replaces a never-used account; 409 asks before a used one is closed.
    expect([await answer(true), await answer(false)]).toEqual([201, 409]);
  });
});
