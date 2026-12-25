// PR #185 (T-033 S2) Opus review round 1. Copy to services/backend/src/auth/ and run:
//   npx vitest run src/auth/pr185-opus.test.ts
import { createHash, randomBytes, randomUUID } from "node:crypto";

import type { RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "../app.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { roomStub } from "../test-room-media.js";
import { Revocations } from "./revocations.js";
import * as sessionLookup from "./session-lookup.js";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const sleep = (ms: number) => new Promise((resolve) => { setTimeout(resolve, ms); });

describe.skipIf(skipDbTests)("PR #185 Opus probes", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  const logs: string[] = [];
  let counter = 0;

  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildApp({ ...db, redisPrefix: `${db.redisPrefix}:pr185`, media: roomStub().media, log: (line) => logs.push(line) });
    port = await startServer(app, 0);
  }, 15_000);
  afterAll(async () => { await app?.close(); await db?.close(); }, 15_000);

  const send = (method: HTTPMethods, url: string, token?: string, payload?: object) => app.inject({
    method, url, ...(payload ? { payload } : {}), ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
  });
  async function user(): Promise<RegisterResponse> {
    counter += 1;
    const res = await send("POST", "/v1/accounts", undefined, {
      installId: randomUUID(), handle: `opus_${counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true,
    });
    expect(res.statusCode).toBe(201);
    const made = res.json() as RegisterResponse;
    expect((await send("PUT", "/v1/me/profile", made.sessionToken, { interests: ["cricket"], languages: ["en"] })).statusCode).toBe(200);
    return made;
  }
  async function secondSession(accountId: string): Promise<string> {
    const token = `yr1_${randomBytes(32).toString("base64url")}`;
    await db.pool.query("INSERT INTO sessions VALUES ($1, $2, clock_timestamp() + interval '10 days')", [sha256(token), accountId]);
    return token;
  }
  const expireIn = (token: string, interval: string) =>
    db.pool.query("UPDATE sessions SET expires_at = clock_timestamp() + $2::interval WHERE token_hash = $1", [sha256(token), interval]);
  const expiry = async (token: string) => (await db.pool.query<{ expires_at: Date; live: boolean }>(
    "SELECT expires_at, expires_at > clock_timestamp() AS live FROM sessions WHERE token_hash = $1", [sha256(token)])).rows[0];
  async function blockedBy(pid: number) {
    await vi.waitFor(async () => {
      expect((await db.pool.query("SELECT 1 FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))", [pid])).rowCount).toBeGreaterThan(0);
    }, { timeout: 5_000, interval: 10 });
  }
  async function open(token: string) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", token]);
    let code: number | undefined;
    socket.addEventListener("close", (event) => { code = event.code; });
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("open failed")), { once: true });
    });
    return { socket, code: () => code };
  }

  it("A. a renewal that waits on delivery.ts's FOR SHARE row lock does not revive a session that expired during the wait", async () => {
    const { sessionToken: token } = await user();
    await expireIn(token, "700 milliseconds");
    const before = (await expiry(token))!.expires_at;
    const holder = await db.pool.connect();
    try {
      await holder.query("BEGIN");
      const pid = (await holder.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      // The exact statement of delivery.ts:420.
      await holder.query("SELECT 1 FROM sessions WHERE token_hash = $1 FOR SHARE", [sha256(token)]);
      const renewal = send("POST", "/v1/session/renew", token);
      await blockedBy(pid);
      await vi.waitFor(async () => expect((await expiry(token))!.live).toBe(false), { timeout: 3_000, interval: 20 });
      // The session is dead for everybody: other requests already get 401.
      expect((await send("GET", "/v1/me/profile", token)).statusCode).toBe(401);
      await holder.query("COMMIT");
      const reply = await renewal;
      const after = (await expiry(token))!;
      const usable = (await send("GET", "/v1/me/profile", token)).statusCode;
      expect({ renew: reply.statusCode, usable, moved: after.expires_at.getTime() !== before.getTime() })
        .toEqual({ renew: 401, usable: 401, moved: false });
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
    }
  });

  it("B. a socket outlives its old expiry after the time moved, and closes at the new one", async () => {
    const { sessionToken: token } = await user();
    await expireIn(token, "1500 milliseconds");
    const ws = await open(token);
    await sleep(200);
    await expireIn(token, "3 seconds");
    await sleep(2_000);
    expect(ws.code()).toBeUndefined();
    await vi.waitFor(() => expect(ws.code()).toBe(1008), { timeout: 3_000 });

    const renewed = await user();
    await expireIn(renewed.sessionToken, "1500 milliseconds");
    const live = await open(renewed.sessionToken);
    await sleep(200);
    expect((await send("POST", "/v1/session/renew", renewed.sessionToken)).statusCode).toBe(200);
    await sleep(2_000);
    expect(live.code()).toBeUndefined();
    live.socket.close();
  }, 15_000);

  it("C. a socket that is being opened while its session signs out is closed", async () => {
    const { sessionToken: token } = await user();
    const listen = Revocations.prototype.listen;
    const spy = vi.spyOn(Revocations.prototype, "listen").mockImplementation(async function (this: Revocations) {
      await listen.call(this);
      expect((await send("DELETE", "/v1/session", token)).statusCode).toBe(204);
    });
    try {
      const ws = await open(token);
      await vi.waitFor(() => expect(ws.code()).toBe(1008), { timeout: 3_000 });
    } finally {
      spy.mockRestore();
    }
  });

  it("D. observes a suspension that commits between the session check and the UPDATE", async () => {
    const { sessionToken: token, accountId } = await user();
    const original = sessionLookup.lookupSession;
    const spy = vi.spyOn(sessionLookup, "lookupSession").mockImplementation(async (...args) => {
      const session = await original(...args);
      await db.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [accountId]);
      return session;
    });
    const reply = await send("POST", "/v1/session/renew", token);
    spy.mockRestore();
    const next = await send("GET", "/v1/me/profile", token);
    console.info("D", reply.statusCode, reply.body, "next request", next.statusCode);
    expect(next.statusCode).toBe(403);
  });

  it("E. observes both routes while the row lock is held past the statement timeout", async () => {
    const [one, two] = [await user(), await user()];
    const holder = await db.pool.connect();
    logs.length = 0;
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM sessions WHERE token_hash = ANY($1) FOR SHARE", [[one, two].map((u) => sha256(u.sessionToken))]);
      const timed = async (method: HTTPMethods, url: string, token: string) => {
        const start = performance.now();
        const reply = await send(method, url, token);
        return { status: reply.statusCode, body: reply.body, ms: Math.round(performance.now() - start) };
      };
      console.info("E", await Promise.all([
        timed("POST", "/v1/session/renew", one.sessionToken), timed("DELETE", "/v1/session", two.sessionToken),
      ]), logs);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    expect((await send("GET", "/v1/me/profile", two.sessionToken)).statusCode).toBe(200);
  }, 30_000);

  it("F. a failing query puts neither token nor hash into the reply or a log line", async () => {
    const { sessionToken: token } = await user();
    await db.pool.query(`CREATE FUNCTION opus_fail() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'boom %', OLD.token_hash USING DETAIL = OLD.token_hash; END; $$`);
    await db.pool.query("CREATE TRIGGER opus_fail BEFORE UPDATE OR DELETE ON sessions FOR EACH ROW EXECUTE FUNCTION opus_fail()");
    logs.length = 0;
    try {
      for (const [method, url] of [["POST", "/v1/session/renew"], ["DELETE", "/v1/session"]] as const) {
        const reply = await send(method, url, token);
        expect(reply.statusCode).toBe(500);
        expect(reply.json()).toEqual({ error: "internal" });
      }
      expect(logs.length).toBeGreaterThan(0);
      expect(logs.join("")).not.toContain(sha256(token));
      expect(logs.join("")).not.toContain(token);
    } finally {
      await db.pool.query("DROP TRIGGER opus_fail ON sessions");
    }
  });

  it("G. observes ringing and accepted calls across sign-out", async () => {
    const [caller, callee] = [await user(), await user()];
    const requestId = ((await send("POST", "/v1/friend-requests", caller.sessionToken,
      { to: callee.accountId, introPromptId: "new_here" })).json() as { id: string }).id;
    await send("POST", `/v1/friend-requests/${requestId}/actions`, callee.sessionToken, { requestId, action: "accept" });
    const friendshipId = ((await send("GET", "/v1/friendships", caller.sessionToken)).json() as { items: { id: string }[] }).items[0]!.id;
    await db.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [friendshipId]);
    for (const { sessionToken } of [caller, callee]) {
      await send("POST", `/v1/friendships/${friendshipId}/messages`, sessionToken, { friendshipId, text: "hello" });
    }
    for (const { sessionToken } of [caller, callee]) {
      await send("PUT", `/v1/friendships/${friendshipId}/call-consent`, sessionToken, { friendshipId, enabled: true });
    }
    const callerOther = await secondSession(caller.accountId);
    const calleeOther = await secondSession(callee.accountId);
    const made = await send("POST", "/v1/calls", caller.sessionToken, { friendshipId });
    expect(made.statusCode).toBe(201);
    const callId = (made.json() as { id: string }).id;
    const state = async () => (await db.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [callId])).rows[0]!.state;
    const seen: Record<string, unknown> = {};
    seen.callerSignOut = (await send("DELETE", "/v1/session", caller.sessionToken)).statusCode;
    seen.ringAfterCallerSignOut = await state();
    seen.accept = (await send("POST", `/v1/calls/${callId}/actions`, callee.sessionToken, { callId, action: "accept" })).statusCode;
    seen.callerOtherSessionToken = (await send("POST", `/v1/calls/${callId}/token`, callerOther)).statusCode;
    seen.calleeSignOut = (await send("DELETE", "/v1/session", callee.sessionToken)).statusCode;
    seen.callAfterCalleeSignOut = await state();
    seen.calleeOtherSessionToken = (await send("POST", `/v1/calls/${callId}/token`, calleeOther)).statusCode;
    seen.calleeOtherSessionEnd = (await send("POST", `/v1/calls/${callId}/actions`, calleeOther, { callId, action: "end" })).statusCode;
    seen.final = await state();
    console.info("G", seen);
    expect(seen.final).toBe("ended");
  });

  it("H. renewal leaves the other sessions of the account unchanged", async () => {
    const { sessionToken: token, accountId } = await user();
    const other = await secondSession(accountId);
    const before = (await expiry(other))!.expires_at.toISOString();
    expect((await send("POST", "/v1/session/renew", token)).statusCode).toBe(200);
    expect((await expiry(other))!.expires_at.toISOString()).toBe(before);
  });

  it("I. two sessions of one account share the renewal limit, and a refused renewal does not move the expiry", async () => {
    const { sessionToken: token, accountId } = await user();
    const other = await secondSession(accountId);
    const before = (await expiry(other))!.expires_at.toISOString();
    for (let i = 0; i < 10; i += 1) expect((await send("POST", "/v1/session/renew", token)).statusCode).toBe(200);
    expect((await send("POST", "/v1/session/renew", other)).statusCode).toBe(429);
    expect((await expiry(other))!.expires_at.toISOString()).toBe(before);
  });
});
