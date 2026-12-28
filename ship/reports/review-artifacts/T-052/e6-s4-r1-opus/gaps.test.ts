// T-052 S4, Opus review: two promises of the step that no test of the branch holds. Both are green at fada9b4e and red
// with the fault named in the title (FAULT=<name>), which leaves the branch's own 12 tests green.
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { eraseConsentStep } from "../../projects/yaarian/services/backend/src/safety/erase/consent-step.js";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let id: string;
beforeEach(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia, config: suite.config });
  const people = callPeople(app, suite.pool);
  id = await people.enabled(await people.person(), await people.person());
  await suite.pool.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '49 hours' WHERE id = $1", [id]);
  await suite.pool.query("UPDATE erase_line SET line = clock_timestamp()");
});
afterEach(async () => { try { await app.close(); } finally { await suite.close(); } });

const owners = async () => (await suite.pool.query("SELECT 1 FROM consent_owners WHERE friendship_id = $1", [id])).rowCount;

it("GAP1 the whole call has one second, not every statement (no_total_budget)", async () => {
  await suite.pool.query("CREATE FUNCTION slow() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN PERFORM pg_sleep(0.4); RETURN NULL; END'");
  for (const table of ["consent_ops", "consent_writers", "consent_owners", "consents", "pair_notice"]) {
    await suite.pool.query(`CREATE TRIGGER slow BEFORE DELETE ON ${table} FOR EACH STATEMENT EXECUTE FUNCTION slow()`);
  }
  const started = performance.now();
  const result = await eraseConsentStep(suite.pool, id, 1).then((r) => r.status, () => "stopped");
  process.stdout.write(`GAP1 ${result} after ${Math.round(performance.now() - started)} ms\n`);
  expect([result, await owners()]).toEqual(["stopped", 2]);
});

it("GAP2 the step holds no pair key while it waits for the era row (era_after_keys)", async () => {
  const client = await suite.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT 1 FROM consent_era FOR UPDATE");
    const { pid } = (await client.query("SELECT pg_backend_pid() AS pid")).rows[0];
    const running = eraseConsentStep(suite.pool, id, 1).catch((error: Error) => error.message);
    let held: number | undefined;
    for (let tries = 0; held === undefined && tries < 200; tries++) {
      const { rows } = await suite.pool.query(`SELECT (SELECT count(*)::int FROM pg_locks l WHERE l.pid = a.pid
        AND l.locktype = 'advisory') AS n FROM pg_stat_activity a WHERE $1 = ANY(pg_blocking_pids(a.pid))`, [pid]);
      held = rows[0]?.n;
    }
    const answer = await running;
    process.stdout.write(`GAP2 advisory locks held while waiting: ${held}; ${answer}\n`);
    expect(held).toBe(0);
  } finally { await client.query("ROLLBACK"); client.release(); }
});
