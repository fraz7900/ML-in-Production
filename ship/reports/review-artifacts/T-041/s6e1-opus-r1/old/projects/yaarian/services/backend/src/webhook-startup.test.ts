import { createServer, type AddressInfo, type Server } from "node:net";

import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";
import { readConfig } from "./config.js";
import { createWorld, joinedEvent, postSigned } from "./join-fixtures.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-019.1g-i (join-check design 1, D-188): the call and token routes are registered only after the webhook listener is
// bound, and a bind failure aborts startup before the API listens.

const TOKEN_ROUTE = "/v1/calls/:callId/token";
const CALLS_ROUTE = "/v1/calls";

const open: Array<() => Promise<unknown>> = [];
afterEach(async () => { while (open.length) await open.pop()!(); });

const webhookConfig = (extra: Record<string, string> = {}) => readConfig({
  DEPLOY_ENV: "test", LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_WEBHOOK_PORT: "0", ...extra,
});

function track<T extends FastifyInstance>(app: T): T { open.push(() => app.close()); return app; }

async function occupy(): Promise<{ port: number; server: Server }> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  open.push(() => new Promise((resolve) => server.close(resolve)));
  return { port: (server.address() as AddressInfo).port, server };
}

describe("webhook listener ordering and startup", () => {
  it("binds the webhook listener before the call and token routes are registered", async () => {
    const app = track(buildApp({ config: webhookConfig() }));
    const boundWhenRegistered: Record<string, boolean> = {};
    app.addHook("onRoute", (route) => {
      if (route.url === TOKEN_ROUTE || route.url === CALLS_ROUTE) boundWhenRegistered[route.url] = app.webhookAddress() !== undefined;
    });
    await app.ready();
    expect(boundWhenRegistered).toEqual({ [CALLS_ROUTE]: true, [TOKEN_ROUTE]: true });
  });

  it("serves the webhook on its own port and not on the API server, and closes both together", async () => {
    const app = track(buildApp({ config: webhookConfig() }));
    await app.ready();
    const address = app.webhookAddress();
    expect(address?.address).toBe("127.0.0.1");
    const rejected = await fetch(`http://127.0.0.1:${address!.port}/internal/livekit`, { method: "POST",
      headers: { "content-type": "application/webhook+json" }, body: "{}" });
    expect(rejected.status).toBe(401);
    expect((await app.inject({ method: "POST", url: "/internal/livekit", payload: {} })).statusCode).toBe(404);
    await app.close();
    await expect(fetch(`http://127.0.0.1:${address!.port}/internal/livekit`, { method: "POST" })).rejects.toThrow();
  });

  it("does not start a webhook listener when the webhook is disabled", async () => {
    const app = track(buildApp({ config: readConfig({ DEPLOY_ENV: "test" }) }));
    await app.ready();
    expect(app.webhookAddress()).toBeUndefined();
  });

  it("aborts startup when the webhook port is occupied, before the API listens and before any route exists", async () => {
    const { port } = await occupy();
    const app = track(buildApp({ config: webhookConfig({ LIVEKIT_WEBHOOK_PORT: String(port) }) }));
    const registered: string[] = [];
    app.addHook("onRoute", (route) => { registered.push(route.url); });
    await expect(startServer(app, 0)).rejects.toThrow(/EADDRINUSE/);
    expect(app.server.listening).toBe(false);
    expect(registered).not.toContain(TOKEN_ROUTE);
    expect(registered).not.toContain(CALLS_ROUTE);
  });
});

describe.skipIf(skipDbTests)("own_calls scope through the bound listener (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  it("answers 204, counts the event and touches no LiveKit room for a room that is no call of this database", async () => {
    const db = await isolatedDatabase();
    open.push(() => db.close());
    const mediaCalls: string[] = [];
    const record = (name: string) => async () => { mediaCalls.push(name); return []; };
    const media = { rooms: record("rooms"), participants: record("participants"), removeParticipant: record("remove"),
      deleteRoom: record("delete"), createRoom: record("create") } as unknown as Media;
    const lines: string[] = [];
    const config = webhookConfig({ DATABASE_URL: db.config.DATABASE_URL, REDIS_URL: db.config.REDIS_URL });
    expect(config.LIVEKIT_ROOM_SCOPE).toBe("own_calls");
    const app = track(buildApp({ config, pool: db.pool, media, redisPrefix: db.redisPrefix, log: (line) => lines.push(line) }));
    await app.ready();
    const world = await createWorld(db.pool);
    const foreign = { ...joinedEvent(world, "PA_foreign"), room: { name: "call_of_another_suite", sid: "RM_foreign" } };
    const reply = await postSigned(app.webhookAddress()!.port, foreign);
    expect(reply).toEqual({ status: 204, body: "" });
    expect(lines.some((line) => line.includes('"livekit_event_ignored"'))).toBe(true);
    expect(mediaCalls).toEqual([]);
    const { rows } = await db.pool.query("SELECT state FROM livekit_inbox WHERE event_id = $1", [foreign.id]);
    expect(rows).toEqual([{ state: "done" }]);
  });
});
