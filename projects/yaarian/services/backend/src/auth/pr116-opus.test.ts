// Opus second reviewer, round 1, PR #116 (T-030 slice 2) at 4f1699b. Reproductions for F-T-030-121..124.
// Place in projects/yaarian/services/backend/src/auth/ and run with the compose stack up:
//   npx vitest run src/auth/pr116-opus.test.ts
// Each test asserts the behaviour section 11 (W5) or the base commit requires; each FAILS at 4f1699b.
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";

import type { RegisterResponse } from "@yaarian/shared";
import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../app.js";
import { HttpError } from "../http.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { deadlineAfter } from "./deadline.js";
import { authenticate } from "./routes.js";

const expired = (error: unknown) => error instanceof HttpError && error.status === 503 && error.code === "internal";
const sessionRow = { accountId: "acct_x", expiresAt: new Date(Date.now() + 60_000), tokenHash: "h", checkedAt: new Date() };
const settle = (pending: Promise<unknown>, ms: number) => Promise.race([
  pending.then(() => "resolved", (error: unknown) => (expired(error) ? "503" : "other error")),
  new Promise<string>((resolve) => { setTimeout(() => resolve("still pending"), ms); }),
]);

describe.skipIf(skipDbTests)("PR #116 Opus round-1 reproductions (requires compose)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let alice: RegisterResponse;
  let bob: RegisterResponse;

  beforeAll(async () => {
    db = await isolatedDatabase();
    const app = buildApp({ ...db });
    const register = async (handle: string) => {
      const response = await app.inject({ method: "POST", url: "/v1/accounts", payload: {
        installId: randomUUID(), handle, clientVersion: "1.0.0", declaredAdult: true, acceptedTermsVersion: "2026-12-16",
      } });
      expect(response.statusCode).toBe(201);
      return response.json<RegisterResponse>();
    };
    alice = await register("opus_r1_alice");
    bob = await register("opus_r1_bob");
    await app.close();
  });
  afterAll(async () => { await db.close(); });

  // F-T-030-121: BEGIN (and the SET LOCAL caps it carries) is not bounded by the budget. Ordering: the pool hands out
  // a connection whose socket stalls (network stall, half-open TCP) -> BEGIN READ ONLY; SET LOCAL ... is sent ->
  // the reply never arrives -> statement_timeout cannot help (the server already answered or never got it) ->
  // authenticate never settles, far past t+2 s, and never answers 503.
  it("F-T-030-121a a stalled BEGIN on the auth connection ends at the 2 s budget with 503 internal", async () => {
    const { Pool: PgPool } = await import("pg");
    const small = new PgPool({ connectionString: db.config.DATABASE_URL, max: 1 });
    let stalled: PoolClient | undefined;
    const pool = {
      connect: async () => {
        stalled = await small.connect();
        // Stop reading the socket: the server's reply to BEGIN is never consumed (a stalled network read).
        (stalled as unknown as { connection: { stream: { pause(): void } } }).connection.stream.pause();
        return stalled;
      },
    } as unknown as Pool;
    try {
      expect(await settle(authenticate(pool, alice.sessionToken, deadlineAfter(2_000)), 4_000)).toBe("503");
    } finally {
      if (small.totalCount > 0) stalled?.release(true);
      await small.end();
    }
  });

  // F-T-030-121: the same for ROLLBACK after a successful lookup.
  it("F-T-030-121b a hung ROLLBACK after the lookup still ends at the budget with 503 internal", async () => {
    const client = {
      release: vi.fn(),
      query: vi.fn((sql: unknown) => {
        const text = String((sql as { text?: string }).text ?? sql);
        if (/^\s*ROLLBACK/i.test(text)) return new Promise(() => undefined);
        return Promise.resolve({ rows: /^\s*SELECT/i.test(text) ? [sessionRow] : [] });
      }),
    };
    const pool = { connect: () => Promise.resolve(client as unknown as PoolClient) } as unknown as Pool;
    expect(await settle(authenticate(pool, alice.sessionToken, deadlineAfter(500)), 2_000)).toBe("503");
    expect(client.release).toHaveBeenCalledTimes(1);
    expect(client.release.mock.calls[0]![0]).toBeTruthy();
  });

  // F-T-030-122: a lookup that completed and rolled back cleanly, but finished just after the budget, discards a
  // healthy connection (release(error) destroys it). Ordering: deadline 300 ms -> statement cap 300 ms, client
  // expiry 550 ms -> SELECT answers at 400 ms -> ROLLBACK ok -> budget check throws 503 -> catch sets failure ->
  // release(HttpError) -> pg-pool destroys the client. Under a slow database every late auth reconnects.
  it("F-T-030-122 a late but clean auth returns its connection to the pool instead of destroying it", async () => {
    const client = {
      release: vi.fn(),
      query: vi.fn((sql: unknown) => {
        const text = String((sql as { text?: string }).text ?? sql);
        if (/^\s*SELECT/i.test(text)) return new Promise((resolve) => { setTimeout(() => resolve({ rows: [sessionRow] }), 304); });
        return Promise.resolve({ rows: [] });
      }),
    };
    const pool = { connect: () => Promise.resolve(client as unknown as PoolClient) } as unknown as Pool;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    try {
      const result = expect(authenticate(pool, alice.sessionToken, deadlineAfter(300))).rejects.toSatisfy(expired);
      await vi.advanceTimersByTimeAsync(310);
      await result;
    } finally {
      vi.useRealTimers();
    }
    expect(client.query.mock.calls.map(([sql]) => String(sql))).toContain("ROLLBACK");
    expect(client.release).toHaveBeenCalledWith(undefined);
  });

  // F-T-030-123: the 2 s budget is applied to every viewer() route, not only the consent paths section 11 W5 scopes it
  // to. Ordering: POST /v1/blocks whose small body arrives 2.1 s after the headers (slow uplink) -> body parsed ->
  // viewer() finds the budget spent -> 503, block not applied. On the base commit the block is applied (204).
  it("F-T-030-123 a block whose body arrives slowly is still applied (no consent-path budget on safety routes)", async () => {
    const app = buildApp({ ...db });
    const body = JSON.stringify({ accountId: bob.accountId });
    let sent = false;
    const slow = new Readable({
      read() {
        if (sent) return;
        sent = true;
        setTimeout(() => { this.push(body); this.push(null); }, 2_100);
      },
    });
    const response = await app.inject({
      method: "POST", url: "/v1/blocks", payload: slow,
      headers: { authorization: `Bearer ${alice.sessionToken}`, "content-type": "application/json",
        "content-length": String(Buffer.byteLength(body)) },
    });
    expect(response.statusCode).toBe(204);
    await app.close();
  });
});
