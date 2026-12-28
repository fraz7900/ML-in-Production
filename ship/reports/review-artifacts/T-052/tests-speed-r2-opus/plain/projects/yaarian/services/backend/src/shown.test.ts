// T-048 S6 (design 5): an account without a sign-in is no longer shown to strangers, because nobody can answer them.
// Those who are connected with it notice nothing: for them a sign-out must not look like a block.
import { randomUUID } from "node:crypto";

import { EXISTING_ACCOUNT_HEADER, ExistingAccountValue, FriendRequest, RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { seedProfiles } from "./seed.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const HEADER = EXISTING_ACCOUNT_HEADER.toLowerCase();
const HIDDEN = [false, 404];
const SHOWN = [true, 200];

describe.skipIf(skipDbTests)("T-048 S6: who has no sign-in is not shown to strangers", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let redis: Redis;
  let handles = 0;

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
  beforeEach(forgetLimits);
  afterAll(async () => {
    await app?.close();
    await redis?.quit();
    await db?.close();
  });

  const handle = () => `sh_${String.fromCharCode(...[...String(++handles)].map((digit) => 97 + Number(digit)))}`;
  const register = (phone: string, name = handle(), close?: string) => app.inject({ method: "POST", url: "/v1/accounts",
    headers: close === undefined ? {} : { "close-account": close }, payload: { installId: phone, handle: name,
      clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
  const call = (user: RegisterResponse, method: HTTPMethods, url: string, payload?: object) => app.inject({
    method, url, headers: { authorization: `Bearer ${user.sessionToken}` }, ...(payload ? { payload } : {}) });
  const succeed = async (user: RegisterResponse, method: HTTPMethods, url: string, payload?: object) => {
    const response = await call(user, method, url, payload);
    expect(response.statusCode, `${method} ${url} ${response.body}`).toBeLessThan(300);
    return response;
  };
  // An account with a saved profile: a phone's first, or the next one, confirmed when the server asks.
  const person = async (phone: string = randomUUID(), profile = { interests: ["music"], languages: ["en"] }) => {
    await forgetLimits();
    let response = await register(phone);
    if (response.statusCode === 409) {
      response = await register(phone, handle(), ExistingAccountValue.parse(response.headers[HEADER]));
    }
    expect(response.statusCode, response.body).toBe(201);
    const user = RegisterResponse.parse(response.json());
    await succeed(user, "PUT", "/v1/me/profile", profile);
    return user;
  };
  const signOut = (user: RegisterResponse) => succeed(user, "DELETE", "/v1/session");
  const runOut = (user: RegisterResponse) => db.pool.query(
    "UPDATE sessions SET expires_at = clock_timestamp() - interval '1 second' WHERE account_id = $1", [user.accountId]);
  const asking = (from: RegisterResponse, to: RegisterResponse) =>
    call(from, "POST", "/v1/friend-requests", { to: to.accountId, introPromptId: "new_here" });
  const request = async (from: RegisterResponse, to: RegisterResponse) => {
    const response = await asking(from, to);
    expect(response.statusCode, response.body).toBe(201);
    return FriendRequest.parse(response.json()).id;
  };
  const act = (user: RegisterResponse, requestId: string, action: "accept" | "decline" | "cancel") =>
    succeed(user, "POST", `/v1/friend-requests/${requestId}/actions`, { requestId, action });
  const befriend = async (a: RegisterResponse, b: RegisterResponse) => act(b, await request(a, b), "accept");

  // The ids of every page of discovery for `query`, page after page, from `cursor` on.
  const pages = async (viewer: RegisterResponse, query: string, cursor: string | null = null) => {
    const ids: string[] = [];
    do {
      const next = cursor === null ? "" : `&cursor=${encodeURIComponent(cursor)}`;
      const page = (await succeed(viewer, "GET", `/v1/discovery?${query}${next}`)).json();
      ids.push(...page.items.map((item: { accountId: string }) => item.accountId));
      cursor = page.nextCursor;
    } while (cursor !== null);
    return ids;
  };
  // What `viewer` sees of `other`: in discovery, and the profile.
  const sees = async (viewer: RegisterResponse, other: RegisterResponse) => [
    (await pages(viewer, "languages=en&interests=music&limit=50")).includes(other.accountId),
    (await call(viewer, "GET", `/v1/profiles/${other.accountId}`)).statusCode];

  it.each([["signed out", signOut], ["run out", runOut]] as const)(
    "hides an account from a stranger once its sign-in is %s", async (_, end) => {
      const [stranger, other] = [await person(), await person()];
      // Connections of the stranger's own, to others, must not count for this one.
      await befriend(stranger, await person());
      await request(stranger, await person());
      expect(await sees(stranger, other)).toEqual(SHOWN);
      await end(other);
      expect(await sees(stranger, other)).toEqual(HIDDEN);
      const refused = await asking(stranger, other);
      expect([refused.statusCode, refused.json()]).toEqual([404, { error: "not_found" }]);
    });

  it("shows a friend what it showed before: discovery, profile, chat and a new request", async () => {
    const [friend, other] = [await person(), await person()];
    await befriend(other, friend);
    const id = (await succeed(friend, "GET", "/v1/friendships")).json().items[0].id as string;
    const path = `/v1/friendships/${id}/messages`;
    const send = async () => (await call(friend, "POST", path, { friendshipId: id, text: "hello" })).statusCode;
    const view = async () => [await sees(friend, other), (await succeed(friend, "GET", "/v1/friendships")).json(),
      (await call(friend, "GET", path)).statusCode, await send(), (await asking(friend, other)).statusCode];
    const before = await view();
    await signOut(other);
    expect(await view()).toEqual(before);
    expect([before[0], before[4]]).toEqual([SHOWN, 409]);
  });

  it.each([["the sender of an ordinary request", "from the viewer"], ["the recipient of one", "to the viewer"],
    ["the sender of a held one", "held"]] as const)("shows %s what it showed before", async (_, kind) => {
    const phone = randomUUID();
    const viewer = await person();
    const old = await person(phone);
    // A held request: the viewer blocks the account that was closed, and writes to the one that followed it.
    const other = kind === "held" ? await person(phone) : old;
    if (kind === "held") await succeed(viewer, "POST", "/v1/blocks", { accountId: old.accountId });
    const id = kind === "to the viewer" ? await request(other, viewer) : await request(viewer, other);
    const view = async () => {
      const reply = await asking(viewer, other);
      const listed = (await succeed(viewer, "GET", "/v1/friend-requests")).json().items as FriendRequest[];
      return [await sees(viewer, other), reply.statusCode, reply.json(), listed.map((one) => one.status)];
    };
    const before = await view();
    await signOut(other);
    // The same for all three: a held request cannot be told from an ordinary one by a sign-out.
    expect(await view()).toEqual(before);
    expect(before).toEqual([SHOWN, 409, { error: "conflict" }, ["pending"]]);
    // Accepted by the design: a request that was sent before the sign-out can still be answered.
    if (kind === "to the viewer") await act(viewer, id, "accept");
  });

  it("no longer counts a request that was answered or ran out, or a friendship that was removed", async () => {
    const links: Array<[string, (viewer: RegisterResponse, other: RegisterResponse) => Promise<unknown>]> = [
      ["declined", async (viewer, other) => act(other, await request(viewer, other), "decline")],
      // It depends on the clock: the row still says pending until the sweep comes.
      ["ran out, not yet swept", async (viewer, other) => db.pool.query(
        "UPDATE friend_requests SET expires_at = clock_timestamp() - interval '1 second' WHERE id = $1",
        [await request(viewer, other)])],
      ["removed", async (viewer, other) => {
        await befriend(viewer, other);
        await db.pool.query("UPDATE friendships SET removed_at = clock_timestamp() WHERE $1 IN (account_a, account_b)",
          [other.accountId]);
      }],
    ];
    for (const [name, link] of links) {
      await forgetLimits();
      const [viewer, other] = [await person(), await person()];
      await link(viewer, other);
      await signOut(other);
      expect([name, await sees(viewer, other), (await asking(viewer, other)).statusCode]).toEqual([name, HIDDEN, 404]);
    }
  });

  it("leaves no gap and repeats nothing when somebody signs out between two pages", async () => {
    const profile = { interests: ["cricket"], languages: ["ur"] };
    const viewer = await person(randomUUID(), profile);
    const made = [];
    for (let index = 0; index < 6; index++) made.push(await person(randomUUID(), profile));
    const sorted = made.sort((a, b) => (a.accountId < b.accountId ? -1 : 1));
    const query = "languages=ur&interests=cricket&limit=2";
    const first = (await succeed(viewer, "GET", `/v1/discovery?${query}`)).json();
    expect(first.items.map((item: { accountId: string }) => item.accountId))
      .toEqual(sorted.slice(0, 2).map((user) => user.accountId));
    // One who was already on the first page, the one the cursor stands on, and one still to come.
    await signOut(sorted[1]!);
    await signOut(sorted[4]!);
    expect(await pages(viewer, query, first.nextCursor))
      .toEqual([sorted[2]!, sorted[3]!, sorted[5]!].map((user) => user.accountId));
  });

  it("gives the sample profiles a sign-in nobody has, once, and only to what is surely a sample", async () => {
    const signIns = async (where: string) => (await db.pool.query<{ handle: string; token_hash: string }>(`
      SELECT a.handle, s.token_hash FROM accounts a JOIN sessions s ON s.account_id = a.id
      WHERE ${where} ORDER BY a.handle, s.token_hash`)).rows;
    // A phone that registered one of the sample handles first, and signed out.
    const phones = RegisterResponse.parse((await register(randomUUID(), "chai_moth_7")).json());
    await signOut(phones);
    await seedProfiles(db.pool);
    const seeded = await signIns("a.handle LIKE 'chai\\_moth\\_%'");
    expect(seeded).toHaveLength(31);
    expect(new Set(seeded.map((one) => one.token_hash)).size).toBe(31);
    expect(seeded.map((one) => one.handle)).not.toContain("chai_moth_7");
    await seedProfiles(db.pool);
    expect(await signIns("a.handle LIKE 'chai\\_moth\\_%'")).toEqual(seeded);

    // Samples of an earlier seed have no sign-in: they get one. One with any sign-in, run out or not, gets no second.
    await db.pool.query("DELETE FROM sessions WHERE account_id IN (SELECT id FROM accounts WHERE handle = 'chai_moth_1')");
    await db.pool.query(`UPDATE sessions SET expires_at = clock_timestamp() - interval '1 second'
      WHERE account_id IN (SELECT id FROM accounts WHERE handle = 'chai_moth_2')`);
    await seedProfiles(db.pool);
    expect((await signIns("a.handle = 'chai_moth_1'")).length).toBe(1);
    expect(await signIns("a.handle = 'chai_moth_2'")).toEqual(seeded.filter((one) => one.handle === "chai_moth_2"));

    const viewer = await person();
    const { rows: [sample] } = await db.pool.query<{ id: string }>("SELECT id FROM accounts WHERE handle = 'chai_moth_1'");
    expect((await call(viewer, "GET", `/v1/profiles/${sample!.id}`)).statusCode).toBe(200);
  });
});
