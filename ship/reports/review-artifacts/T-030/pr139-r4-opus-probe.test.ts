// PR #139 round-4 (narrow pass 3) Opus second-review probes for the delta 73185e0..1741ab1.
// Run from projects/yaarian/services/backend:
//   npx vitest run --config <dir>/pr139-r4-opus-vitest.config.mjs
// Globals are on (no vitest import), so this file can live outside the package.
import { setTimeout as delay } from "node:timers/promises";

import { createAppPool } from "../../projects/yaarian/services/backend/src/app.js";
import { EraBarrierBlocked, enforceEraBarrier } from "../../projects/yaarian/services/backend/src/consent/era.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;
const outcome = (promise: Promise<unknown>) =>
  promise.then(value => JSON.stringify(value), (error: Error) => `${error.constructor.name}:${String((error.cause as { code?: string } | undefined)?.code ?? "")}`);

async function timeouts(pool: ReturnType<typeof createAppPool>) {
  const client = await pool.connect();
  try {
    const st = (await client.query("SHOW statement_timeout")).rows[0].statement_timeout;
    const lt = (await client.query("SHOW lock_timeout")).rows[0].lock_timeout;
    return { st, lt, pid: (await client.query("SELECT pg_backend_pid() AS p")).rows[0].p };
  } finally { client.release(); }
}

describe("PR #139 r4 Opus probes", { timeout: 40_000 }, () => {
  let suite: Suite;
  beforeEach(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterEach(async () => { await suite?.close(); }, 15_000);

  it("P1 leak: no timeout survives on the pooled connection after the equal, the higher and the blocked path", async () => {
    const one = createAppPool(suite.config.DATABASE_URL, 1);
    try {
      const before = await timeouts(one);
      expect(await outcome(enforceEraBarrier(one, 1))).toBe('{"era":1,"reset":false}');
      const afterEqual = await timeouts(one);
      expect(await outcome(enforceEraBarrier(one, 2))).toBe('{"era":2,"reset":true}');
      const afterReset = await timeouts(one);
      const holder = await suite.pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query("SELECT era FROM consent_era FOR SHARE");
        expect(await outcome(enforceEraBarrier(one, 3, { lockTimeoutMs: 300 }))).toMatch(/^EraBarrierBlocked/);
      } finally { await holder.query("ROLLBACK"); holder.release(); }
      const afterBlocked = await timeouts(one);
      expect([afterEqual, afterReset, afterBlocked].map(({ st, lt, pid }) => ({ st, lt, same: pid === before.pid })))
        .toEqual(Array(3).fill({ st: before.st, lt: before.lt, same: true }));
    } finally { await one.end(); }
  });

  it("P2 stream of overlapping FOR SHARE writers: higher era ends EraBarrierBlocked inside budget + margin", async () => {
    const budget = 1_500;
    let stop = false;
    const writer = async () => {
      while (!stop) {
        const c = await suite.pool.connect();
        try {
          await c.query("BEGIN");
          await c.query("SELECT era FROM consent_era FOR SHARE");
          await delay(300);
          await c.query("COMMIT");
        } finally { c.release(); }
      }
    };
    const writers = [writer(), (async () => { await delay(150); await writer(); })()];
    await delay(400);
    const start = Date.now();
    const result = await outcome(enforceEraBarrier(suite.pool, 2, { lockTimeoutMs: budget }));
    const elapsed = Date.now() - start;
    stop = true;
    await Promise.all(writers);
    expect(result).toMatch(/^EraBarrierBlocked/);
    expect(elapsed).toBeLessThan(budget + 400);
    expect((await suite.pool.query("SELECT era::text FROM consent_era")).rows[0].era).toBe("1");
    console.log(`P2 ${result} after ${elapsed} ms`);
  });

  it("P3 equal era under a FOR SHARE writer stream serves at once (F-T-030-1161 kept)", async () => {
    let stop = false;
    const writer = async () => {
      while (!stop) {
        const c = await suite.pool.connect();
        try { await c.query("BEGIN"); await c.query("SELECT era FROM consent_era FOR SHARE"); await delay(300); await c.query("COMMIT"); }
        finally { c.release(); }
      }
    };
    const writers = [writer(), (async () => { await delay(150); await writer(); })()];
    await delay(400);
    const start = Date.now();
    const result = await outcome(enforceEraBarrier(suite.pool, 1, { lockTimeoutMs: 1_500 }));
    const elapsed = Date.now() - start;
    stop = true;
    await Promise.all(writers);
    expect(result).toBe('{"era":1,"reset":false}');
    expect(elapsed).toBeLessThan(200);
  });

  it("P4 a chain of ACCESS EXCLUSIVE holders during the plain read ends EraBarrierBlocked inside budget + margin", async () => {
    const budget = 1_000;
    const a = await suite.pool.connect();
    const b = await suite.pool.connect();
    try {
      await a.query("BEGIN");
      await a.query("LOCK TABLE consent_era IN ACCESS EXCLUSIVE MODE");
      await b.query("BEGIN");
      const bLock = b.query("LOCK TABLE consent_era IN ACCESS EXCLUSIVE MODE");
      await delay(100);
      const start = Date.now();
      const pending = outcome(enforceEraBarrier(suite.pool, 1, { lockTimeoutMs: budget }));
      await delay(700);
      await a.query("COMMIT");
      await bLock;
      const result = await pending;
      const elapsed = Date.now() - start;
      expect(result).toMatch(/^EraBarrierBlocked/);
      expect(elapsed).toBeLessThan(budget + 400);
      console.log(`P4 ${result} after ${elapsed} ms`);
    } finally {
      await a.query("ROLLBACK").catch(() => undefined); a.release();
      await b.query("ROLLBACK").catch(() => undefined); b.release();
    }
  });

  it("P5 an operator pg_cancel_backend of the barrier (57014, not a timeout) is also reported as EraBarrierBlocked", async () => {
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT era FROM consent_era FOR SHARE");
      const pending = outcome(enforceEraBarrier(suite.pool, 2, { lockTimeoutMs: 4_000 }));
      await delay(500);
      const cancelled = await holder.query(
        "SELECT pg_cancel_backend(pid) AS ok FROM pg_locks WHERE NOT granted AND $1 = ANY(pg_blocking_pids(pid))", [
          (await holder.query("SELECT pg_backend_pid() AS p")).rows[0].p]);
      expect(cancelled.rowCount).toBe(1);
      expect(await pending).toBe("EraBarrierBlocked:57014");
    } finally { await holder.query("ROLLBACK"); holder.release(); }
    expect((await suite.pool.query("SELECT era::text FROM consent_era")).rows[0].era).toBe("1");
  });

  it("P6 a zero or negative budget fails closed without setting a 0 (= unlimited) timeout", async () => {
    for (const lockTimeoutMs of [0, -5]) {
      expect(await outcome(enforceEraBarrier(suite.pool, 2, { lockTimeoutMs }))).toBe("EraBarrierBlocked:");
    }
    expect((await suite.pool.query("SELECT era::text FROM consent_era")).rows[0].era).toBe("1");
  });
});
