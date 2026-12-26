import { once } from "node:events";
import { connect, createServer, type Socket } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { createReadiness } from "./ready.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe("the readiness look", () => {
  afterEach(() => { vi.useRealTimers(); });

  function looks(postgres: () => Promise<unknown>) {
    const asked = vi.fn(postgres);
    const changes: boolean[] = [];
    let time = 0;
    const ready = createReadiness({ migrated: () => true, postgres: asked, redis: async () => "PONG" },
      (good) => changes.push(good), () => time);
    return { ready, asked, changes, pass: (ms: number) => { time += ms; } };
  }

  it("answers no at the limit and asks nothing again while a check hangs", async () => {
    vi.useFakeTimers();
    const { ready, asked, pass } = looks(() => new Promise(() => undefined));
    const first = [ready(), ready(), ready()];
    let answered = false;
    void first[0]!.then(() => { answered = true; });
    await vi.advanceTimersByTimeAsync(999);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await Promise.all(first)).toEqual([false, false, false]);
    pass(1_000);
    const later = ready();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await later).toBe(false);
    expect(asked).toHaveBeenCalledTimes(1);
  });

  // F-T-051-331: the one second is counted from the start of the check, whenever its callbacks get to run.
  it("says no to an answer that took longer than the limit, also when the timer is late itself", async () => {
    let time = 0;
    const ready = createReadiness({ migrated: () => true, redis: async () => "PONG",
      postgres: async () => { time += 1_300; } }, () => undefined, () => time);
    expect(await ready()).toBe(false);
  });

  // F-T-051-413: when time passes during the await, the check after Promise.race must reject the late answer.
  it("says no when the limit passes while waiting for the answer", async () => {
    let time = 0;
    const ready = createReadiness({ migrated: () => true, redis: async () => "PONG",
      postgres: async () => { await Promise.resolve(); time += 1_300; } }, () => undefined, () => time);
    expect(await ready()).toBe(false);
  });

  it("is not made ready by an old check that answers at last, only by a fresh one", async () => {
    vi.useFakeTimers();
    const answers: Array<() => void> = [];
    const { ready, asked, pass } = looks(() => new Promise<void>((resolve) => { answers.push(resolve); }));
    const first = ready();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await first).toBe(false);
    pass(2_000);
    const later = ready();
    answers[0]!();
    expect(await later).toBe(false);
    await vi.advanceTimersByTimeAsync(0); // the old check is over before the next look
    expect(asked).toHaveBeenCalledTimes(1);
    pass(1_000);
    const fresh = ready();
    answers[1]!();
    expect(await fresh).toBe(true);
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it("keeps a result for one second and reports only the changes", async () => {
    let fails = false;
    const { ready, asked, changes, pass } = looks(async () => { if (fails) throw new Error("down"); });
    expect(await ready()).toBe(true);
    fails = true;
    pass(999);
    expect(await ready()).toBe(true);
    expect(asked).toHaveBeenCalledTimes(1);
    for (const expected of [false, false, true, true]) {
      fails = !expected;
      pass(1_000);
      expect(await ready()).toBe(expected);
    }
    expect(changes).toEqual([false, true]);
  });
});

// A forwarder that can stall, as a database or Redis that accepts and does not answer for a while. It loses no bytes.
async function stallable(target: string, defaultPort: number) {
  const url = new URL(target);
  const [port, host] = [Number(url.port || defaultPort), url.hostname]; // url is rewritten below
  const sockets: Socket[] = [];
  let silent = false;
  let connections = 0;
  const server = createServer((client) => {
    connections++;
    const upstream = connect(port, host);
    sockets.push(client, upstream);
    for (const [from, to] of [[client, upstream], [upstream, client]] as const) {
      from.pipe(to);
      from.on("error", () => undefined).on("close", () => to.destroy());
      if (silent) from.pause();
    }
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  url.hostname = "127.0.0.1";
  url.port = String(typeof address === "object" && address ? address.port : 0);
  return {
    url: url.href,
    connections: () => connections,
    stall(on: boolean) { silent = on; for (const socket of sockets) { if (on) socket.pause(); else socket.resume(); } },
    // The connections open now are lost for good: what they send goes nowhere. New ones work.
    swallow() { for (const socket of sockets) { socket.unpipe(); socket.resume(); } },
    close: () => { server.close(); for (const socket of sockets) socket.destroy(); },
  };
}

describe.skipIf(skipDbTests)("GET /readyz", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { db = await isolatedDatabase(); });
  afterAll(async () => { await db.close(); });

  async function answer(app: ReturnType<typeof buildApp>) {
    await delay(1_050); // past the age of a kept result
    const reply = await app.inject("/readyz");
    return [reply.statusCode, reply.json<unknown>()];
  }

  it("says not ready, and only that, on an app that has not run the migrations", async () => {
    const lines: string[] = [];
    const app = buildApp({ config: db.config, pool: db.pool, redisPrefix: db.redisPrefix, log: (line) => lines.push(line) });
    try {
      expect(await answer(app)).toEqual([503, { error: "not_ready" }]);
      expect(lines).toEqual(['{"error":"not_ready"}\n']);
    } finally {
      await app.close();
    }
  });

  it("says not ready on a database that only reads", async () => {
    const url = new URL(db.config.DATABASE_URL);
    url.searchParams.set("options", `${url.searchParams.get("options") ?? ""} -c default_transaction_read_only=on`);
    const app = buildApp({ config: { ...db.config, DATABASE_URL: url.href }, pool: db.pool, redisPrefix: db.redisPrefix,
      maintenance: true });
    try {
      await app.ready();
      expect(await answer(app)).toEqual([503, { error: "not_ready" }]);
    } finally {
      await app.close();
    }
  });

  it("answers 200 again after its open database connection was lost for good", async () => {
    const proxy = await stallable(db.config.DATABASE_URL, 5432);
    const app = buildApp({ config: { ...db.config, DATABASE_URL: proxy.url }, pool: db.pool, redisPrefix: db.redisPrefix,
      maintenance: true });
    try {
      await app.ready();
      expect(await answer(app)).toEqual([200, { ok: true }]);
      proxy.swallow();
      expect(await answer(app)).toEqual([503, { error: "not_ready" }]);
      expect(await answer(app)).toEqual([200, { ok: true }]);
    } finally {
      proxy.close();
      await app.close();
    }
  }, 20_000);

  it.each(["postgres", "redis"] as const)("follows %s when it stalls and comes back", async (name) => {
    const proxy = name === "postgres" ? await stallable(db.config.DATABASE_URL, 5432)
      : await stallable(db.config.REDIS_URL, 6379);
    const lines: string[] = [];
    const config = { ...db.config, [name === "postgres" ? "DATABASE_URL" : "REDIS_URL"]: proxy.url };
    const app = buildApp({ config, pool: db.pool, redisPrefix: db.redisPrefix, maintenance: true,
      log: (line) => lines.push(line) });
    try {
      await app.ready();
      expect(await answer(app)).toEqual([200, { ok: true }]);
      expect(lines).toEqual([]);
      // Only the look itself goes through the forwarder for Postgres: one connection, kept between looks.
      expect(await answer(app)).toEqual([200, { ok: true }]);
      if (name === "postgres") expect(proxy.connections()).toBe(1);
      proxy.stall(true);
      const asked = performance.now();
      expect(await answer(app)).toEqual([503, { error: "not_ready" }]);
      expect(performance.now() - asked).toBeLessThan(1_050 + 1_400);
      proxy.stall(false);
      await expect.poll(async () => (await answer(app))[0], { timeout: 8_000 }).toBe(200);
      expect(lines.filter((line) => line.includes("ready"))).toEqual(['{"error":"not_ready"}\n', '{"error":"ready_again"}\n']);
    } finally {
      proxy.close();
      await app.close();
    }
  }, 20_000);
});
