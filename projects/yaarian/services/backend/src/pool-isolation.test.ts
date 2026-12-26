import { setTimeout as sleep } from "node:timers/promises";

import { Pool } from "pg";
import { expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";
import { SOCKET_AUTHORIZE_BUDGET_MS, transactWithin } from "./budget.js";
import { readConfig } from "./config.js";
import { PairLockScenario } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

it.skipIf(skipDbTests).each(["maintenance", "delivery"] as const)(
  "P2 foreground consent and socket authorization stay within budget while %s has no connection to grant", async (partition) => {
    const suite = await isolatedDatabase();
    const scenario = new PairLockScenario(suite);
    const openPool = (max = 1) => new Pool({ connectionString: suite.config.DATABASE_URL, max, connectionTimeoutMillis: 2_500 });
    const pools = { foreground: openPool(), maintenance: openPool(), delivery: openPool(), preAuth: openPool(2) };
    // The legacy single-pool app uses the saturated pool. The partitioned app uses the named pools.
    const options = { ...suite, pool: pools[partition], pools };
    const app = buildApp(options);
    let socket: WebSocket | undefined;
    try {
      const [viewer, friend] = await scenario.users(2);
      const id = await scenario.callEnabled(viewer!, friend!);
      const request = () => app.inject({ method: "GET", url: `/v1/friendships/${id}/call-consent`,
        headers: { authorization: `Bearer ${viewer!.sessionToken}` } });
      const idle = await request();
      expect(idle.statusCode).toBe(200);
      const port = await startServer(app, 0);
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", viewer!.sessionToken]);
      socket = ws;
      await expect.poll(() => ws.readyState).toBe(WebSocket.OPEN);
      const expectConsentEcho = async () => {
        let eventType: string | undefined;
        ws.onmessage = (event) => { eventType = (JSON.parse(String(event.data)) as { type: string }).type; };
        const response = await app.inject({ method: "PUT", url: `/v1/friendships/${id}/call-consent`,
          headers: { authorization: `Bearer ${viewer!.sessionToken}` }, payload: { friendshipId: id, enabled: true } });
        expect(response.statusCode).toBe(200);
        await expect.poll(() => eventType, { timeout: SOCKET_AUTHORIZE_BUDGET_MS }).toBe("consent.updated");
        expect(ws.readyState).toBe(WebSocket.OPEN);
      };
      await expectConsentEcho();
      const holder = await pools[partition].connect();
      let queued: Promise<unknown> | undefined;
      try {
        queued = pools[partition].query("SELECT 1").catch((error: unknown) => error);
        expect(pools[partition].waitingCount).toBe(1);
        const started = performance.now();
        const busy = await request();
        expect(busy.statusCode).toBe(idle.statusCode);
        expect(busy.json()).toEqual(idle.json());
        expect(performance.now() - started).toBeLessThan(2_000);
        expect(pools[partition].waitingCount).toBe(1);
        await expectConsentEcho();
      } finally {
        holder.release();
        await queued;
      }
    } finally {
      socket?.close();
      await app.close();
      await Promise.all(Object.values(pools).map((pool) => pool.end()));
      await scenario.finish();
      await suite.close();
    }
  }, 10_000,
);

it.skipIf(skipDbTests)("P3 releases a connection granted after the budget without issuing a statement", async () => {
  const suite = await isolatedDatabase();
  const pool = new Pool({ connectionString: suite.config.DATABASE_URL, max: 1, connectionTimeoutMillis: 2_500 });
  try {
    const holder = await pool.connect();
    let pid: number;
    let outcome: Promise<unknown>;
    let beforeRelease: unknown;
    try {
      pid = (await holder.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      outcome = transactWithin(pool, 50, (db) => db.query("SELECT 'late operation'"))
        .then(() => "completed", (error: unknown) => error);
      beforeRelease = await Promise.race([outcome, sleep(150, "still waiting")]);
    } finally {
      holder.release();
    }
    await outcome;
    const { rows } = await suite.pool.query("SELECT query FROM pg_stat_activity WHERE pid = $1", [pid]);
    expect({ total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount }).toEqual({ total: 1, idle: 1, waiting: 0 });
    expect(rows).toEqual([{ query: "SELECT pg_backend_pid() AS pid" }]);
    expect(beforeRelease).toMatchObject({ status: 503, code: "internal" });
  } finally {
    await pool.end();
    await suite.close();
  }
});

it("P5 rejects partition sizes that would use the Postgres reserve", () => {
  // F-T-051-371: the readiness check's one connection counts too, and the two of the staff command beside the server.
  const env = { DEPLOY_ENV: "test", DB_MAX_CONNECTIONS: "100", DB_FOREGROUND_POOL_SIZE: "73",
    DB_MAINTENANCE_POOL_SIZE: "5", DB_DELIVERY_POOL_SIZE: "5", DB_PRE_AUTH_POOL_SIZE: "4" };
  expect(readConfig({ DEPLOY_ENV: "test" })).toMatchObject({ DB_MAX_CONNECTIONS: 100, DB_FOREGROUND_POOL_SIZE: 10,
    DB_MAINTENANCE_POOL_SIZE: 3, DB_DELIVERY_POOL_SIZE: 6, DB_PRE_AUTH_POOL_SIZE: 3 });
  expect(() => readConfig(env)).not.toThrow();
  expect(() => readConfig({ ...env, DB_FOREGROUND_POOL_SIZE: "74" })).toThrow();
});
