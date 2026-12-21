// PR #143 Opus integration-pass check (D-197) at 28f1bbb. Two probes of the new single startup step
// (migrate -> era barrier -> bind) in app.ts start().
//
// 1. F-T-019-2521: app.close() issued while start() is inside migrate(). D-197 keeps 1g-i's closing checks, and the
//    app.ts comment says the startup "checks `closing` after every await". At 4682874 the plugin returned after the
//    migration when closing (the barrier lived in onReady, which never runs after a close). At 28f1bbb nothing checks
//    `closing` between migrate() and enforceEraBarrier(), so a closed app still runs the irreversible consent reset.
//    Expected: after close() resolves, the stored era and the restored consents are untouched.
// 2. Budget probe (pre-existing, informational): a migration that takes 6 s plus a barrier blocked by a consent writer.
//    The plugin's 10 s Fastify timeout fires before the barrier's 5 s lock budget ends, so ready() rejects with the
//    plugin timeout (the executable prints startup_failed) instead of EraBarrierBlocked (consent_era_blocked). Main had
//    the same 10 s onReady hook budget over migrate + barrier, so this is not new.
//
// Run from projects/yaarian/services/backend with the compose stack up:
//   npx vitest run --config <dir>/pr143-restack-opus-era.vitest.config.mts pr143-int-opus-close
import type { Pool } from "pg";
import { afterEach, expect, it } from "vitest";

import { buildApp } from "BACKEND/src/app.js";
import { createWorld } from "BACKEND/src/join-fixtures.js";
import type { Media } from "BACKEND/src/rooms/media.js";
import { isolatedDatabase } from "BACKEND/src/test-db.js";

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

// Note: a close() issued while boot is still in progress (ready() not yet settled) is queued by avvio until boot ends,
// so `closing` is only set after start() finished; the barrier runs there at 4682874 too. The case that differs is a
// close() AFTER ready() timed out (Fastify's 10 s plugin timeout) while start() is still inside migrate().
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
  const closeResult = await closing;
  const after = await state(db.pool);
  console.info(JSON.stringify({ readyResult, closeResult, before, after }));
  expect(readyResult).toMatch(/TIMEOUT/);
  expect(after).toEqual(before);
}, 30_000);

it("budget probe (pre-existing): a 6 s migration plus a blocked barrier ends in the plugin timeout, not EraBarrierBlocked", async () => {
  const db = await isolatedDatabase();
  cleanups.push(() => db.close());
  const holder = await db.pool.connect();
  cleanups.push(async () => { await holder.query("ROLLBACK").catch(() => undefined); holder.release(); });
  await holder.query("BEGIN");
  await holder.query("SELECT era FROM consent_era FOR SHARE"); // a consent write in flight
  const gate = gatedPool(db.pool);
  const pools = { foreground: db.pool, maintenance: gate.proxy, delivery: db.pool, preAuth: db.pool };
  const config = { ...db.config, CONSENT_ERA: 2, LIVEKIT_WEBHOOK_ENABLED: false };
  const app = buildApp({ config, pools, media, redisPrefix: db.redisPrefix, maintenance: true });
  const started = Date.now();
  const ready = app.ready().then(() => ({ outcome: "ready" }), (error: unknown) => ({
    outcome: (error as { constructor: { name: string } }).constructor.name,
    code: (error as { code?: unknown }).code ?? null,
    startupCode: (error as { startupCode?: unknown }).startupCode ?? null,
    ms: Date.now() - started,
  }));
  await gate.entered;
  setTimeout(() => gate.release(), 6_000); // a slow migration
  const result = await ready;
  console.info(JSON.stringify(result));
  await holder.query("ROLLBACK");
  await app.close();
  // Record the observed outcome; it is the pre-existing behaviour (same composition as main's onReady hook).
  expect(result.startupCode).toBeNull();
  expect(String(result.code)).toMatch(/PLUGIN_TIMEOUT|TIMEOUT/);
}, 40_000);
