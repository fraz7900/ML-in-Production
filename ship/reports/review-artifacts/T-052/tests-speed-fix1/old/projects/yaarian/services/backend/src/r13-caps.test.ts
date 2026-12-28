import type { Pool, PoolClient, QueryConfig } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { isQueryExpiry, transact } from "./db.js";
import { createWorld, insertJoin } from "./join-fixtures.js";
import { drainDetached, joinChecker, processInboxEvent } from "./rooms/join-check.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-019 #111 fix pass: R13 caps (F-T-019-1562, F-T-019-1564) and the R10 alert clock merge (F-T-019-1563).

const LOCK_WAIT_MS = 3_000;
const STATEMENT_SLACK_MS = 2_000;
const CLIENT_MARGIN_MS = 500;
const APP_DEFAULT_CLIENT_TIMEOUT_MS = 12_500;

describe("transact() bounds every client, not only pg Clients (F-T-019-1564)", () => {
  const CAP_MS = 40;
  function fakePool(silentOn: string) {
    const statements: string[] = [];
    const release = vi.fn();
    const client = {
      query: (sql: string) => {
        statements.push(sql);
        return sql === silentOn ? new Promise<never>(() => undefined) : Promise.resolve({ rows: [] });
      },
      release,
    };
    return { pool: { connect: async () => client } as unknown as Pool, statements, release };
  }

  it.each(["SELECT 1", "COMMIT"])("expires a silent %s on a SQL-string-only client and destroys it", async (silent) => {
    const { pool, statements, release } = fakePool(silent);
    const failure = await transact(pool, (db) => db.query("SELECT 1"), { statementTimeoutMs: CAP_MS })
      .then(() => undefined, (error: unknown) => error);
    expect(isQueryExpiry(failure)).toBe(true);
    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith(failure);
    expect(statements).not.toContain("ROLLBACK");
  });

  it("does not expire a reply that arrives in time", async () => {
    const { pool, release } = fakePool("never");
    await expect(transact(pool, async () => "ok", { statementTimeoutMs: CAP_MS })).resolves.toBe("ok");
    expect(release).toHaveBeenCalledWith();
  });
});

describe.skipIf(skipDbTests)("join caps and alert clock on a real database", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await db?.close(); }, 15_000);

  it("F-T-019-1562 the decision COMMIT uses the decision transaction's own cap, not the app default", async () => {
    const world = await createWorld(db.pool);
    const join = await insertJoin(db.pool, world);
    const commits: { statements: string[]; timeout: number | undefined }[] = [];
    const open = new Map<PoolClient, string[]>();
    const spy = (client: PoolClient) => {
      const query = client.query;
      client.query = function (...args: [string | (QueryConfig & { query_timeout?: number }), ...unknown[]]) {
        const [request] = args;
        const text = typeof request === "string" ? request : request.text;
        if (text === "BEGIN") open.set(client, []);
        else if (text === "COMMIT") {
          commits.push({ statements: open.get(client) ?? [], timeout: typeof request === "string" ? undefined : request.query_timeout });
        } else open.get(client)?.push(text);
        return Reflect.apply(query, client, args);
      } as PoolClient["query"];
    };
    db.pool.on("acquire", spy);
    const services = { ...db, config: { ...db.config, JOIN_CHECK_LOCK_WAIT_MS: LOCK_WAIT_MS }, media: {
      rooms: async () => [{ name: world.id, sid: world.sid, metadata: world.nonce }],
    } } as unknown as Services;
    try {
      expect(await processInboxEvent(services, join.id)).toBe("allowed");
    } finally {
      db.pool.off("acquire", spy);
      await drainDetached(services);
    }
    const decision = commits.find(({ statements }) => statements.includes("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE"));
    const decisionCap = LOCK_WAIT_MS + STATEMENT_SLACK_MS;
    expect(decision?.timeout).toBeGreaterThan(decisionCap - STATEMENT_SLACK_MS / 2);
    expect(decision?.timeout).toBeLessThanOrEqual(decisionCap + CLIENT_MARGIN_MS);
    expect(decision?.timeout).not.toBe(APP_DEFAULT_CLIENT_TIMEOUT_MS);
  });

  describe("F-T-019-1563 received_at keeps the earlier first-seen time when the row already exists", () => {
    const HOUR_MS = 3_600_000;
    it.each([
      { name: "a retained entry seen earlier moves the row back", existingAgo: HOUR_MS, entryAgo: 2 * HOUR_MS, expectedAgo: 2 * HOUR_MS },
      { name: "a retained entry seen later leaves the earlier row alone", existingAgo: 2 * HOUR_MS, entryAgo: HOUR_MS, expectedAgo: 2 * HOUR_MS },
    ])("$name", async ({ existingAgo, entryAgo, expectedAgo }) => {
      const world = await createWorld(db.pool);
      const join = await insertJoin(db.pool, world);
      const now = Date.now();
      await db.pool.query("UPDATE livekit_inbox SET received_at = $2 WHERE event_id = $1", [join.id, new Date(now - existingAgo)]);
      const offline = async () => { throw new Error("LiveKit unavailable"); };
      const services = { ...db, media: { rooms: offline }, warnRoomCleanup: vi.fn() } as unknown as Services;
      try {
        await joinChecker(services).failClosed({ id: join.id, roomName: world.id, roomSid: world.sid,
          identity: world.identity.callee, participantSid: join.participantSid, firstSeen: now - entryAgo });
      } finally {
        await drainDetached(services);
      }
      const row = (await db.pool.query<{ received_at: Date; work: string }>(
        "SELECT received_at, work FROM livekit_inbox WHERE event_id = $1", [join.id])).rows[0];
      expect(row).toEqual({ received_at: new Date(now - expectedAgo), work: "remove" });
    });
  });
});
