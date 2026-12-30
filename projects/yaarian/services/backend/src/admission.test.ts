import { once } from "node:events";

import { ServerEvent } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";
import { readConfig } from "./config.js";
import { budgetExpired } from "./auth/deadline.js";
import { viewer as sessionViewer } from "./auth/routes.js";
import { EVENT_PROTOCOL } from "./delivery.js";
import { idleMedia, PairLockScenario, type User } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

async function fixture(slots?: number) {
  const suite = await isolatedDatabase();
  const scenario = new PairLockScenario(suite);
  const config = readConfig({ ...process.env, DATABASE_URL: suite.config.DATABASE_URL,
    DB_VIEWER_SLOTS: slots === undefined ? undefined : String(slots) });
  const app = buildApp({ config, redisPrefix: suite.redisPrefix, media: idleMedia });
  const url = (id: string, route: string) => `/v1/friendships/${id}/${route}`;
  const headers = (user: User) => ({ authorization: `Bearer ${user.sessionToken}` });
  const send = (user: User, method: HTTPMethods, path: string, payload?: object) =>
    app.inject({ method, url: path, headers: headers(user), ...(payload ? { payload } : {}) });
  const chat = (user: User, id: string, text: string) => send(user, "POST", url(id, "messages"), { friendshipId: id, text });
  const consent = (user: User, id: string) => send(user, "GET", url(id, "call-consent"));
  const lock = async () => {
    // A BEFORE trigger waits before the insert can take FK locks. Shared waits let all parked writers run after release.
    await suite.pool.query(`CREATE FUNCTION pause_slow_chat() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.text = 'park this message' THEN
          PERFORM pg_advisory_xact_lock_shared(hashtextextended(current_schema()::text, 715934102));
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER pause_slow_chat BEFORE INSERT ON messages FOR EACH ROW EXECUTE FUNCTION pause_slow_chat()`);
    const role = scenario.role("holder");
    const holder = await scenario.hold(role, ["SELECT pg_advisory_xact_lock(hashtextextended(current_schema()::text, 715934102))"]);
    const blocked = async (count: number) => scenario.until(`${count} chat writes parked`, async () => {
      const { rows } = await suite.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM pg_stat_activity AS activity
        WHERE datname = current_database() AND application_name = 'yaarian_foreground'
        AND wait_event = 'advisory' AND query LIKE 'INSERT INTO messages%'
        AND EXISTS (SELECT 1 FROM pg_stat_activity AS owner WHERE owner.application_name = $1
          AND owner.pid = ANY(pg_blocking_pids(activity.pid)))`, [role.appName]);
      return rows[0]!.n === count;
    });
    return { ...holder, blocked };
  };
  return { suite, scenario, app, url, headers, send, chat, consent, lock,
    close: async () => { await scenario.finish(); await app.close(); await suite.close(); } };
}

it.skipIf(skipDbTests)("P1 a friend with both slots occupied cannot consume the viewer's capacity", async () => {
  const f = await fixture();
  try {
    const [viewer, friend, otherA, otherB] = await f.scenario.users(4) as [User, User, User, User];
    const pair = await f.scenario.callEnabled(viewer, friend);
    const otherPairs = [await f.scenario.befriend(friend, otherA), await f.scenario.befriend(friend, otherB)];
    const lock = await f.lock();
    const sample = async () => {
      const started = performance.now();
      const get = await f.consent(viewer, pair);
      const put = await f.send(viewer, "PUT", f.url(pair, "call-consent"), { friendshipId: pair, enabled: true });
      const chatGet = await f.send(viewer, "GET", f.url(pair, "messages"));
      const socket = await f.app.injectWS("/v1/events", {
        headers: { "sec-websocket-protocol": `${EVENT_PROTOCOL}, ${viewer.sessionToken}` },
      });
      try {
        const frame = once(socket, "message", { signal: AbortSignal.timeout(2_000) });
        const [chatPost, [data]] = await Promise.all([f.chat(viewer, pair, "viewer message"), frame]);
        const event = ServerEvent.parse(JSON.parse(String(data)));
        expect(event.type).toBe("chat.message");
        expect(performance.now() - started).toBeLessThan(2_000);
        return {
          status: [get.statusCode, put.statusCode, chatGet.statusCode, chatPost.statusCode],
          errors: [get, put, chatGet, chatPost].map((reply) => reply.json<{ error?: string }>().error),
        };
      } finally {
        socket.terminate();
      }
    };
    const idle = await sample();
    expect(idle).toEqual({ status: [200, 200, 200, 201], errors: Array(4).fill(undefined) });
    const writes = otherPairs.map((id) => f.scenario.start(() => f.chat(friend, id, "park this message")));
    await lock.blocked(2);
    expect(await sample()).toEqual(idle);
    const excess = await f.consent(friend, pair);
    expect(excess.statusCode).toBe(503);
    expect(excess.json()).toEqual({ error: "internal" });
    expect(writes.every(({ done }) => !done)).toBe(true);
    await lock.release();
    expect((await Promise.all(writes.map(({ promise }) => promise))).map(({ statusCode }) => statusCode)).toEqual([201, 201]);
  } finally {
    await f.close();
  }
}, 15_000);

it.skipIf(skipDbTests)("P4 one viewer can repeatedly reacquire their slot after each exit", async () => {
  const f = await fixture(1);
  const abort = new AbortController();
  try {
    const [viewer, friend] = await f.scenario.users(2) as [User, User];
    const pair = await f.scenario.callEnabled(viewer, friend);
    const path = f.url(pair, "call-consent");
    const port = await startServer(f.app, 0);
    const lock = await f.lock();
    const socketClosed = new Promise<void>((resolve) => f.app.server.once("request", (_request, response) => {
      response.once("close", resolve);
    }));
    const cancelled = fetch(`http://127.0.0.1:${port}${f.url(pair, "messages")}`, {
      method: "POST", headers: { ...f.headers(viewer), "content-type": "application/json" }, signal: abort.signal,
      body: JSON.stringify({ friendshipId: pair, text: "park this message" }),
    }).then((reply) => reply.text()).catch((error: unknown) => error);
    await lock.blocked(1);
    const timedOut = await f.consent(viewer, pair);
    expect([timedOut.statusCode, timedOut.json()]).toEqual([503, { error: "internal" }]);
    abort.abort();
    expect(await cancelled).toMatchObject({ name: "AbortError" });
    await socketClosed;
    expect((await f.consent(viewer, pair)).statusCode).toBe(503);
    await lock.release();

    for (let i = 0; i < 60; ++i) {
      const success = await f.consent(viewer, pair);
      expect(success.statusCode).toBe(200);
      const invalid = await f.send(viewer, "PUT", path, { friendshipId: pair, enabled: "invalid" });
      expect(invalid.statusCode).toBe(400);
    }
  } finally {
    abort.abort();
    await f.close();
  }
  // Two waits of 2.5 s are the point of it, and then come 120 requests: 11 s on a busy machine, so 15 s was too near.
  // A slot that is not given back is still a 503 at the first request after it, long before this limit.
}, 60_000);

it.skipIf(skipDbTests)("P4 (F-T-030-902) a slot is released after an admitted handler throws 503", async () => {
  const f = await fixture(1);
  // A shared pool makes the test route's lookup an admitted foreground lookup (admitAuthenticated compares pool identity).
  const config = readConfig({ ...process.env, DATABASE_URL: f.suite.config.DATABASE_URL, DB_VIEWER_SLOTS: "1" });
  const app = buildApp({ config, pool: f.suite.pool, redisPrefix: f.suite.redisPrefix, media: idleMedia });
  try {
    const [user] = await f.scenario.users(1) as [User];
    let entered = 0;
    app.get("/admitted", async (request) => {
      await sessionViewer(f.suite.pool, request);
      if (++entered <= 3) throw budgetExpired();
      return { ok: true };
    });
    const request = () => app.inject({ method: "GET", url: "/admitted", headers: f.headers(user) });
    // With one slot, a leaked slot makes every later request wait out its budget instead of entering the handler.
    for (let attempt = 1; attempt <= 3; ++attempt) {
      const failed = await request();
      expect([entered, failed.statusCode, failed.json()]).toEqual([attempt, 503, { error: "internal" }]);
    }
    expect((await request()).statusCode).toBe(200);
    expect(entered).toBe(4);
  } finally {
    await app.close();
    await f.close();
  }
}, 30_000);
