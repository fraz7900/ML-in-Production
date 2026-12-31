import { spawn, spawnSync } from "node:child_process";
import net from "node:net";
import { fileURLToPath } from "node:url";

import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const backendDir = fileURLToPath(new URL("..", import.meta.url));
const entryArgs = ["--import", "tsx", "src/index.ts"];

function listenOnFreePort(): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function portOf(server: net.Server): number {
  const address = server.address();
  if (typeof address !== "object" || address === null) throw new Error("no port");
  return address.port;
}

function closeServer(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe("buildApp", () => {
  it("fails startup with a fixed code when DEPLOY_ENV is missing outside tests", () => {
    const env = { ...process.env, NODE_ENV: "development", PORT: "invalid",
      LIVEKIT_URL: "ws://localhost:7880" };
    Reflect.deleteProperty(env, "DEPLOY_ENV");
    const result = spawnSync(process.execPath, entryArgs, {
      cwd: backendDir, env, encoding: "utf8", timeout: 10_000,
    });
    expect(result.stderr).toBe("deploy_env_required\n");
    expect(result.stdout).toBe("");
    expect(result.status).toBe(1);
  });

  it("F-T-016-6: fails startup with a fixed code when NODE_ENV=test but DEPLOY_ENV is missing", () => {
    const env = { ...process.env, NODE_ENV: "test", PORT: "invalid", LIVEKIT_URL: "ws://localhost:7880" };
    Reflect.deleteProperty(env, "DEPLOY_ENV");
    const result = spawnSync(process.execPath, entryArgs, {
      cwd: backendDir, env, encoding: "utf8", timeout: 10_000,
    });
    expect(result.stderr).toBe("deploy_env_required\n");
    expect(result.stdout).toBe("");
    expect(result.status).toBe(1);
  });

  it("serves /healthz", async () => {
    const app = buildApp();
    const response = await app.inject("/healthz");
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
  });

  it("answers a malformed URL with a generic 400", async () => {
    const app = buildApp();
    const response = await app.inject("/bad/%zz?email=a@b.co");
    await app.close();

    expect(response.statusCode).toBe(400);
    expect(response.body).toBe('{"error":"bad_request"}');
  });

  it("answers an unknown route with a generic 404", async () => {
    const app = buildApp();
    const response = await app.inject("/private/secret?email=a@b.co");
    await app.close();

    expect(response.statusCode).toBe(404);
    expect(response.body).toBe('{"error":"not_found"}');
  });

  it("answers a thrown error with a generic 500", async () => {
    const app = buildApp();
    app.get("/boom", async () => {
      throw new Error("leak a@b.co 203.0.113.7");
    });
    const response = await app.inject("/boom?email=a@b.co");
    await app.close();

    expect(response.statusCode).toBe(500);
    expect(response.body).toBe('{"error":"internal"}');
  });

  it("answers hostile thrown values with a generic 500", async () => {
    const app = buildApp();
    app.get("/null", async () => {
      throw null;
    });
    app.get("/probe", async (req) => {
      throw {
        get statusCode(): number {
          throw new Error(req.url);
        },
      };
    });
    app.get("/string-status", async () => {
      throw { statusCode: "400" };
    });

    for (const url of ["/null", "/probe?email=a@b.co", "/string-status"]) {
      const response = await app.inject(url);
      expect(response.statusCode).toBe(500);
      expect(response.body).toBe('{"error":"internal"}');
      expect(response.body).not.toMatch(/probe|email|a@b\.co|Cannot read/);
    }
    await app.close();
  });

  it("answers a thrown 4xx error with a generic 400", async () => {
    const app = buildApp();
    app.get("/client", async () => {
      throw Object.assign(new Error("bad input a@b.co"), { statusCode: 400 });
    });
    const response = await app.inject("/client");
    await app.close();

    expect(response.statusCode).toBe(400);
    expect(response.body).toBe('{"error":"bad_request"}');
  });
  it("filters child bindings, request paths and errors thrown after reply", async () => {
    const lines: string[] = [];
    const app = buildApp({ log: (line) => lines.push(line) });
    app.get("/probe/:id", async (request, reply) => {
      request.log.child({ accountId: "acct_private", route: "/private", pid: 1337 })
        .warn({ status: 401, token: "token_xyz" }, "Jane Smith 203.0.113.7");
      void reply.send({ ok: true });
      throw new Error("CHAT_TEXT_42");
    });
    try {
      expect((await app.inject("/probe/secret?email=a@b.co")).statusCode).toBe(200);
      expect((await app.inject("/bad/%zz?email=a@b.co")).statusCode).toBe(400);
      expect((await app.inject("/secret?email=a@b.co")).statusCode).toBe(404);
      await new Promise((resolve) => setImmediate(resolve));
      expect(lines.join("")).not.toMatch(/acct_private|1337|token_xyz|Jane Smith|203\.0\.113|CHAT_TEXT|email|%zz|secret/);
      const records = lines.map((line) => JSON.parse(line));
      expect(records).toContainEqual(expect.objectContaining({ route: "/probe/:id", status: 200 }));
      expect(records).toContainEqual(expect.objectContaining({ route: "unknown", status: 400, error: "bad_request" }));
      expect(records).toContainEqual(expect.objectContaining({ route: "unknown", status: 404, error: "not_found" }));
      expect(records.filter((record) => record.error === "internal")).toHaveLength(2);
      expect(records.flatMap(Object.keys).every((key) => ["method", "route", "status", "duration", "error"].includes(key))).toBe(true);
    } finally {
      await app.close();
    }
  });

  it("registers health and no random pairing route", async () => {
    const app = buildApp();
    const paths: string[] = [];
    // Existing synchronous routes are available via the router, including routes in plugins after ready.
    app.addHook("onRoute", (route) => { paths.push(route.url); });
    await app.ready();
    expect((await app.inject("/health")).json()).toEqual({ ok: true });
    expect(app.printRoutes({ commonPrefix: false })).not.toMatch(/random|next|match|queue|shuffle|roulette/i);
    expect(paths).toContain("/v1/events");
    await app.close();
  });

});

describe.skipIf(skipDbTests)("entry point (requires local Postgres and Redis; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await db?.close(); });
  it("591: a Redis ping that finishes after close starts no maintenance timers", async () => {
    let reachPing!: () => void;
    let releasePing!: () => void;
    const pinged = new Promise<void>((resolve) => { reachPing = resolve; });
    const pong = new Promise<void>((resolve) => { releasePing = resolve; });
    vi.spyOn(Redis.prototype, "ping").mockImplementationOnce(async () => {
      reachPing();
      await pong;
      return "PONG";
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    const app = buildApp({ config: db.config, pool: db.pool, maintenance: true, redisPrefix: db.redisPrefix });
    try {
      const ready = Promise.resolve(app.ready()).catch((error: unknown) => error);
      await pinged;
      await vi.advanceTimersByTimeAsync(11_000);
      expect(await ready).toMatchObject({ code: "FST_ERR_HOOK_TIMEOUT" });
      vi.useRealTimers();
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      await app.close();
      const timers = vi.spyOn(globalThis, "setInterval");
      releasePing();
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(timers).not.toHaveBeenCalled();
    } finally {
      releasePing();
      vi.restoreAllMocks();
      vi.useRealTimers();
      await app.close();
    }
  });
  it.each(["PORT", "LIVEKIT_WEBHOOK_PORT"])("prints only port_in_use when %s is taken", async (name) => {
    const probes = [await listenOnFreePort(), await listenOnFreePort()] as const;
    const blocker = await listenOnFreePort();
    const [port, webhookPort] = probes.map((probe) => String(portOf(probe)));
    await Promise.all(probes.map(closeServer));
    try {
      const result = spawnSync(process.execPath, entryArgs, {
        cwd: backendDir,
        // Both ports are our own, so that only the blocked one can be what is taken (F-T-051-1397).
        env: { ...process.env, DEPLOY_ENV: "test", DATABASE_URL: db.config.DATABASE_URL, PORT: port,
          LIVEKIT_WEBHOOK_PORT: webhookPort, LIVEKIT_WEBHOOK_ENABLED: "true",
          [name]: String(portOf(blocker)) },
        encoding: "utf8",
        timeout: 15000,
      });

      expect(result.status).toBe(1);
      expect(result.error).toBeUndefined();
      expect(result.stderr).toMatch(/^port_in_use\n$/);
      expect(result.stdout).toBe("");
    } finally {
      await closeServer(blocker);
    }
  });

  it("still prints only startup_failed when the database does not answer", async () => {
    const probe = await listenOnFreePort();
    const closed = portOf(probe);
    await closeServer(probe);
    const url = new URL(db.config.DATABASE_URL);
    url.port = String(closed);
    const result = spawnSync(process.execPath, entryArgs, {
      cwd: backendDir,
      env: { ...process.env, DEPLOY_ENV: "test", DATABASE_URL: url.href },
      encoding: "utf8",
      timeout: 15000,
    });

    expect([result.status, result.stderr, result.stdout]).toEqual([1, "startup_failed\n", ""]);
  });

  it("filters stdout, stderr and process warnings through startup, requests and shutdown", async () => {
    const probe = await listenOnFreePort();
    const port = portOf(probe);
    await closeServer(probe);

    const harness = `
      await import("./src/index.ts");
      process.emitWarning("warning for 203.0.113.7", { type: "DeprecationWarning", code: "secret_warning" });
      console.log("handle_xyz");
      process.stderr.write("token_xyz\\n");
    `;
    const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", harness], {
      cwd: backendDir,
      env: { ...process.env, DEPLOY_ENV: "test", DATABASE_URL: db.config.DATABASE_URL, PORT: String(port),
        YAARIAN_COMMIT: "0123456789".repeat(4) },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    const exited = new Promise((resolve) => child.once("exit", resolve));

    let ready = false;
    for (let i = 0; i < 100 && !ready; i++) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/healthz`);
        ready = response.status === 200 && (await response.text()) === '{"ok":true}';
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    try {
      expect(ready).toBe(true);
      const result = await fetch(`http://127.0.0.1:${port}/secret?token=token_xyz`);
      expect(result.status).toBe(404);
    } finally {
      child.kill();
      expect(await exited).toBe(0);
    }
    expect(stderr).toBe("");
    const lines = stdout.trim().split("\n").map((line) => JSON.parse(line));
    expect(lines).toEqual([
      // What the start says of itself (T-051 J2b): the commit, and here calls on without the webhook.
      { commit: "0123456789".repeat(4) }, { error: "friend_calls_without_webhook" },
      { method: "GET", route: "unknown", status: 404, duration: expect.any(Number), error: "not_found" }]);
  });
});
