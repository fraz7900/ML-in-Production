import type { Pool } from "pg";
import { afterEach, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { createWorld } from "./join-fixtures.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// F-T-019-2502 / F-T-019-2521 (PR #143 integration pass, Opus; D-197): the startup step (migrate, era barrier, bind)
// checks `closing` after every await. A close() issued after ready() timed out inside the migration must not go on to
// run the irreversible consent era reset. (Reproduction from the Opus review, adapted to this repository's imports;
// its informational budget probe, a pre-existing outcome, is not committed.)

const cleanups: Array<() => Promise<unknown>> = [];
afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });

const media = { rooms: async () => [], participants: async () => [], remove: async () => undefined,
  probe: async () => [], open: async () => undefined, occupied: async () => false, close: async () => undefined } as unknown as Media;

// Gates the FIRST connect() on the maintenance pool (migrate's transaction) in memory; no database lock is held.
function gatedPool(pool: Pool) {
  let entered!: () => void;
  const enteredPromise = new Promise<void>((resolve) => { entered = resolve; });
  let release!: () => void;
  const released = new Promise<void>((resolve) => { release = resolve; });
  let gated = true;
  const proxy = new Proxy(pool, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      if (key === "connect" && gated) {
        return async (...args: unknown[]) => {
          gated = false;
          entered();
          await released;
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { proxy: proxy as Pool, entered: enteredPromise, release };
}

const state = async (pool: Pool) => (await pool.query<{ era: number; consents: number }>(
  "SELECT era::int, (SELECT count(*)::int FROM consents) AS consents FROM consent_era")).rows[0]!;

describe.skipIf(skipDbTests)("close after the plugin timeout inside the migration (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  // A close() issued while boot is still in progress is queued by avvio until boot ends, so `closing` is only set after
  // start() finished. The case that differs is a close() AFTER ready() timed out (Fastify's 10 s plugin timeout) while
  // start() is still inside migrate().
  it("F-T-019-2521: close() after ready() timed out inside the migration does not go on to run the consent era reset", async () => {
    const db = await isolatedDatabase();
    cleanups.push(() => db.close());
    await createWorld(db.pool); // mutual consent ON: the restored state
    const before = await state(db.pool);
    expect(before.era).toBe(1);
    expect(before.consents).toBeGreaterThan(0);
    const gate = gatedPool(db.pool);
    const pools = { foreground: db.pool, maintenance: gate.proxy, delivery: db.pool, preAuth: db.pool };
    const config = { ...db.config, CONSENT_ERA: 2, LIVEKIT_WEBHOOK_ENABLED: false };
    const app = buildApp({ config, pools, media, redisPrefix: db.redisPrefix, maintenance: true });
    const ready = app.ready().then(() => "ready", (error: unknown) => `rejected: ${(error as { code?: string }).code ?? String(error)}`);
    await gate.entered; // start() is inside migrate()
    const readyResult = await ready; // the 10 s plugin timeout fires while the migration is still gated
    const closing = app.close().then(() => "closed", (error: unknown) => `close rejected: ${String(error)}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
    gate.release(); // the slow migration now completes, after close() began
    expect(await closing).toBe("closed");
    expect(readyResult).toMatch(/TIMEOUT/);
    expect(await state(db.pool)).toEqual(before);
  }, 30_000);
});
