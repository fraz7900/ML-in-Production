import { once } from "node:events";
import { setTimeout } from "node:timers/promises";

import type { HTTPMethods } from "fastify";
import { expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { readConfig } from "./config.js";
import { Delivery, EVENT_PROTOCOL } from "./delivery.js";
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

it.skipIf(skipDbTests)("F-T-030-901 (D-181) serializes a recipient's socket authorizations independently of REST", async () => {
  const f = await fixture(1);
  const subscribe = vi.spyOn(Delivery.prototype, "subscribe");
  let releaseFirst!: () => void;
  const holdFirst = new Promise<void>((resolve) => { releaseFirst = resolve; });
  try {
    const [viewer, friend, other] = await f.scenario.users(3) as [User, User, User];
    const pair = await f.scenario.callEnabled(viewer, friend);
    const unrelated = await f.scenario.befriend(viewer, other);
    const lock = await f.lock();
    await f.app.ready();
    const connect = () => f.app.injectWS("/v1/events", {
      headers: { "sec-websocket-protocol": `${EVENT_PROTOCOL}, ${viewer.sessionToken}` },
    });
    const firstSocket = await connect();
    const secondSocket = await connect();
    try {
      const work = f.scenario.start(() => f.chat(viewer, unrelated, "park this message"));
      await lock.blocked(1);
      // Exercise the app's per-socket callbacks concurrently. The ordinary delivery queue serializes dispatch by recipient.
      const [firstSend, secondSend] = subscribe.mock.calls
        .filter(([account]) => account === viewer.accountId).map(([, send]) => send);
      let admitFirst!: () => void;
      const firstAdmitted = new Promise<void>((resolve) => { admitFirst = resolve; });
      const first = firstSend!(() => "first", async () => {
        admitFirst();
        await holdFirst;
        return true;
      });
      await Promise.race([firstAdmitted, setTimeout(1_500).then(() => { throw new Error("First socket did not enter"); })]);
      expect(work.done).toBe(false);

      await lock.release();
      expect((await work.promise).statusCode).toBe(201);
      expect((await f.consent(viewer, pair)).statusCode).toBe(200);

      const frame = once(secondSocket, "message", { signal: AbortSignal.timeout(3_000) });
      const second = secondSend!(() => "second");
      const beforeRelease = await Promise.race([frame.then(() => "sent"), setTimeout(300, "waiting")]);
      releaseFirst();
      const [[data]] = await Promise.all([frame, first, second]);
      expect(String(data)).toBe("second");
      expect(beforeRelease).toBe("waiting");
    } finally {
      releaseFirst();
      firstSocket.terminate();
      secondSocket.terminate();
    }
  } finally {
    subscribe.mockRestore();
    await f.close();
  }
}, 15_000);
