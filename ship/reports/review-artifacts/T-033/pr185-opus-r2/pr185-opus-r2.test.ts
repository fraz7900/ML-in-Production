// PR #185 (T-033 S2) Opus review round 2. From projects/yaarian/services/backend:
//   npx vitest run --config ../../../../data/pr185-opus-r2/repro/vitest.config.mjs
import { createHash, randomBytes, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "@backend/app.js";
import * as sessionLookup from "@backend/auth/session-lookup.js";
import { isolatedDatabase } from "@backend/test-db.js";
import { roomStub } from "@backend/test-room-media.js";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

describe("PR #185 Opus round 2 probes", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  let schema: string;
  const logs: string[] = [];
  let counter = 0;

  beforeAll(async () => {
    db = await isolatedDatabase();
    schema = (await db.pool.query<{ s: string }>("SELECT current_schema() AS s")).rows[0]!.s;
    app = buildApp({ ...db, redisPrefix: `${db.redisPrefix}:pr185r2`, media: roomStub().media, log: (line) => logs.push(line) });
    port = await startServer(app, 0);
  }, 15_000);
  afterAll(async () => { await app?.close(); await db?.close(); }, 15_000);

  const send = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, token?: string, payload?: object) => app.inject({
    method, url, ...(payload ? { payload } : {}), ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
  });
  async function user(): Promise<{ accountId: string; sessionToken: string }> {
    counter += 1;
    const res = await send("POST", "/v1/accounts", undefined, {
      installId: randomUUID(), handle: `optwo_${counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true,
    });
    expect(res.statusCode).toBe(201);
    const made = res.json() as { accountId: string; sessionToken: string };
    await send("PUT", "/v1/me/profile", made.sessionToken, { interests: ["cricket"], languages: ["en"] });
    return made;
  }
  const expireIn = (token: string, interval: string) =>
    db.pool.query("UPDATE sessions SET expires_at = clock_timestamp() + $2::interval WHERE token_hash = $1", [sha256(token), interval]);
  const row = async (token: string) => (await db.pool.query<{ expires_at: Date; live: boolean; days: number }>(
    `SELECT expires_at, expires_at > clock_timestamp() AS live,
       extract(epoch FROM expires_at - clock_timestamp())::float / 86400 AS days FROM sessions WHERE token_hash = $1`, [sha256(token)])).rows[0];
  const waiters = async (count: number) => vi.waitFor(async () => {
    const found = await db.pool.query("SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'", [schema.slice(0, 63)]);
    expect(found.rowCount).toBe(count);
  }, { timeout: 5_000, interval: 10 });
  const me = async (token: string) => (await send("GET", "/v1/me/profile", token)).statusCode;

  async function held<T>(sql: string, args: unknown[], end: "COMMIT" | "ROLLBACK", during: (release: () => Promise<unknown>) => Promise<T>) {
    const holder = await db.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query(sql, args);
      return await during(() => holder.query(end));
    } finally {
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
    }
  }
  const SHARE = "SELECT 1 FROM sessions WHERE token_hash = $1 FOR SHARE";

  it("J1. renewal queued first, sign-out second, behind a FOR SHARE holder: the session is gone", async () => {
    const { sessionToken: token } = await user();
    await held(SHARE, [sha256(token)], "COMMIT", async (release) => {
      const renewal = send("POST", "/v1/session/renew", token);
      await waiters(1);
      const signOut = send("DELETE", "/v1/session", token);
      await waiters(2);
      await release();
      const [r, s] = await Promise.all([renewal, signOut]);
      expect(s.statusCode).toBe(204);
      expect([200, 401]).toContain(r.statusCode);
    });
    expect(await row(token)).toBeUndefined();
    expect(await me(token)).toBe(401);
  });

  it("J2. sign-out queued first, renewal second: renewal 401, the session is gone", async () => {
    const { sessionToken: token } = await user();
    await held(SHARE, [sha256(token)], "COMMIT", async (release) => {
      const signOut = send("DELETE", "/v1/session", token);
      await waiters(1);
      const renewal = send("POST", "/v1/session/renew", token);
      await waiters(2);
      await release();
      const [r, s] = await Promise.all([renewal, signOut]);
      expect({ s: s.statusCode, r: r.statusCode }).toEqual({ s: 204, r: 401 });
    });
    expect(await row(token)).toBeUndefined();
  });

  it("K. every kind of holder: delete, rolled-back delete, expiring update, extending update", async () => {
    const cases = [
      { name: "delete", sql: "DELETE FROM sessions WHERE token_hash = $1", end: "COMMIT", want: 401 },
      { name: "delete rolled back", sql: "DELETE FROM sessions WHERE token_hash = $1", end: "ROLLBACK", want: 200 },
      { name: "expiring update", sql: "UPDATE sessions SET expires_at = clock_timestamp() - interval '1 second' WHERE token_hash = $1", end: "COMMIT", want: 401 },
      { name: "extending update", sql: "UPDATE sessions SET expires_at = clock_timestamp() + interval '5 days' WHERE token_hash = $1", end: "COMMIT", want: 200 },
    ] as const;
    const seen = [];
    for (const c of cases) {
      const { sessionToken: token } = await user();
      const status = await held(c.sql, [sha256(token)], c.end, async (release) => {
        const renewal = send("POST", "/v1/session/renew", token);
        await waiters(1);
        await release();
        return (await renewal).statusCode;
      });
      const after = await row(token);
      seen.push({ name: c.name, status, usable: await me(token), renewed: Boolean(after && after.days > 29.9) });
    }
    expect(seen).toEqual(cases.map((c) => ({ name: c.name, status: c.want, usable: c.want, renewed: c.want === 200 })));
  });

  it("K2. an update that expires the session, rolled back, during which the old expiry passes: 401 and no revival", async () => {
    const { sessionToken: token } = await user();
    await expireIn(token, "600 milliseconds");
    const status = await held("UPDATE sessions SET expires_at = expires_at + interval '9 days' WHERE token_hash = $1", [sha256(token)], "ROLLBACK", async (release) => {
      const renewal = send("POST", "/v1/session/renew", token);
      await waiters(1);
      await vi.waitFor(async () => expect((await row(token))!.live).toBe(false), { timeout: 3_000, interval: 20 });
      await release();
      return (await renewal).statusCode;
    });
    expect(status).toBe(401);
    expect((await row(token))!.live).toBe(false);
  });

  it("L. a 401 thrown at either point inside the transaction rolls back, frees the row and returns the connection", async () => {
    const original = sessionLookup.lookupSession;
    for (const change of [
      "UPDATE sessions SET expires_at = clock_timestamp() - interval '1 second' WHERE token_hash = $1",
      "DELETE FROM sessions WHERE token_hash = $1",
    ]) {
      const users = await Promise.all(Array.from({ length: 8 }, () => user()));
      const spy = vi.spyOn(sessionLookup, "lookupSession").mockImplementation(async (...args) => {
        const session = await original(...args);
        if (session) await db.pool.query(change, [args[1]]);
        return session;
      });
      const statuses = [];
      try {
        for (let round = 0; round < 3; round += 1) {
          statuses.push(...(await Promise.all(users.map((u) => send("POST", "/v1/session/renew", u.sessionToken)))).map((r) => r.statusCode));
        }
      } finally {
        spy.mockRestore();
      }
      expect(new Set(statuses)).toEqual(new Set([401]));
      expect({ idle: db.pool.idleCount === db.pool.totalCount, waiting: db.pool.waitingCount }).toEqual({ idle: true, waiting: 0 });
      const open = await db.pool.query("SELECT state FROM pg_stat_activity WHERE application_name = $1 AND state LIKE 'idle in transaction%'", [schema.slice(0, 63)]);
      expect(open.rowCount).toBe(0);
      await db.pool.query("SELECT 1 FROM sessions WHERE token_hash = ANY($1) FOR UPDATE NOWAIT", [users.map((u) => sha256(u.sessionToken))]);
    }
  });

  it("M. real deliveries on an open socket, with renewals and a final sign-out, produce no 500, deadlock or dropped delivery", async () => {
    const [a, b] = [await user(), await user()];
    const requestId = ((await send("POST", "/v1/friend-requests", a.sessionToken, { to: b.accountId, introPromptId: "new_here" })).json() as { id: string }).id;
    await send("POST", `/v1/friend-requests/${requestId}/actions`, b.sessionToken, { requestId, action: "accept" });
    const friendshipId = ((await send("GET", "/v1/friendships", a.sessionToken)).json() as { items: { id: string }[] }).items[0]!.id;
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", b.sessionToken]);
    let messages = 0;
    let code: number | undefined;
    socket.addEventListener("message", () => { messages += 1; });
    socket.addEventListener("close", (event) => { code = event.code; });
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("open failed")), { once: true });
    });
    logs.length = 0;
    const statuses: number[] = [];
    for (let round = 0; round < 10; round += 1) {
      const replies = await Promise.all([
        ...Array.from({ length: 4 }, () => send("POST", `/v1/friendships/${friendshipId}/messages`, a.sessionToken, { friendshipId, text: "hi" })),
        send("POST", "/v1/session/renew", b.sessionToken),
      ]);
      statuses.push(...replies.map((r) => r.statusCode));
    }
    await vi.waitFor(() => expect(messages).toBeGreaterThanOrEqual(40), { timeout: 5_000 });
    expect(code).toBeUndefined();
    expect(statuses.filter((s) => s >= 300)).toEqual([]);
    const last = await Promise.all([
      ...Array.from({ length: 4 }, () => send("POST", `/v1/friendships/${friendshipId}/messages`, a.sessionToken, { friendshipId, text: "hi" })),
      send("DELETE", "/v1/session", b.sessionToken),
    ]);
    expect(last.at(-1)!.statusCode).toBe(204);
    await vi.waitFor(() => expect(code).toBe(1008), { timeout: 3_000 });
    expect(logs.join("")).not.toMatch(/deadlock|40P01|internal|delivery_dropped/);
  }, 20_000);

  it("N. a lock held past the statement cap: 500 after about 12 s, expiry unchanged, connection returned", async () => {
    const { sessionToken: token } = await user();
    const before = (await row(token))!.expires_at.getTime();
    // Probe M's socket leaves the server's one LISTEN connection checked out, so compare with the count before.
    const checkedOut = () => db.pool.totalCount - db.pool.idleCount;
    const listeners = (await db.pool.query("SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND query LIKE 'LISTEN%'", [schema.slice(0, 63)])).rowCount;
    const outBefore = checkedOut();
    expect(outBefore).toBe(listeners);
    const result = await held(SHARE, [sha256(token)], "ROLLBACK", async () => {
      const start = performance.now();
      const reply = await send("POST", "/v1/session/renew", token);
      return { status: reply.statusCode, body: reply.json() as unknown, ms: performance.now() - start };
    });
    expect({ status: result.status, body: result.body }).toEqual({ status: 500, body: { error: "internal" } });
    expect(result.ms).toBeGreaterThan(11_500);
    expect(result.ms).toBeLessThan(13_500);
    expect((await row(token))!.expires_at.getTime()).toBe(before);
    expect({ out: checkedOut(), waiting: db.pool.waitingCount }).toEqual({ out: outBefore, waiting: 0 });
    const open = await db.pool.query("SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND state LIKE 'idle in transaction%'", [schema.slice(0, 63)]);
    expect(open.rowCount).toBe(0);
    expect((await send("POST", "/v1/session/renew", token)).statusCode).toBe(200);
  }, 20_000);
});
