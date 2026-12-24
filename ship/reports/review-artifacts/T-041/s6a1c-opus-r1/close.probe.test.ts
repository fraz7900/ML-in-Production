// Review of S6a1c, question 6: how long does app.close() wait for kept-open connections? Installed Fastify, our buildApp.
import { Agent, request as httpRequest } from "node:http";

import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp } from "@src/app.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
const say = (...parts: unknown[]) => { process.stdout.write(`PROBE ${parts.map((p) => typeof p === "string" ? p : JSON.stringify(p)).join(" ")}\n`); };
beforeAll(async () => { suite = await isolatedDatabase(); });
afterAll(async () => { await suite?.close(); });

const get = (url: string, agent: Agent) => new Promise<{ status: number; connection: string | undefined }>((resolve, reject) => {
  httpRequest(url, { agent }, (reply) => {
    reply.resume();
    reply.on("end", () => resolve({ status: reply.statusCode!, connection: reply.headers.connection }));
  }).on("error", reject).end();
});

async function closing(inFlight: boolean) {
  const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, media: idleMedia });
  let go = () => undefined as void;
  let arrived = () => undefined as void;
  const here = new Promise<void>((resolve) => { arrived = resolve; });
  const gate = new Promise<void>((resolve) => { go = resolve; });
  app.get("/probe-slow", async () => { arrived(); await gate; return { ok: true }; });
  const url = await app.listen({ port: 0, host: "127.0.0.1" });
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  let slow: ReturnType<typeof get> | undefined;
  if (inFlight) {
    slow = get(`${url}/probe-slow`, agent);
    await here;
  } else {
    await get(`${url}/healthz`, agent);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const from = performance.now();
  const closed = app.close();
  if (inFlight) setTimeout(go, 300);
  const reply = await slow;
  await closed;
  const took = Math.round(performance.now() - from);
  agent.destroy();
  return { took, reply, keepAliveTimeout: app.server.keepAliveTimeout, node: process.version };
}

it("6a. an idle kept-open connection", async () => {
  const seen = await closing(false);
  say("6a idle", seen);
  expect(seen.took).toBeLessThan(2_000);
});

it("6b. a kept-open connection whose request is under way when the close begins", { timeout: 120_000 }, async () => {
  say("6b in flight", await closing(true));
});
