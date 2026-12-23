import { createHash, randomUUID } from "node:crypto";

import {
  CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, ExistingAccountValue, FriendRequest, RegisterResponse,
} from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { Redis } from "ioredis";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { buildApp, createAppPool } from "../app.js";
import { Delivery, EVENT_PROTOCOL } from "../delivery.js";
import { expireRequests } from "../friends.js";
import { PairLockScenario, tableLock, type Role } from "../pair-lock-harness.js";
import type { Services } from "../services.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { REGISTRATION_BUDGET_MS, registrar } from "./replace.js";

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

  it("asks before it closes a used account, and closes nothing for a value that names another one", async () => {
    const [mine, theirs] = [randomUUID(), randomUUID()];
    await use(await created(mine));
    await use(await created(theirs));
    const value = await asked(mine);
    expect(await asked(mine, await asked(theirs))).toBe(value);
  });

  it.each(["expired", "ended", "valid"])("closes it for its value, with the old sign-in %s", async (old) => {
    const phone = randomUUID();
    const first = await created(phone);
    await use(first);
    let socketClosed: Promise<unknown> = Promise.resolve();
    if (old === "expired") {
      await db.pool.query("UPDATE sessions SET expires_at = clock_timestamp() - interval '1 second' WHERE account_id = $1",
        [first.accountId]);
    } else if (old === "ended") {
      await succeed(first, "DELETE", "/v1/session");
    } else {
      const socket = new WebSocket(`${origin.replace("http", "ws")}/v1/events`, [EVENT_PROTOCOL, first.sessionToken]);
      socketClosed = new Promise((resolve) => socket.addEventListener("close", resolve, { once: true }));
      await new Promise((resolve, reject) => {
        socket.addEventListener("open", resolve, { once: true });
        socket.addEventListener("error", () => reject(new Error("websocket failed")), { once: true });
      });
    }
    const second = await created(phone, handle(), await asked(phone));
    await socketClosed;
    expect([await signedIn(first), await signedIn(second)]).toEqual([401, 200]);
    const [closed, living] = [await row(first.accountId), await row(second.accountId)];
    expect(closed).toMatchObject({ status: "closed", install_hash: null });
    expect(closed.closed_at).toBeInstanceOf(Date);
    expect(living).toMatchObject({ status: "active", line_id: closed.line_id, install_hash: sha256(phone) });
    expect(closed.line_id).not.toBeNull();
    // The closed account keeps its handle, so no stranger can pass as the old friend.
    // Neither a new phone nor another phone that replaces its own account.
    const another = randomUUID();
    await created(another);
    for (const stranger of [randomUUID(), another]) {
      expect((await refused(409, "conflict", stranger, first.handle)).headers[HEADER]).toBeUndefined();
    }
  });

  it("answers a late earlier registration with 409 once the new account is used, and keeps its sign-in", async () => {
    const phone = randomUUID();
    await use(await created(phone));
    const confirmed = await asked(phone);
    const second = await created(phone, handle(), confirmed);
    await use(second);

    // The first request of this phone, and the one that closed the first account, arrive once more.
    const forSecond = await asked(phone);
    expect(await asked(phone, confirmed)).toBe(forSecond);
    expect(forSecond).not.toBe(confirmed);
    expect(await signedIn(second)).toBe(200);
  });

  // F-T-048-142: the sign-in was still good when it was checked, and the account is closed before its own row is read.
  it.each([
    ["profile", "/v1/me/profile", "interests, languages"],
    ["call settings", "/v1/me/call-settings", "receive_calls"],
  ])("refuses a read of the own %s as an ended sign-in when the account is closed under it", async (_, url, read) => {
    const phone = randomUUID();
    const first = await created(phone);
    await use(first);
    const confirmed = await asked(phone);
    const query = db.pool.query.bind(db.pool) as (...args: unknown[]) => Promise<unknown>;
    let isReplaced = false;
    const spy = vi.spyOn(db.pool, "query").mockImplementation((async (...args: unknown[]) => {
      // The read of the own row itself, after the sign-in was checked. The handle is taken over too.
      if (!isReplaced && String(args[0]).includes(read)) {
        isReplaced = true;
        await created(phone, first.handle, confirmed);
      }
      return query(...args);
    }) as never);
    try {
      const during = await call(first, "GET", url);
      expect(isReplaced).toBe(true);
      const after = await call(first, "GET", url);
      expect([during.statusCode, during.json()]).toEqual([401, { error: "unauthorized" }]);
      expect([during.statusCode, during.json()]).toEqual([after.statusCode, after.json()]);
    } finally {
      spy.mockRestore();
    }
  });

  it("replaces a never-used account without a question, with the same handle, also after five lost replies", async () => {
    const phone = randomUUID();
    const name = handle();
    const made = [await created(phone, name)];
    for (let lost = 0; lost < 5; lost++) {
      await forgetLimits();
      // The own handle is found in any letter case (F-T-048-126).
      made.push(await created(phone, lost === 2 ? name.toUpperCase() : name));
    }
    const rows = await Promise.all(made.map((account) => row(account.accountId)));
    expect(rows.map((account) => account.status)).toEqual([...Array(5).fill("closed"), "active"]);
    expect(new Set(rows.map((account) => account.line_id)).size).toBe(1);
    expect(rows.map((account) => account.handle))
      .toEqual([...made.slice(0, 5).map((account) => `closed.${account.accountId}`), name]);
    expect(await signedIn(made[4]!)).toBe(401);
    // The handle stays this phone's: nobody else gets it, in any letter case, and is told no more than that.
    const stranger = await refused(409, "conflict", randomUUID(), name.toUpperCase());
    expect(stranger.headers[HEADER]).toBeUndefined();
  });

  it("asks for each kind of use alone, and for nothing that somebody else did", async () => {
    type Use = (mine: RegisterResponse, other: RegisterResponse) => Promise<unknown>;
    const uses: Record<string, Use> = {
      "a saved profile": (mine) => use(mine),
      "a sent request, cancelled since": async (mine, other) => act(mine, await request(mine, other), "cancel"),
      "an accepted request": async (mine, other) => act(mine, await request(other, mine), "accept"),
      "a declined request": async (mine, other) => act(mine, await request(other, mine), "decline"),
      "a report": (mine, other) => report(mine, other),
    };
    const others: Record<string, Use> = {
      "a received request": (mine, other) => request(other, mine),
      "a received request, cancelled": async (mine, other) => act(other, await request(other, mine), "cancel"),
      "a report about it": (mine, other) => report(other, mine),
    };
    for (const [name, done] of Object.entries({ ...uses, ...others })) {
      await forgetLimits();
      const phone = randomUUID();
      await done(await created(phone), await created());
      expect([name, (await register(phone, handle())).statusCode]).toEqual([name, name in uses ? 409 : 201]);
    }
  });

  it("gives a suspended and a banned phone the same 403, used or not, with or without a value", async () => {
    for (const status of ["suspended", "banned"]) {
      const [used, unused] = [randomUUID(), randomUUID()];
      const account = await created(used);
      await use(account);
      const value = await asked(used);
      const fresh = await created(unused);
      await db.pool.query("UPDATE accounts SET status = $1 WHERE id = ANY($2)",
        [status, [account.accountId, fresh.accountId]]);
      await refused(403, "suspended", used);
      await refused(403, "suspended", used, handle(), value);
      await refused(403, "suspended", unused);
    }
  });

  it("closes nothing when the handle belongs to a stranger, and sends no value", async () => {
    const taken = handle();
    await created(randomUUID(), taken);
    const [used, unused] = [randomUUID(), randomUUID()];
    const account = await created(used);
    await use(account);
    const fresh = await created(unused);
    for (const [phone, value] of [[used, await asked(used)], [unused, undefined]] as const) {
      expect((await refused(409, "conflict", phone, taken, value)).headers[HEADER]).toBeUndefined();
    }
    expect([await signedIn(account), await signedIn(fresh)]).toEqual([200, 200]);
  });

  it("shows a friend of the closed account what a block by it shows", async () => {
    const seen = async (end: "closing" | "block") => {
      const phone = randomUUID();
      const [friend, other] = [await created(), await created(phone)];
      await use(friend);
      await use(other);
      await act(other, await request(friend, other), "accept");
      const friendship = (await succeed(friend, "GET", "/v1/friendships")).json().items[0].id as string;
      const path = `/v1/friendships/${friendship}/messages`;
      await succeed(friend, "POST", path, { friendshipId: friendship, text: "hello" });
      if (end === "closing") await created(phone, handle(), await asked(phone));
      else await succeed(other, "POST", "/v1/blocks", { accountId: friend.accountId });
      const views = [await call(friend, "GET", "/v1/friendships"),
        await call(friend, "GET", `/v1/profiles/${other.accountId}`), await call(friend, "GET", path),
        await call(friend, "POST", path, { friendshipId: friendship, text: "still there?" })];
      const found = await succeed(friend, "GET", "/v1/discovery?languages=en&interests=music");
      expect(found.body).not.toContain(other.accountId);
      return views.map((view) => [view.statusCode, view.json()]);
    };
    const closed = await seen("closing");
    expect(closed).toEqual(await seen("block"));
    expect(closed.map(([status]) => status)).toEqual([200, 404, 404, 404]);
  });

  it("keeps the value out of the log and the database, and refuses a malformed one before reading either", async () => {
    const lines: string[] = [];
    const pool = new Pool({ connectionString: db.config.DATABASE_URL });
    const logged = buildApp({ ...db, pool, log: (line: string) => lines.push(line) });
    try {
      const phone = randomUUID();
      const account = await created(phone);
      await use(account);
      const value = String((await register(phone, handle(), undefined, logged)).headers[HEADER]);
      expect([sha256(account.accountId, "base64url"), sha256(account.accountId)]).not.toContain(value);
      const reads = [vi.spyOn(pool, "connect"), vi.spyOn(pool, "query")];
      for (const malformed of ["", "abc", `${value}A`, value.slice(1), value.replace(/.$/, "*"), `${value}, ${value}`]) {
        const response = await register(phone, handle(), malformed, logged);
        expect([malformed, response.statusCode, response.json()]).toEqual([malformed, 400, { error: "invalid_request" }]);
      }
      for (const read of reads) expect(read).not.toHaveBeenCalled();
      vi.restoreAllMocks();
      expect((await register(phone, handle(), value, logged)).statusCode).toBe(201);
      expect(lines.length).toBeGreaterThan(0);
      expect(lines.join("\n")).not.toContain(value);
      expect(JSON.stringify(await written())).not.toContain(value);
    } finally {
      await logged.close();
      await pool.end();
    }
  });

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

  // The registrations of a server without the HTTP route, for a budget shorter than the route's.
  const serving = (pool: Pool) => ({ pool, config: { ...db.config, DISCOVERY_CURSOR_SECRET: "s".repeat(32) },
    delivery: new Delivery(undefined, () => undefined) }) as unknown as Services;
  const directly = () => registrar(serving(db.pool));

  it("gives up after its budget while somebody else replaces, writes nothing, and works the next time", async () => {
    expect(REGISTRATION_BUDGET_MS).toBe(5_000);
    const phone = randomUUID();
    const account = await created(phone);
    const input = { installHash: sha256(phone), handle: handle(), clientVersion: "1.0.0",
      termsVersion: "2026-12-16", closeAccount: undefined };
    const register = directly();
    const { signal } = new AbortController();
    const before = await written();
    // Every suite of the test database shares this key, so it is held for a moment only.
    const other = await holding(db.pool, REPLACEMENT_KEY);
    try {
      await expect(register(input, signal, 300)).rejects.toMatchObject({ code: "internal" });
      expect(await written()).toEqual(before);
      // A phone that has no account does not wait for it.
      await created();
    } finally {
      await other.commit();
    }
    expect((await register(input, signal)).kind).toBe("created");
    expect(await signedIn(account)).toBe(401);
  });

  it("makes one living account of two first registrations at once, and calls neither handle taken", () =>
    scenario(async (s) => {
      const phone = randomUUID();
      const hold = await s.hold(s.role("holder"), ["LOCK TABLE sessions IN SHARE ROW EXCLUSIVE MODE"]);
      const first = await start(s, s.role("first"), phone, s.role("holder"));
      const second = await start(s, s.role("second"), phone, s.role("first"));
      await hold.release();
      const replies = [await first.promise, await second.promise];
      expect(replies.map((reply) => reply.statusCode)).toEqual([201, 201]);
      const [a, b] = replies.map((reply) => RegisterResponse.parse(reply.json()));
      expect([(await row(a!.accountId)).status, (await row(b!.accountId)).status]).toEqual(["closed", "active"]);
      expect([await signedIn(a!), await signedIn(b!)]).toEqual([401, 200]);
    }));

  it("begins again when a profile is saved while it waits behind an event being sent", () => scenario(async (s) => {
    const phone = randomUUID();
    const account = await created(phone);
    // Delivery holds the sign-in FOR SHARE while it sends.
    const event = await s.hold(s.role("event"),
      [["SELECT 1 FROM sessions WHERE account_id = $1 FOR SHARE", [account.accountId]]]);
    const replacement = await start(s, s.role("new"), phone, s.role("event"));
    await use(account);
    await event.release();
    const reply = await replacement.promise;
    expect([reply.statusCode, typeof reply.headers[HEADER]]).toEqual([409, "string"]);
    expect((await row(account.accountId)).status).toBe("active");
    expect(await signedIn(account)).toBe(200);
  }));

  it("lets a renewal and a sign-out wait for it, and refuses the renewal", () => scenario(async (s) => {
    const phone = randomUUID();
    const account = await created(phone);
    // Holds the account row, so the replacement stops after it has deleted the sign-in.
    const hold = await s.hold(s.role("holder"),
      [["SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [account.accountId]]]);
    const replacement = await start(s, s.role("new"), phone, s.role("holder"));
    const renewal = await s.park(s.role("renew"), () => s.send(s.role("renew"), "POST", "/v1/session/renew", account));
    const signOut = await s.park(s.role("out"), () => s.send(s.role("out"), "DELETE", "/v1/session", account));
    await hold.release();
    expect([(await replacement.promise).statusCode, (await renewal.promise).statusCode,
      (await signOut.promise).statusCode]).toEqual([201, 401, 204]);
  }));

  it.each([
    ["sends a request", 409, (account: string, other: string): [string, string[]] => [`INSERT INTO friend_requests
      (id, sender, recipient, intro_prompt_id, created_at, expires_at)
      VALUES ($1, $2, $3, 'new_here', now(), now() + interval '1 day')`, [`freq_${randomUUID()}`, account, other]]],
    ["is banned", 403, (account: string): [string, string[]] =>
      ["UPDATE accounts SET status = 'banned' WHERE id = $1", [account]]],
  ])("waits for what the account is doing, and judges it afterwards: it %s", (_, status, action) =>
    scenario(async (s) => {
      const phone = randomUUID();
      const [account, other] = [await created(phone), await created()];
      const busy = await holding(s.role("action").pool, SHARE_KEY, [account.accountId]);
      const replacement = await start(s, s.role("new"), phone, s.role("action"));
      await busy.client.query(...action(account.accountId, other.accountId));
      await busy.commit();
      expect((await replacement.promise).statusCode).toBe(status);
      expect((await row(account.accountId)).install_hash).toBe(sha256(phone));
    }));

  // The one change where the read before the keys would answer differently: the last UPDATE cannot catch a refusal.
  it("judges the account as it is once it holds the keys: a suspension lifted while it waited refuses no more", () =>
    scenario(async (s) => {
      const phone = randomUUID();
      const account = await created(phone);
      await db.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [account.accountId]);
      const busy = await holding(s.role("staff").pool, SHARE_KEY, [account.accountId]);
      const replacement = await start(s, s.role("new"), phone, s.role("staff"));
      await busy.client.query("UPDATE accounts SET status = 'active' WHERE id = $1", [account.accountId]);
      await busy.commit();
      expect((await replacement.promise).statusCode).toBe(201);
    }));

  it("begins a new transaction when the account is replaced under it, holding no key of the old one", () =>
    scenario(async (s) => {
      const phone = randomUUID();
      const first = await created(phone);
      const other = await holding(s.role("other").pool, REPLACEMENT_KEY);
      const replacement = await start(s, s.role("new"), phone, s.role("other"));
      // Another replacement, written by hand: the old account closed, a new one for the phone, not yet committed.
      await other.client.query(`UPDATE accounts SET status = 'closed', closed_at = now(), install_hash = NULL,
        line_id = gen_random_uuid() WHERE id = $1`, [first.accountId]);
      const next = `acct_${randomUUID()}`;
      const { rows: [made] } = await other.client.query<{ lock_seq: number }>(`INSERT INTO accounts
        (id, install_hash, handle, terms_version, declared_adult, line_id)
        SELECT $1, $2, $3, '2026-12-16', true, line_id FROM accounts WHERE id = $4 RETURNING lock_seq`,
      [next, sha256(phone), handle(), first.accountId]);
      const action = await s.hold(s.role("action"), [["SELECT pg_advisory_xact_lock_shared(0, $1)", [made!.lock_seq]]]);
      await other.commit();
      await s.waitBlocked(s.role("new"), s.role("action"), replacement);
      const { rows: keys } = await db.pool.query<{ key: string; granted: boolean }>(`
        SELECT l.classid || ',' || l.objid AS key, l.granted FROM pg_locks l JOIN pg_stat_activity a USING (pid)
        WHERE a.application_name = $1 AND l.locktype = 'advisory' ORDER BY l.objid`, [s.role("new").appName]);
      expect(keys).toEqual([{ key: "0,0", granted: true }, { key: `0,${made!.lock_seq}`, granted: false }]);
      await action.release();
      expect((await replacement.promise).statusCode).toBe(201);
      expect((await row(next)).status).toBe("closed");
    }));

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

  it("carries blocks, both ways, and restrictions to the new account and to the one after it", async () => {
    const phone = randomUUID();
    const [blocker, victim, first] = [await created(), await created(), await created(phone)];
    await block(blocker, first);
    await block(first, victim);
    await db.pool.query(`INSERT INTO call_kind_restrictions VALUES ($1, 'practice', '2027-01-31T00:00:00Z'),
      ($1, 'open', NULL)`, [first.accountId]);
    for (let turn = 0; turn < 2; turn++) {
      const next = await movedOn(phone);
      expect([await blocked(blocker, next), await blocked(next, victim)]).toEqual([true, true]);
      expect((await db.pool.query(`SELECT kind, restricted_until AS until FROM call_kind_restrictions
        WHERE account_id = $1 ORDER BY kind`, [next.accountId])).rows)
        .toEqual([{ kind: "open", until: null }, { kind: "practice", until: new Date("2027-01-31T00:00:00Z") }]);
      for (const [from, to] of [[blocker, next], [next, blocker], [victim, next], [next, victim]] as const) {
        expect((await asking(from, to)).statusCode).toBe(404);
      }
    }
  });

  it("copies a block that was under way while the phone registered", () => scenario(async (s) => {
    const phone = randomUUID();
    const [other, account] = [await created(), await created(phone)];
    const hold = await s.hold(s.role("holder"), [tableLock("blocks")]);
    const blocking = await s.park(s.role("other"),
      () => s.send(s.role("other"), "POST", "/v1/blocks", other, { accountId: account.accountId }));
    const replacement = await start(s, s.role("new"), phone, s.role("other"));
    await hold.release();
    expect((await blocking.promise).statusCode).toBe(204);
    const next = RegisterResponse.parse((await replacement.promise).json());
    expect(await blocked(other, next)).toBe(true);
  }));

  it("keeps two people blocked who are replaced at the same moment", () => scenario(async (s) => {
    const phones = [randomUUID(), randomUUID()] as const;
    const [one, two] = [await created(phones[0]), await created(phones[1])];
    await block(one, two);
    // Stops the first at its copy, with the second behind it.
    const hold = await s.hold(s.role("holder"), [tableLock("blocks")]);
    const first = await start(s, s.role("new"), phones[0], s.role("holder"));
    const second = await s.park(s.role("too"), send(s, s.role("too"), phones[1]), s.role("new"));
    await hold.release();
    const [a, b] = [await first.promise, await second.promise].map((reply) => RegisterResponse.parse(reply.json()));
    expect(await blocked(a!, b!)).toBe(true);
  }));

  it("makes no fourth used account of a phone within thirty days, and counts no lost reply", async () => {
    const [phone, other] = [randomUUID(), await created()];
    const made = [await created(phone)];
    for (let used = 0; used < 2; used++) {
      await request(made.at(-1)!, other);
      made.push(await movedOn(phone), await movedOn(phone), await movedOn(phone));
    }
    await request(made.at(-1)!, other);
    await forgetLimits();
    // Before the question: nobody is asked to give an account up and then refused.
    expect((await refused(429, "rate_limited", phone)).headers[HEADER]).toBeUndefined();
    await db.pool.query("UPDATE accounts SET created_at = now() - interval '31 days' WHERE id = $1",
      [made[0]!.accountId]);
    await movedOn(phone);
    // A suspended phone is told that, whatever the count.
    const again = await movedOn(phone);
    await use(again);
    await db.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [again.accountId]);
    await refused(403, "suspended", phone);
  });

  it("counts a declined request for the living account, and not for a closed one", async () => {
    // Closing declines what an account had received: that alone must not make an unused account count.
    const unused = randomUUID();
    const sender = await created();
    for (let turn = 0; turn < 4; turn++) {
      await forgetLimits();
      const account = turn === 0 ? await created(unused) : await movedOn(unused);
      await request(sender, account);
    }
    // Having declined one does make it a used account while it lives: it is asked about, and counted then.
    const phone = randomUUID();
    let account = await created(phone);
    for (let turn = 0; turn < 3; turn++) {
      await forgetLimits();
      await act(account, await request(await created(), account), "decline");
      await asked(phone);
      account = await movedOn(phone);
    }
    expect(account.accountId).toBeDefined();
  });

  const watch = async (user: RegisterResponse) => {
    const events: unknown[] = [];
    const socket = new WebSocket(`${origin.replace("http", "ws")}/v1/events`, [EVENT_PROTOCOL, user.sessionToken]);
    socket.addEventListener("message", (event) => events.push(JSON.parse(String(event.data))));
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error("websocket failed")), { once: true });
    });
    return { events, socket };
  };

  it("ends its pending requests as a block by it does, in what the other person reads and receives", async () => {
    const seen = async (end: "closing" | "block") => {
      await forgetLimits();
      const phone = randomUUID();
      const account = await created(phone);
      await use(account);
      const [receiver, late, asker] = [await created(), await created(), await created()];
      const cases = [
        { person: receiver, id: await request(account, receiver), action: "accept" as const },
        { person: late, id: await request(account, late), action: "accept" as const },
        { person: asker, id: await request(asker, account), action: "cancel" as const },
      ];
      await db.pool.query("UPDATE friend_requests SET expires_at = now() - interval '1 second' WHERE id = $1",
        [cases[1]!.id]);
      const watched = await Promise.all(cases.map(({ person }) => watch(person)));
      if (end === "closing") await movedOn(phone);
      else for (const { person } of cases) await block(account, person);
      await vi.waitFor(() => expect(watched.every(({ events }) => events.length > 0)).toBe(true));
      await new Promise((resolve) => setTimeout(resolve, 100));
      const views = [];
      for (const [index, { person, id, action }] of cases.entries()) {
        const view = JSON.stringify([watched[index]!.events,
          (await succeed(person, "GET", "/v1/friend-requests")).json(),
          (await call(person, "POST", `/v1/friend-requests/${id}/actions`, { requestId: id, action })).statusCode,
          (await asking(person, account)).statusCode]);
        watched[index]!.socket.close();
        views.push(view.replaceAll(id, "REQUEST").replaceAll(account.accountId, "ACCOUNT")
          .replaceAll(person.accountId, "PERSON").replace(/evt_[\w-]+/g, "EVENT")
          .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME"));
      }
      return views;
    };
    const closed = await seen("closing");
    expect(closed).toEqual(await seen("block"));
    expect(closed.map((view) => [JSON.parse(view)[0][0].request.status, JSON.parse(view)[2], JSON.parse(view)[3]]))
      .toEqual([["cancelled", 409, 404], ["expired", 409, 404], ["declined", 409, 404]]);
  });

  it("waits for the sweep that lets requests run out, and ends the rest", () => scenario(async (s) => {
    const phone = randomUUID();
    const account = await created(phone);
    const [first, second] = [await created(), await created()];
    const [overdue, open] = [await request(first, account), await request(second, account)];
    await db.pool.query("UPDATE friend_requests SET expires_at = now() - interval '1 second' WHERE id = $1", [overdue]);
    const sweep = await holding(s.role("sweep").pool, "SELECT 1");
    const unsent = Object.assign(() => undefined, { required: () => undefined });
    const told = vi.spyOn(Delivery.prototype, "event").mockResolvedValue();
    onTestFinished(() => told.mockRestore());
    let replacement: Awaited<ReturnType<typeof start>>;
    try {
      // The server's own sweep, which takes no account key, with its transaction still open.
      await expireRequests(sweep.client, unsent, null as never);
      replacement = await start(s, s.role("new"), phone, s.role("sweep"));
    } finally {
      await sweep.commit();
    }
    expect((await replacement.promise).statusCode).toBe(201);
    const { rows } = await db.pool.query("SELECT status FROM friend_requests WHERE id = ANY($1) ORDER BY id = $2",
      [[overdue, open], open]);
    expect(rows).toEqual([{ status: "expired" }, { status: "declined" }]);
    // The closing announces the open one only, once, and only to the other person (F-T-048-162, 164).
    await vi.waitFor(() => expect(told).toHaveBeenCalled());
    await new Promise((resolve) => setImmediate(resolve));
    expect(told.mock.calls.map(([to, event]) => [to, "request" in event ? event.request.id : event.type]))
      .toEqual([[[second.accountId], open]]);
  }));

  it("counts the wait for a slot in its time (F-T-048-161)", () => scenario(async (s) => {
    const phones = Array.from({ length: 3 }, () => randomUUID());
    for (const phone of phones) await created(phone);
    const role = s.role("new");
    const register = registrar(serving(role.pool));
    const { signal } = new AbortController();
    const replace = (phone: string, budgetMs: number) => register({ installHash: sha256(phone), handle: handle(),
      clientVersion: "1.0.0", termsVersion: "2026-12-16", closeAccount: undefined }, signal, budgetMs);
    const other = await holding(db.pool, REPLACEMENT_KEY);
    let answered = 0;
    const busy = phones.slice(0, 2).map((phone) => replace(phone, 5_000).finally(() => { answered++; }));
    try {
      await s.until("both slots on the key", async () => (await s.blockedBackends(role)).length === 2);
      await expect(replace(phones[2]!, 300)).rejects.toMatchObject({ code: "internal" });
      // It gave up on its own time, not when one of the two left a slot.
      expect(answered).toBe(0);
    } finally {
      await other.commit();
    }
    expect((await Promise.all(busy)).map((outcome) => outcome.kind)).toEqual(["created", "created"]);
  }));

  // Findings of the S3a review.
  it("keeps a phone refused that is banned by plain SQL after its account was judged (F-T-048-121)", () =>
    scenario(async (s) => {
      const phone = randomUUID();
      const account = await created(phone);
      const event = await s.hold(s.role("event"),
        [["SELECT 1 FROM sessions WHERE account_id = $1 FOR SHARE", [account.accountId]]]);
      const replacement = await start(s, s.role("new"), phone, s.role("event"));
      await db.pool.query("UPDATE accounts SET status = 'banned' WHERE id = $1", [account.accountId]);
      await event.release();
      expect([(await replacement.promise).statusCode, (await row(account.accountId)).status]).toEqual([403, "banned"]);
    }));

  const waitingOnLocks = async (appName: string) => (await db.pool.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'",
    [appName])).rows[0]!.n;

  it("lets two replacements take a connection, so that others are answered while more wait (F-T-048-122)", async () => {
    const appName = `slots_${db.redisPrefix}`.slice(0, 63);
    const pool = createAppPool(db.config.DATABASE_URL, 4, appName);
    const small = buildApp({ ...db, pool });
    try {
      const phones = Array.from({ length: 6 }, () => randomUUID());
      const accounts = [];
      for (const phone of phones) accounts.push(await created(phone));
      const reader = await created();
      // Something holds the first account's key for a while: its replacement waits, and all others wait behind it.
      const slow = await holding(db.pool, SHARE_KEY, [accounts[0]!.accountId]);
      const replace = (phone: string) => register(phone, handle(), undefined, small).then((reply) => reply.statusCode);
      const first = replace(phones[0]!);
      await vi.waitFor(async () => expect(await waitingOnLocks(appName)).toBe(1));
      const others = phones.slice(1).map(replace);
      await vi.waitFor(async () => expect(await waitingOnLocks(appName)).toBe(2));
      const uninvolved = await small.inject({ method: "GET", url: "/v1/me/call-settings",
        headers: { authorization: `Bearer ${reader.sessionToken}` } });
      const fresh = await register(randomUUID(), handle(), undefined, small);
      expect([uninvolved.statusCode, fresh.statusCode, await waitingOnLocks(appName)]).toEqual([200, 201, 2]);
      await slow.commit();
      expect(await Promise.all([first, ...others])).toEqual(Array(6).fill(201));
    } finally {
      await small.close();
      await pool.end();
    }
  });

  it("gives a slot back after a refusal and after a client hangs up", () => scenario(async (s) => {
    const role = s.role("new");
    const address = await role.app.listen({ host: "127.0.0.1", port: 0 });
    const hangUp = new AbortController();
    const post = (phone: string, name = handle()) => fetch(`${address}/v1/accounts`, { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify(body(phone, name)), signal: hangUp.signal })
      .then((reply) => reply.status, () => "hung up");
    const taken = handle();
    await created(randomUUID(), taken);
    const phones = Array.from({ length: 5 }, () => randomUUID());
    const accounts = [];
    for (const phone of phones) accounts.push(await created(phone));
    // Three refusals from inside a replacement: more than there are slots.
    for (let turn = 0; turn < 3; turn++) expect(await post(phones[0]!, taken)).toBe(409);

    const bothSlotsTaken = () => s.until("two replacements on a lock",
      async () => (await s.blockedBackends(role)).length === 2);
    const busy = await holding(db.pool, REPLACEMENT_KEY);
    const holders = [post(phones[0]!), post(phones[1]!)];
    await bothSlotsTaken();
    // This one waits for a slot. All three clients go away.
    const queued = post(phones[2]!);
    await new Promise((resolve) => setTimeout(resolve, 200));
    hangUp.abort();
    expect(await Promise.all([...holders, queued])).toEqual(Array(3).fill("hung up"));
    await new Promise((resolve) => setTimeout(resolve, 100));
    await busy.commit();
    // Both slots are free again: two more wait on the database at the same time.
    const again = await holding(db.pool, REPLACEMENT_KEY);
    const next = [3, 4].map((index) => register(phones[index]!, handle(), undefined, role.app).then((r) => r.statusCode));
    await bothSlotsTaken();
    await again.commit();
    expect(await Promise.all(next)).toEqual([201, 201]);
    // The one that hung up while it waited for a slot did not run.
    expect((await row(accounts[2]!.accountId)).status).toBe("active");
  }));

  it("counts its time for all attempts together (F-T-048-126)", async () => {
    const phone = randomUUID();
    const account = await created(phone);
    const input = { installHash: sha256(phone), handle: handle(), clientVersion: "1.0.0",
      termsVersion: "2026-12-16", closeAccount: undefined };
    const busy = await holding(db.pool, REPLACEMENT_KEY);
    const started = Date.now();
    const outcome = directly()(input, new AbortController().signal, 1_000).then(() => "done", (error: unknown) => error);
    await new Promise((resolve) => setTimeout(resolve, 600));
    // The account is replaced under it, and the key of the new one is held: the second attempt waits until time is up.
    await busy.client.query(`UPDATE accounts SET status = 'closed', closed_at = now(), install_hash = NULL,
      line_id = gen_random_uuid() WHERE id = $1`, [account.accountId]);
    const { rows: [made] } = await busy.client.query<{ lock_seq: number }>(`INSERT INTO accounts
      (id, install_hash, handle, terms_version, declared_adult, line_id)
      SELECT $1, $2, $3, '2026-12-16', true, line_id FROM accounts WHERE id = $4 RETURNING lock_seq`,
    [`acct_${randomUUID()}`, sha256(phone), handle(), account.accountId]);
    const action = await holding(db.pool, "SELECT pg_advisory_xact_lock_shared(0, $1)", [made!.lock_seq]);
    await busy.commit();
    expect(await outcome).toMatchObject({ code: "internal" });
    expect(Date.now() - started).toBeLessThan(1_450);
    await action.commit();
  });
});
