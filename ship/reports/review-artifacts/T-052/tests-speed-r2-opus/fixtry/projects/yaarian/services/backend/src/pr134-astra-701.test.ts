// F-T-030-701. Run in services/backend/src alongside pool-isolation.test.ts.
import { Pool } from "pg";
import { expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";
import { SOCKET_AUTHORIZE_BUDGET_MS } from "./budget.js";
import { PairLockScenario } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

it.skipIf(skipDbTests)("P2 socket authorization remains available with delivery fully occupied", async () => {
  const suite = await isolatedDatabase();
  const scenario = new PairLockScenario(suite);
  const open = (max: number) => new Pool({ connectionString: suite.config.DATABASE_URL, max, connectionTimeoutMillis: 2500 });
  const pools = { foreground: open(10), maintenance: open(3), delivery: open(1), preAuth: open(3) };
  const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, pools });
  let socket: WebSocket | undefined;
  try {
    const [viewer, friend] = await scenario.users(2);
    const id = await scenario.callEnabled(viewer!, friend!);
    const port = await startServer(app, 0);
    const ws = socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", viewer!.sessionToken]);
    await expect.poll(() => ws.readyState).toBe(WebSocket.OPEN);
    async function echo() {
      let result = "pending";
      ws.onmessage = (event) => { result = (JSON.parse(String(event.data)) as { type: string }).type; };
      ws.onclose = (event) => { result = `closed ${event.code}`; };
      const response = await app.inject({ method: "PUT", url: `/v1/friendships/${id}/call-consent`,
        headers: { authorization: `Bearer ${viewer!.sessionToken}` }, payload: { friendshipId: id, enabled: true } });
      expect(response.statusCode).toBe(200);
      await expect.poll(() => result, { timeout: SOCKET_AUTHORIZE_BUDGET_MS }).toBe("consent.updated");
    }
    await echo();
    const holder = await pools.delivery.connect();
    try {
      await echo();
    } finally {
      holder.release();
    }
  } finally {
    socket?.close();
    await app.close();
    await Promise.all(Object.values(pools).map((pool) => pool.end()));
    await scenario.finish();
    await suite.close();
  }
}, 15000);
