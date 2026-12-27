// O: which intervals start when close() is asked for while the ping has no answer yet, with and without a hook timeout.
import { afterAll, beforeAll, describe, expect, it, vi } from "../../projects/yaarian/node_modules/vitest/dist/index.js";
import { Redis } from "../../projects/yaarian/node_modules/ioredis/built/index.js";
import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("O ready", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { db = await isolatedDatabase(); }, 30_000);
  afterAll(async () => { await db?.close(); }, 15_000);

  it("close() while the ping is pending, no hook timeout: what starts, what ends", async () => {
    let reach!: () => void, release!: () => void;
    const pinged = new Promise<void>((resolve) => { reach = resolve; });
    const pong = new Promise<void>((resolve) => { release = resolve; });
    vi.spyOn(Redis.prototype, "ping").mockImplementationOnce(async () => { reach(); await pong; return "PONG"; });
    const app = buildApp({ config: db.config, pool: db.pool, maintenance: true, redisPrefix: db.redisPrefix });
    void Promise.resolve(app.ready()).catch(() => undefined);
    await pinged;
    const closed = app.close();
    await new Promise((resolve) => setTimeout(resolve, 200));
    const started = vi.spyOn(globalThis, "setInterval");
    const cleared = vi.spyOn(globalThis, "clearInterval");
    release();
    await closed;
    await flush();
    const ids = started.mock.results.map((result) => result.value);
    const ended = new Set(cleared.mock.calls.map(([id]) => id));
    console.log("O-READY pending close: started", ids.length, "left running", ids.filter((id) => !ended.has(id as never)).length,
      "still armed", ids.filter((id) => !(id as unknown as { _destroyed: boolean })._destroyed).length);
    vi.restoreAllMocks();
    expect(ids.filter((id) => !(id as unknown as { _destroyed: boolean })._destroyed)).toEqual([]);
  });

  it("a normal start starts them and close ends them all", async () => {
    const started = vi.spyOn(globalThis, "setInterval");
    const app = buildApp({ config: db.config, pool: db.pool, maintenance: true, redisPrefix: db.redisPrefix });
    await app.ready();
    const ids = started.mock.results.map((result) => result.value as unknown as { _destroyed: boolean });
    const live = ids.filter((id) => !id._destroyed).length;
    await app.close();
    console.log("O-READY normal: started", ids.length, "live before close", live, "live after close", ids.filter((id) => !id._destroyed).length);
    vi.restoreAllMocks();
    expect(live).toBeGreaterThanOrEqual(3);
    expect(ids.every((id) => id._destroyed)).toBe(true);
  });
});
