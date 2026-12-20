import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { readConfig } from "./config.js";
import { createWorld, insertJoin } from "./join-fixtures.js";
import { drainDetached, joinChecker, processInboxEvent, retryInbox } from "./rooms/join-check.js";
import { joinClock } from "./rooms/join-phases.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// PR #110 fix pass: F-T-019-1522 (atomic fresh check plus complete; retryInbox retains), F-T-019-1523 (no path drops a
// failed upsert without an entry or an alert) and the 1501 write-failure case.

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { if (!skipDbTests) db = await isolatedDatabase(); }, 15000);
afterAll(async () => { await db?.close(); }, 15000);

const offline = async () => { throw new Error("unavailable"); };
const stored = { event_id: "EV_stub", kind: "participant_joined", work: "check", room_name: "R", room_sid: "RM_1",
  identity: "u", participant_sid: "PA_1" };
const target = { id: "EV_stub", roomName: "R", roomSid: "RM_1", identity: "u", participantSid: "PA_1" };
const stubPool = { query: async (sql: string) => ({ rows: sql.startsWith("SELECT") ? [stored] : [] }), connect: offline } as unknown as Pool;
const stubServices = (extra: object = {}) => ({ pool: stubPool, config: readConfig({ DEPLOY_ENV: "test" }),
  media: { rooms: offline }, warnRoomCleanup() {}, ...extra }) as unknown as Services;

describe("F-T-019-1523 a failed upsert is never dropped without an entry or an alert", () => {
  it("joinChecker().failClosed raises livekit_removal_unpersisted when it has no retention set", async () => {
    const warnUnpersistedRemoval = vi.fn();
    await joinChecker(stubServices({ warnUnpersistedRemoval })).failClosed(target);
    expect(warnUnpersistedRemoval).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("retryInbox without a retention set raises it for a failed check and a failed upsert", async () => {
    const warnUnpersistedRemoval = vi.fn();
    await retryInbox(stubServices({ warnUnpersistedRemoval }));
    expect(warnUnpersistedRemoval).toHaveBeenCalledExactlyOnceWith(1);
  });
});

describe("F-T-019-1522", () => {
  it("retryInbox passes a failed fail-closed upsert to the retention set", async () => {
    const alerts: number[] = [];
    const retries = joinChecker(stubServices()).createRemovalRetries((count) => alerts.push(count));
    await retries.retryInbox();
    expect(alerts).toEqual([1]);
    await retries.close();
    expect(alerts).toEqual([1, 1]);
  });

  it.skipIf(skipDbTests)("the fresh check and the completion commit or roll back together", async () => {
    const w = await createWorld(db.pool);
    const item = await insertJoin(db.pool, w);
    await db.pool.query("UPDATE livekit_inbox SET work = 'remove' WHERE event_id = $1", [item.id]);
    // Any write that marks the row done fails, on a transaction client or directly on the pool.
    const guard = <T>(sql: string, run: () => Promise<T>) => {
      if (/SET state = 'done'/.test(sql)) return Promise.reject(new Error("unavailable"));
      return run();
    };
    const pool = {
      query: (sql: string, values?: unknown[]) => guard(sql, () => db.pool.query(sql, values)),
      connect: async () => {
        const client = await db.pool.connect();
        return { query: (sql: string, values?: unknown[]) => guard(sql, () => client.query(sql, values)),
          release: (error?: Error | boolean) => client.release(error) };
      },
    } as unknown as Pool;
    const media = { rooms: async () => [{ name: w.id, sid: w.sid, metadata: w.nonce }],
      participants: async () => [{ identity: w.identity.callee, sid: "PA_new" }], remove: async () => undefined };
    const svc = { pool, config: db.config, media, warnRoomCleanup() {} } as unknown as Services;
    await processInboxEvent(svc, item.id);
    await drainDetached(svc);
    expect((await db.pool.query("SELECT event_id, state, work FROM livekit_inbox WHERE room_sid = $1", [w.sid])).rows)
      .toEqual([{ event_id: item.id, state: "pending", work: "remove" }]);
  });
});

it("F-T-019-1501 an entry stays, and counts the attempt, while the replacement's write fails", async () => {
  let time = 0;
  const timers = new Set<{ at: number; wake: () => void }>();
  vi.spyOn(joinClock, "now").mockImplementation(() => time);
  vi.spyOn(joinClock, "schedule").mockImplementation((delay, wake) => {
    const timer = { at: time + delay, wake };
    timers.add(timer);
    return () => { timers.delete(timer); };
  });
  const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve)); };
  let listed = false;
  const media = { rooms: async () => {
    if (!listed) throw new Error("unavailable");
    return [{ name: "R", sid: "RM_1" }];
  }, participants: async () => [{ identity: "u", sid: "PA_new" }] };
  const svc = stubServices({ media });
  const alerts: number[] = [];
  const retries = joinChecker(svc).createRemovalRetries((count) => alerts.push(count));
  try {
    await retries.failClosed(target);
    expect(timers.size).toBe(1);
    listed = true;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const [next] = [...timers];
      time = next!.at;
      timers.delete(next!);
      next!.wake();
      await flush();
      // The pass is done with a replacement, but its write failed: the entry is retried with a longer backoff.
      expect([...timers].map((timer) => timer.at - time)).toEqual([(attempt + 1) * 1000]);
    }
    expect(alerts).toEqual([1]);
  } finally {
    vi.restoreAllMocks();
    await retries.close();
  }
});
