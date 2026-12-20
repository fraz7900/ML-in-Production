import { once } from "node:events";

import { ServerEvent } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { expect, it } from "vitest";

import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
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

it.skipIf(skipDbTests)("F-T-030-901 socket authorization shares the recipient's one foreground slot", async () => {
  const f = await fixture(1);
  try {
    const [viewer, friend, other] = await f.scenario.users(3) as [User, User, User];
    const pair = await f.scenario.callEnabled(viewer, friend);
    const unrelated = await f.scenario.befriend(viewer, other);
    const lock = await f.lock();
    await f.app.ready();
    const socket = await f.app.injectWS("/v1/events", {
      headers: { "sec-websocket-protocol": `${EVENT_PROTOCOL}, ${viewer.sessionToken}` },
    });
    try {
      const next = async () => {
        const [data] = await once(socket, "message", { signal: AbortSignal.timeout(2_500) });
        const event = ServerEvent.parse(JSON.parse(String(data)));
        return event.type === "chat.message" ? event.message.text : event.type;
      };
      const idle = next();
      expect((await f.chat(friend, pair, "idle")).statusCode).toBe(201);
      expect(await idle).toBe("idle");
      const work = f.scenario.start(() => f.chat(viewer, unrelated, "park this message"));
      await lock.blocked(1);
      const frame = next();
      expect((await f.chat(friend, pair, "busy")).statusCode).toBe(201);
      const beforeRelease = await Promise.race([frame, new Promise<string>((resolve) => {
        setTimeout(() => resolve("waiting"), 300);
      })]);
      expect(work.done).toBe(false);
      await lock.release();
      expect((await work.promise).statusCode).toBe(201);
      expect(await frame).toBe("busy");
      expect(beforeRelease).toBe("waiting");
    } finally {
      socket.terminate();
    }
  } finally {
    await f.close();
  }
}, 15_000);
