// What the wait in app.ts is for: a pool that is handed in, a slow LISTEN, and a person who has already left when the stop begins.
import { randomUUID } from "node:crypto";
import { connect } from "node:net";

import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { Revocations } from "@src/auth/revocations.js";
import { isolatedDatabase } from "@src/test-db.js";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { suite = await isolatedDatabase(); });
afterAll(async () => { await suite?.close(); });

it("leases nothing once the stop has ended", async () => {
  const listen = Revocations.prototype.listen;
  let asked = 0;
  Revocations.prototype.listen = async function (this: Revocations) {
    const { pool } = this as unknown as { pool: { connect: (...args: unknown[]) => unknown } };
    const take = pool.connect;
    pool.connect = async () => { pool.connect = take; const client = await take.call(pool); asked += 1; await pause(2_000); return client; };
    return listen.call(this);
  };
  try {
    const app = buildApp({ pool: suite.pool, config: suite.config, redisPrefix: suite.redisPrefix });
    const port = await startServer(app, 0);
    const { sessionToken } = (await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(), handle: "given_pool",
      clientVersion: "2.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } })).json<{ sessionToken: string }>();
    const client = connect(port, "127.0.0.1", () => client.write(["GET /v1/events HTTP/1.1", "Host: x", "Connection: Upgrade", "Upgrade: websocket",
      "Sec-WebSocket-Version: 13", `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`, `Sec-WebSocket-Protocol: yaarian.v1, ${sessionToken}`, "", ""].join("\r\n")));
    client.on("error", () => undefined);
    while (!asked) await pause(5);
    client.destroy();
    await pause(100);
    const from = performance.now();
    await app.close();
    const leased = suite.pool.totalCount - suite.pool.idleCount;
    console.log(`STOP given pool, the person has left: after ${Math.round(performance.now() - from)} ms, leased ${leased}`);
    expect(leased).toBe(0);
  } finally {
    Revocations.prototype.listen = listen;
  }
});
