// Reviewer's probe: how long a server with the timers needs to start on a migrated schema, alone and while other suites
// migrate. Fastify gives a plugin 10 s. migrate() takes the key 786195022, one for the whole database, once per file.
import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/app.js";
import { idleMedia } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/pair-lock-harness.js";
import { isolatedDatabase } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/projects/yaarian/services/backend/src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { suite = await isolatedDatabase(); }, 60_000);
afterAll(async () => { await suite?.close(); }, 30_000);
async function ready() {
  const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: `${suite.redisPrefix}s`, media: idleMedia, maintenance: true });
  const from = performance.now();
  const outcome = await app.ready().then(() => "ready", (error: Error) => error.message.slice(0, 60));
  const took = performance.now() - from;
  await app.close().catch(() => undefined);
  return `${outcome} ${took.toFixed(0)} ms`;
}
it("start time", async () => {
  console.log("startup alone:", await ready(), "|", await ready());
  const others = Array.from({ length: 3 }, () => isolatedDatabase().then(async (other) => { await other.close(); }));
  console.log("startup beside three migrating suites:", await ready());
  await Promise.all(others);
  // Somebody holds the key for 11 s.
  const client = await suite.pool.connect();
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(786195022)");
  const waiting = ready();
  await new Promise((done) => setTimeout(done, 11_000));
  await client.query("ROLLBACK");
  client.release();
  console.log("startup while the key is held 11 s:", await waiting);
  expect(true).toBe(true);
});
