import { createHash, randomUUID } from "node:crypto";

import { newOpaqueId, type RegisterResponse } from "@yaarian/shared";
import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../app.js";
import { HttpError } from "../http.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { deadlineAfter } from "./deadline.js";
import { authenticate } from "./routes.js";

const expired = (error: unknown) => error instanceof HttpError && error.status === 503 && error.code === "internal";
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

interface FakeClient { query: ReturnType<typeof vi.fn>; release: ReturnType<typeof vi.fn> }
function fakePool(client: FakeClient): Pool {
  return { connect: () => Promise.resolve(client as unknown as PoolClient) } as unknown as Pool;
}
const sessionRow = { accountId: "acct_x", expiresAt: new Date(Date.now() + 60_000), tokenHash: "h", checkedAt: new Date() };
function recordingClient(select: () => Promise<unknown>): FakeClient {
  return {
    release: vi.fn(),
    query: vi.fn((sql: unknown) => (/^\s*SELECT/i.test(String((sql as { text?: string }).text ?? sql))
      ? select() : Promise.resolve({ rows: [] }))),
  };
}
const sqlOf = (client: FakeClient) => client.query.mock.calls.map(([sql]) => String((sql as { text?: string }).text ?? sql));

describe.skipIf(skipDbTests)("T-030 slice 2 auth deadlines and session validation (requires compose)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let user: RegisterResponse;
  const token = () => user.sessionToken;

  beforeAll(async () => {
    db = await isolatedDatabase();
    const app = buildApp({ ...db });
    const response = await app.inject({ method: "POST", url: "/v1/accounts", payload: {
      installId: randomUUID(), handle: "deadline_owl", clientVersion: "1.0.0", declaredAdult: true,
      acceptedTermsVersion: "2026-12-16",
    } });
    expect(response.statusCode).toBe(201);
    user = response.json<RegisterResponse>();
    await app.close();
  });
  afterAll(async () => { await db.close(); });

  it("A1 refuses auth with 503 internal when the budget is already spent, before taking a connection", async () => {
    const connect = vi.spyOn(db.pool, "connect");
    await expect(authenticate(db.pool, token(), deadlineAfter(-1))).rejects.toSatisfy(expired);
    expect(connect).not.toHaveBeenCalled();
    connect.mockRestore();
  });

  it("A2 bounds the pool wait by the budget and releases a pool grant that arrives late", async () => {
    const { Pool: PgPool } = await import("pg");
    const small = new PgPool({ connectionString: db.config.DATABASE_URL, max: 1, connectionTimeoutMillis: 5_000 });
    const holder = await small.connect();
    const started = Date.now();
    await expect(authenticate(small, token(), deadlineAfter(300))).rejects.toSatisfy(expired);
    expect(Date.now() - started).toBeLessThan(900);
    holder.release();
    await vi.waitFor(() => { expect(small.idleCount).toBe(1); expect(small.waitingCount).toBe(0); }, { timeout: 2_000 });
    await small.end();
  });

  it("A3 caps the statement at min(1.5 s, remaining budget) and the lock wait at 1 s", async () => {
    const roomy = recordingClient(() => Promise.resolve({ rows: [sessionRow] }));
    await authenticate(fakePool(roomy), token(), deadlineAfter(10_000));
    expect(sqlOf(roomy)[0]).toMatch(/^BEGIN READ ONLY;/);
    expect(sqlOf(roomy).join(";")).toMatch(/statement_timeout = 1500\b/);
    expect(sqlOf(roomy).join(";")).toMatch(/lock_timeout = 1000\b/);

    const tight = recordingClient(() => Promise.resolve({ rows: [sessionRow] }));
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    tight.query.mockImplementationOnce(() => { clock.mockReturnValue(100); return Promise.resolve({ rows: [] }); });
    try {
      await authenticate(fakePool(tight), token(), deadlineAfter(800));
    } finally {
      clock.mockRestore();
    }
    const settings = sqlOf(tight).filter(sql => sql.includes("SET LOCAL")).at(-1)!;
    const cap = Number(/statement_timeout = (\d+)/.exec(settings)?.[1]);
    expect(cap).toBeGreaterThan(0);
    expect(cap).toBeLessThanOrEqual(700);
    const lock = Number(/lock_timeout = (\d+)/.exec(settings)?.[1]);
    expect(lock).toBeLessThanOrEqual(700);
  });

  it("A4 ends a lookup blocked on a table lock at the lock cap with 503 internal", async () => {
    const locker = await db.pool.connect();
    await locker.query("BEGIN");
    await locker.query("LOCK TABLE sessions IN ACCESS EXCLUSIVE MODE");
    const started = Date.now();
    try {
      await expect(authenticate(db.pool, token(), deadlineAfter(5_000))).rejects.toSatisfy(expired);
      const elapsed = Date.now() - started;
      expect(elapsed).toBeGreaterThanOrEqual(900);
      expect(elapsed).toBeLessThan(1_800);
    } finally {
      await locker.query("ROLLBACK");
      locker.release();
    }
    await expect(authenticate(db.pool, token(), deadlineAfter(2_000))).resolves.toMatchObject({ accountId: user.accountId });
  });

  it("A5 expires a hung auth statement client-side and discards the connection", async () => {
    const hung = recordingClient(() => new Promise(() => undefined));
    const started = Date.now();
    await expect(authenticate(fakePool(hung), token(), deadlineAfter(300))).rejects.toSatisfy(expired);
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(hung.release).toHaveBeenCalledTimes(1);
    expect(hung.release.mock.calls[0]![0]).toBeTruthy();
  });

  it("maps a server statement timeout to 503 without an ingress budget", async () => {
    const client = recordingClient(() => Promise.reject(Object.assign(new Error("timeout"), { code: "57014" })));
    await expect(authenticate(fakePool(client), token())).rejects.toSatisfy(expired);
  });

  it("A6 answers 503 internal on the wire when the 2 s ingress budget runs out waiting for a connection", async () => {
    const { Pool: PgPool } = await import("pg");
    const small = new PgPool({ connectionString: db.config.DATABASE_URL, max: 1, connectionTimeoutMillis: 5_000 });
    const app = buildApp({ ...db, pool: small });
    const holder = await small.connect();
    const headers = { authorization: `Bearer ${token()}` };
    const url = `/v2/friendships/${newOpaqueId("fshp")}/call-consent`;
    const started = Date.now();
    const starved = await app.inject({ method: "GET", url, headers });
    expect(starved.statusCode).toBe(503);
    expect(starved.json()).toEqual({ error: "internal" });
    expect(Date.now() - started).toBeGreaterThanOrEqual(1_800);
    expect(Date.now() - started).toBeLessThan(2_800);
    holder.release();
    const served = await app.inject({ method: "GET", url, headers });
    expect(served.statusCode).toBe(404);
    await app.close();
    await small.end();
  });

  it("A7 counts time spent before auth (body, earlier hooks) against the same budget", async () => {
    const app = buildApp({ ...db });
    app.addHook("onRequest", () => new Promise((resolve) => { setTimeout(resolve, 2_100); }));
    const connect = vi.spyOn(db.pool, "connect");
    const url = `/v2/friendships/${newOpaqueId("fshp")}/call-consent/confirm`;
    const late = await app.inject({ method: "POST", url, payload: {},
      headers: { authorization: `Bearer ${token()}` } });
    expect(late.statusCode).toBe(503);
    expect(late.json()).toEqual({ error: "internal" });
    expect(connect).not.toHaveBeenCalled();
    connect.mockRestore();
    await app.close();
  });

  it("A8 keeps validation outcomes: 401 for malformed and expired, 403 for suspended; a PoolClient is reused", async () => {
    await expect(authenticate(db.pool, "nope", deadlineAfter(2_000))).rejects.toMatchObject({ status: 401 });
    await expect(authenticate(db.pool, undefined)).rejects.toMatchObject({ status: 401 });
    await db.pool.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token_hash = $1", [sha256(token())]);
    await expect(authenticate(db.pool, token(), deadlineAfter(2_000))).rejects.toMatchObject({ status: 401 });
    await db.pool.query("UPDATE sessions SET expires_at = now() + interval '1 day' WHERE token_hash = $1", [sha256(token())]);
    await db.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [user.accountId]);
    await expect(authenticate(db.pool, token(), deadlineAfter(2_000))).rejects.toMatchObject({ status: 403 });
    await db.pool.query("UPDATE accounts SET status = 'active' WHERE id = $1", [user.accountId]);

    const connect = vi.spyOn(db.pool, "connect");
    const client = await db.pool.connect();
    connect.mockClear();
    await client.query("BEGIN");
    const query = vi.spyOn(client, "query");
    const overdue = await authenticate(client, token(), deadlineAfter(-1)).catch((error: unknown) => error);
    const overdueQueries = query.mock.calls.length;
    query.mockRestore();
    const session = await authenticate(client, token());
    await client.query("ROLLBACK");
    client.release();
    expect(session.accountId).toBe(user.accountId);
    expect(connect).not.toHaveBeenCalled();
    connect.mockRestore();
    expect(overdue).toSatisfy(expired);
    expect(overdueQueries).toBe(0);
  });
});
