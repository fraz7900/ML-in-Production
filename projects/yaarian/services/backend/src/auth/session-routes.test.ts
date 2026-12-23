import { createHash, randomBytes, randomUUID } from "node:crypto";

import { Friendship, RenewSessionResponse, type RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "../app.js";
import { DAY_MS } from "../config.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import * as sessionLookup from "./session-lookup.js";

const TERMS = "2026-12-16";
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const makeToken = () => `yr1_${randomBytes(32).toString("base64url")}`;

describe.skipIf(skipDbTests)("T-033 S2 session renewal and sign-out (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  let logs: string[];
  let counter = 0;

  beforeAll(async () => {
    logs = [];
    db = await isolatedDatabase();
    app = buildApp({ ...db, redisPrefix: `${db.redisPrefix}:session-routes`, log: (line) => logs.push(line) });
    port = await startServer(app, 0);
  }, 15_000);

  afterAll(async () => {
    await app?.close();
    await db?.close();
  }, 15_000);

  function send(method: HTTPMethods, url: string, token?: string, payload?: object) {
    return app.inject({
      method,
      url,
      ...(payload ? { payload } : {}),
      ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
    });
  }

  async function registerUser(prefix: string): Promise<RegisterResponse> {
    counter += 1;
    const res = await send("POST", "/v1/accounts", undefined, {
      installId: randomUUID(),
      handle: `${prefix}_${counter}`,
      clientVersion: "1.0.0",
      acceptedTermsVersion: TERMS,
      declaredAdult: true,
    });
    expect(res.statusCode).toBe(201);
    const user = res.json() as RegisterResponse;
    const profileRes = await send("PUT", "/v1/me/profile", user.sessionToken, {
      interests: ["cricket"],
      languages: ["en"],
    });
    expect(profileRes.statusCode).toBe(200);
    return user;
  }

  async function insertSession(accountId: string, interval = "10 days"): Promise<string> {
    const token = makeToken();
    await db.pool.query(
      "INSERT INTO sessions (token_hash, account_id, expires_at) VALUES ($1, $2, clock_timestamp() + $3::interval)",
      [sha256(token), accountId, interval],
    );
    return token;
  }

  async function sessionExpiry(tokenHash: string): Promise<Date | undefined> {
    const row = (await db.pool.query<{ expires_at: Date }>(
      "SELECT expires_at FROM sessions WHERE token_hash = $1",
      [tokenHash],
    )).rows[0];
    return row?.expires_at;
  }

  async function dbClock(): Promise<Date> {
    return (await db.pool.query<{ now: Date }>("SELECT clock_timestamp() AS now")).rows[0]!.now;
  }

  async function waitForBlockedBy(holderPid: number): Promise<void> {
    await vi.waitFor(async () => {
      const blocked = (await db.pool.query<{ pid: number }>(
        "SELECT pid FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))",
        [holderPid],
      )).rows;
      expect(blocked.length).toBeGreaterThan(0);
    }, { timeout: 5_000, interval: 10 });
  }

  function openSocket(token: string): Promise<{ socket: WebSocket; messages: string[]; closed: Promise<number> }> {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", token]);
    const messages: string[] = [];
    const closed = new Promise<number>((resolve) => {
      socket.addEventListener("close", (event) => resolve(event.code), { once: true });
    });
    socket.addEventListener("message", (event) => messages.push(String(event.data)));
    return new Promise((resolve, reject) => {
      socket.addEventListener("open", () => resolve({ socket, messages, closed }), { once: true });
      socket.addEventListener("error", () => reject(new Error("socket open failed")), { once: true });
    });
  }

  it("1. renews a session close to expiry to 365 days from database now and keeps the same token usable", async () => {
    const user = await registerUser("renew_ok");
    const tokenHash = sha256(user.sessionToken);
    await db.pool.query(
      "UPDATE sessions SET expires_at = clock_timestamp() + interval '1 day' WHERE token_hash = $1",
      [tokenHash],
    );
    const oldExpiry = (await sessionExpiry(tokenHash))!;

    const before = await dbClock();
    const res = await send("POST", "/v1/session/renew", user.sessionToken);
    const after = await dbClock();

    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const raw = res.json() as Record<string, unknown>;
    expect(Object.keys(raw)).toEqual(["expiresAt"]);
    const body = RenewSessionResponse.parse(raw);

    const renewedAt = new Date(body.expiresAt).getTime();
    expect(renewedAt).toBeGreaterThanOrEqual(before.getTime() + 365 * DAY_MS - 1_000);
    expect(renewedAt).toBeLessThanOrEqual(after.getTime() + 365 * DAY_MS + 1_000);
    expect(renewedAt).toBeGreaterThan(oldExpiry.getTime() + 28 * DAY_MS);

    const stored = await sessionExpiry(tokenHash);
    expect(stored?.toISOString()).toBe(body.expiresAt);

    const profile = await send("GET", "/v1/me/profile", user.sessionToken);
    expect(profile.statusCode).toBe(200);
  });

  it("1b. keeps the renewed session usable over REST after its original expiry has passed", async () => {
    const user = await registerUser("renew_past");
    const originalExpiry = (await db.pool.query<{ expiry: string }>(
      "UPDATE sessions SET expires_at = clock_timestamp() + interval '1 second' WHERE token_hash = $1 RETURNING expires_at::text AS expiry",
      [sha256(user.sessionToken)],
    )).rows[0]!.expiry;

    expect((await send("POST", "/v1/session/renew", user.sessionToken)).statusCode).toBe(200);

    await vi.waitFor(async () => {
      const { passed } = (await db.pool.query<{ passed: boolean }>(
        "SELECT clock_timestamp() > $1::timestamptz AS passed",
        [originalExpiry],
      )).rows[0]!;
      expect(passed).toBe(true);
    }, { timeout: 3_000, interval: 50 });

    expect((await send("GET", "/v1/me/profile", user.sessionToken)).statusCode).toBe(200);
  });

  it("2. signs out only the current session and leaves a second session of the same account usable", async () => {
    const user = await registerUser("signout");
    const secondToken = await insertSession(user.accountId, "10 days");

    const signOut = await send("DELETE", "/v1/session", user.sessionToken);
    expect(signOut.statusCode).toBe(204);
    expect(signOut.body).toBe("");
    expect(signOut.headers["cache-control"]).toBe("no-store");

    expect(await sessionExpiry(sha256(user.sessionToken))).toBeUndefined();
    expect(await sessionExpiry(sha256(secondToken))).toBeInstanceOf(Date);

    expect((await send("GET", "/v1/me/profile", user.sessionToken)).statusCode).toBe(401);
    expect((await send("POST", "/v1/session/renew", user.sessionToken)).statusCode).toBe(401);
    expect((await send("DELETE", "/v1/session", user.sessionToken)).statusCode).toBe(401);

    expect((await send("GET", "/v1/me/profile", secondToken)).statusCode).toBe(200);
    const renewSecond = await send("POST", "/v1/session/renew", secondToken);
    expect(renewSecond.statusCode).toBe(200);
    expect(RenewSessionResponse.parse(renewSecond.json()).expiresAt).toBeTruthy();
  });

  it("3. rejects renewal of an expired session and leaves the row unchanged, including expiry between check and UPDATE", async () => {
    const user = await registerUser("expired");
    const tokenHash = sha256(user.sessionToken);
    await db.pool.query(
      "UPDATE sessions SET expires_at = clock_timestamp() - interval '1 minute' WHERE token_hash = $1",
      [tokenHash],
    );
    const alreadyExpired = (await sessionExpiry(tokenHash))!;

    const res = await send("POST", "/v1/session/renew", user.sessionToken);
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "unauthorized" });
    expect((await sessionExpiry(tokenHash))?.toISOString()).toBe(alreadyExpired.toISOString());

    expect((await send("DELETE", "/v1/session", user.sessionToken)).statusCode).toBe(401);
    expect((await send("POST", "/v1/session/renew", makeToken())).statusCode).toBe(401);
    expect((await send("DELETE", "/v1/session")).statusCode).toBe(401);

    // Race: session expires between lookupSession and the UPDATE statement itself.
    const racingUser = await registerUser("expire_race");
    const racingHash = sha256(racingUser.sessionToken);
    let expiredBetween: Date | undefined;
    let paused = false;
    const originalLookup = sessionLookup.lookupSession;
    const spy = vi.spyOn(sessionLookup, "lookupSession").mockImplementation(async (...args) => {
      const session = await originalLookup(...args);
      if (args[1] === racingHash && session) {
        paused = true;
        const row = (await db.pool.query<{ expires_at: Date }>(
          "UPDATE sessions SET expires_at = clock_timestamp() - interval '5 minutes' WHERE token_hash = $1 RETURNING expires_at",
          [racingHash],
        )).rows[0]!;
        expiredBetween = row.expires_at;
      }
      return session;
    });
    try {
      const raced = await send("POST", "/v1/session/renew", racingUser.sessionToken);
      expect(paused).toBe(true);
      expect(raced.statusCode).toBe(401);
      expect(raced.json()).toEqual({ error: "unauthorized" });
      expect((await sessionExpiry(racingHash))?.toISOString()).toBe(expiredBetween!.toISOString());
    } finally {
      spy.mockRestore();
    }
  });

  it("4. never leaves a usable session when renewal races with sign-out in either order", async () => {
    // Order A: sign-out holds the row delete uncommitted; renewal blocks on UPDATE and must answer 401 after COMMIT.
    const userA = await registerUser("race_a");
    const hashA = sha256(userA.sessionToken);
    const holderA = await db.pool.connect();
    try {
      await holderA.query("BEGIN");
      const pidA = (await holderA.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      await holderA.query("DELETE FROM sessions WHERE token_hash = $1", [hashA]);

      const renewPromise = send("POST", "/v1/session/renew", userA.sessionToken);
      await waitForBlockedBy(pidA);
      await holderA.query("COMMIT");

      const renewRes = await renewPromise;
      expect(renewRes.statusCode).toBe(401);
      expect(await sessionExpiry(hashA)).toBeUndefined();
      expect((await send("GET", "/v1/me/profile", userA.sessionToken)).statusCode).toBe(401);
    } finally {
      await holderA.query("ROLLBACK").catch(() => undefined);
      holderA.release();
    }

    // Order B: renewal holds the row update uncommitted; sign-out blocks on DELETE and must answer 204 after COMMIT.
    const userB = await registerUser("race_b");
    const hashB = sha256(userB.sessionToken);
    const holderB = await db.pool.connect();
    try {
      await holderB.query("BEGIN");
      const pidB = (await holderB.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      await holderB.query(
        "UPDATE sessions SET expires_at = clock_timestamp() + interval '30 days' WHERE token_hash = $1",
        [hashB],
      );

      const signOutPromise = send("DELETE", "/v1/session", userB.sessionToken);
      await waitForBlockedBy(pidB);
      await holderB.query("COMMIT");

      const signOutRes = await signOutPromise;
      expect(signOutRes.statusCode).toBe(204);
      expect(await sessionExpiry(hashB)).toBeUndefined();
      expect((await send("GET", "/v1/me/profile", userB.sessionToken)).statusCode).toBe(401);
      expect((await send("POST", "/v1/session/renew", userB.sessionToken)).statusCode).toBe(401);
    } finally {
      await holderB.query("ROLLBACK").catch(() => undefined);
      holderB.release();
    }
  });

  it("5. keeps an open socket alive and receiving events on renewal, and closes only the signed-out session's socket", async () => {
    const a = await registerUser("ws_a");
    const b = await registerUser("ws_b");
    const c = await registerUser("ws_c");
    const secondToken = await insertSession(a.accountId, "10 days");

    const ws1 = await openSocket(a.sessionToken);
    const ws2 = await openSocket(secondToken);
    try {
      const renewRes = await send("POST", "/v1/session/renew", a.sessionToken);
      expect(renewRes.statusCode).toBe(200);

      // Trigger a real event delivered to account A.
      const req1 = await send("POST", "/v1/friend-requests", b.sessionToken, {
        to: a.accountId,
        introPromptId: "new_here",
      });
      expect(req1.statusCode).toBe(201);

      await vi.waitFor(() => {
        expect(ws1.messages.length).toBe(1);
        expect(ws2.messages.length).toBe(1);
      }, { timeout: 5_000 });
      expect(ws1.socket.readyState).toBe(WebSocket.OPEN);
      expect(ws2.socket.readyState).toBe(WebSocket.OPEN);

      // Sign out session 1 only.
      const signOut = await send("DELETE", "/v1/session", a.sessionToken);
      expect(signOut.statusCode).toBe(204);

      expect(await ws1.closed).toBe(1008);
      expect(ws2.socket.readyState).toBe(WebSocket.OPEN);

      // Trigger a second real event delivered to account A; session 2's socket still receives it.
      const req2 = await send("POST", "/v1/friend-requests", c.sessionToken, {
        to: a.accountId,
        introPromptId: "new_here",
      });
      expect(req2.statusCode).toBe(201);

      await vi.waitFor(() => {
        expect(ws2.messages.length).toBe(2);
      }, { timeout: 5_000 });
      expect(ws2.socket.readyState).toBe(WebSocket.OPEN);
    } finally {
      ws1.socket.close();
      ws2.socket.close();
    }
  });

  it("6. limits renewal to 10 per minute per account, leaves sign-out unlimited, and refuses suspended/banned accounts", async () => {
    const a = await registerUser("limit_a");
    const b = await registerUser("limit_b");

    for (let i = 0; i < 10; i += 1) {
      expect((await send("POST", "/v1/session/renew", a.sessionToken)).statusCode).toBe(200);
    }
    const limited = await send("POST", "/v1/session/renew", a.sessionToken);
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toEqual({ error: "rate_limited" });

    // Other account still has its own budget.
    expect((await send("POST", "/v1/session/renew", b.sessionToken)).statusCode).toBe(200);

    // Sign-out has no limit even when renewal is exhausted.
    expect((await send("DELETE", "/v1/session", a.sessionToken)).statusCode).toBe(204);

    // Suspended and banned accounts cannot renew and their expiry stays unchanged.
    const bHash = sha256(b.sessionToken);
    const beforeSuspend = (await sessionExpiry(bHash))!;
    await db.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [b.accountId]);
    expect((await send("POST", "/v1/session/renew", b.sessionToken)).statusCode).toBe(401);
    expect((await sessionExpiry(bHash))?.toISOString()).toBe(beforeSuspend.toISOString());

    await db.pool.query("UPDATE accounts SET status = 'banned' WHERE id = $1", [b.accountId]);
    expect((await send("POST", "/v1/session/renew", b.sessionToken)).statusCode).toBe(401);
    expect((await sessionExpiry(bHash))?.toISOString()).toBe(beforeSuspend.toISOString());
  });

  it("7. never writes a session token or its hash to any log line or non-registration reply", async () => {
    logs.length = 0;
    const user = await registerUser("noleak");
    const token = user.sessionToken;
    const tokenHash = sha256(token);

    const other = await registerUser("noleak_peer");
    const ws = await openSocket(token);
    const replies = [await send("POST", "/v1/session/renew", token)];
    try {
      expect((await send("POST", "/v1/friend-requests", other.sessionToken, {
        to: user.accountId,
        introPromptId: "new_here",
      })).statusCode).toBe(201);
      await vi.waitFor(() => {
        expect(ws.messages.length).toBeGreaterThan(0);
      }, { timeout: 5_000 });
      replies.push(await send("DELETE", "/v1/session", token));
      await ws.closed;
    } finally {
      ws.socket.close();
    }
    replies.push(await send("POST", "/v1/session/renew", token));
    expect(replies.map((res) => res.statusCode)).toEqual([200, 204, 401]);
    for (const res of replies) {
      expect(res.body).not.toContain(token);
      expect(res.body).not.toContain(tokenHash);
      const headers = JSON.stringify(res.headers);
      expect(headers).not.toContain(token);
      expect(headers).not.toContain(tokenHash);
    }
    // The selected subprotocol is the one handshake reply header a client can read.
    for (const received of [ws.socket.protocol, ...ws.messages]) {
      expect(received).not.toContain(token);
      expect(received).not.toContain(tokenHash);
    }
    expect(logs.length).toBeGreaterThan(0);
    for (const line of logs) {
      expect(line).not.toContain(token);
      expect(line).not.toContain(tokenHash);
    }
  });

  it("8. keeps room-token minting working for the accepting session after renewal, and refuses it after sign-out", async () => {
    const caller = await registerUser("call_c");
    const callee = await registerUser("call_d");
    const secondToken = await insertSession(callee.accountId, "10 days");

    const friendReq = await send("POST", "/v1/friend-requests", caller.sessionToken, {
      to: callee.accountId,
      introPromptId: "new_here",
    });
    expect(friendReq.statusCode).toBe(201);
    const requestId = (friendReq.json() as { id: string }).id;
    expect((await send("POST", `/v1/friend-requests/${requestId}/actions`, callee.sessionToken, {
      requestId,
      action: "accept",
    })).statusCode).toBe(200);

    const list = (await send("GET", "/v1/friendships", caller.sessionToken)).json() as { items: Friendship[] };
    const friendshipId = Friendship.parse(list.items.find((f) => f.friend === callee.accountId)).id;
    await db.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [friendshipId]);
    for (const who of [caller, callee]) {
      expect((await send("POST", `/v1/friendships/${friendshipId}/messages`, who.sessionToken, {
        friendshipId,
        text: "hello",
      })).statusCode).toBe(201);
    }
    expect((await send("PUT", `/v1/friendships/${friendshipId}/call-consent`, caller.sessionToken, {
      friendshipId,
      enabled: true,
    })).statusCode).toBe(200);
    expect((await send("PUT", `/v1/friendships/${friendshipId}/call-consent`, callee.sessionToken, {
      friendshipId,
      enabled: true,
    })).json()).toMatchObject({ mutual: true });

    const created = await send("POST", "/v1/calls", caller.sessionToken, { friendshipId });
    expect(created.statusCode).toBe(201);
    const callId = (created.json() as { id: string }).id;

    expect((await send("POST", `/v1/calls/${callId}/actions`, callee.sessionToken, {
      callId,
      action: "accept",
    })).statusCode).toBe(200);

    // Before renewal: accepting session can mint its room token; another session of the same account cannot.
    expect((await send("POST", `/v1/calls/${callId}/token`, callee.sessionToken)).statusCode).toBe(200);
    expect((await send("POST", `/v1/calls/${callId}/token`, secondToken)).statusCode).toBe(403);

    // After renewal: accepting session can still mint its room token.
    expect((await send("POST", "/v1/session/renew", callee.sessionToken)).statusCode).toBe(200);
    expect((await send("POST", `/v1/calls/${callId}/token`, callee.sessionToken)).statusCode).toBe(200);

    // After sign-out: accepting session cannot mint its room token, and the other session still cannot either.
    expect((await send("DELETE", "/v1/session", callee.sessionToken)).statusCode).toBe(204);
    expect((await send("POST", `/v1/calls/${callId}/token`, callee.sessionToken)).statusCode).toBe(401);
    expect((await send("POST", `/v1/calls/${callId}/token`, secondToken)).statusCode).toBe(403);
  });

  it("9. leaves other sessions of the same account unchanged, shares the limit per account, and refuses 429 before updating", async () => {
    const user = await registerUser("per_acct");
    const otherToken = await insertSession(user.accountId, "10 days");
    const otherHash = sha256(otherToken);
    const otherBefore = (await sessionExpiry(otherHash))!.toISOString();

    expect((await send("POST", "/v1/session/renew", user.sessionToken)).statusCode).toBe(200);
    expect((await sessionExpiry(otherHash))?.toISOString()).toBe(otherBefore);

    for (let i = 1; i < 10; i += 1) {
      expect((await send("POST", "/v1/session/renew", user.sessionToken)).statusCode).toBe(200);
    }
    const sharedLimited = await send("POST", "/v1/session/renew", otherToken);
    expect(sharedLimited.statusCode).toBe(429);
    expect(sharedLimited.json()).toEqual({ error: "rate_limited" });
    expect((await sessionExpiry(otherHash))?.toISOString()).toBe(otherBefore);
  });
});
