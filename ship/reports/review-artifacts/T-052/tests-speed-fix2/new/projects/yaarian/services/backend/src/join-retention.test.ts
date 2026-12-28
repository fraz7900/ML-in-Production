import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { readConfig } from "./config.js";
import { createWorld, insertJoin } from "./join-fixtures.js";
import { drainDetached, joinChecker, processInboxEvent, retryInbox } from "./rooms/join-check.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// PR #110 fix pass: F-T-019-1522, F-T-019-1523 and the 1501 write-failure case.

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { if (!skipDbTests) db = await isolatedDatabase(); }, 15000);
afterAll(async () => { await db?.close(); }, 15000);

const offline = async () => { throw new Error("unavailable"); };
const stored = { event_id: "EV_stub", kind: "participant_joined", work: "check", room_name: "R", room_sid: "RM_1",
  identity: "u", participant_sid: "PA_1" };
const target = { id: "EV_stub", roomName: "R", roomSid: "RM_1", identity: "u", participantSid: "PA_1" };
// The database is down for every transaction; the maintenance pass can still read its due row.
const pool = { query: async (sql: string) => ({ rows: sql.startsWith("SELECT") ? [stored] : [] }), connect: offline } as unknown as Pool;
const stubServices = (extra: object = {}) => ({ pool, config: readConfig({ DEPLOY_ENV: "test" }),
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
    // The COMMIT of the step that inserted the fresh check fails: nothing from that step may stand.
    const failing = {
      query: (sql: string, values?: unknown[]) => db.pool.query(sql, values),
      connect: async () => {
        const client = await db.pool.connect();
        let inserted = false;
        return { release: (error?: Error | boolean) => client.release(error), query: (sql: string, values?: unknown[]) => {
          inserted ||= sql.includes("INSERT INTO livekit_inbox");
          if (!inserted || sql !== "COMMIT") return client.query(sql, values);
          return client.query("ROLLBACK").then(() => { throw new Error("unavailable"); });
        } };
      },
    } as unknown as Pool;
    const media = { rooms: async () => [{ name: w.id, sid: w.sid, metadata: w.nonce }],
      participants: async () => [{ identity: w.identity.callee, sid: "PA_new" }], remove: async () => undefined };
    const svc = { pool: failing, config: db.config, media, warnRoomCleanup() {} } as unknown as Services;
    await processInboxEvent(svc, item.id);
    await drainDetached(svc);
    expect((await db.pool.query("SELECT event_id, state, work FROM livekit_inbox WHERE room_sid = $1", [w.sid])).rows)
      .toEqual([{ event_id: item.id, state: "pending", work: "remove" }]);
  });
});

it("F-T-019-1501 an entry stays while the replacement's write keeps failing", async () => {
  let online = false;
  const participants = vi.fn(async () => [{ identity: "u", sid: "PA_new" }]);
  const media = { participants, rooms: async () => {
    if (!online) throw new Error("unavailable");
    return [{ name: "R", sid: "RM_1" }];
  } };
  const alerts: number[] = [];
  const retries = joinChecker(stubServices({ media })).createRemovalRetries((count) => alerts.push(count));
  await retries.failClosed(target);
  expect(alerts).toEqual([1]);
  online = true;
  await expect.poll(() => participants.mock.calls.length, { timeout: 3000 }).toBeGreaterThan(0);
  await retries.close();
  expect(alerts).toEqual([1, 1]);
});

// A pool whose every transaction fails, with a LiveKit that lists the room and shows a replacement participant.
const replaced = (extra: object = {}) => stubServices({ config: readConfig({ DEPLOY_ENV: "test", ROOM_CLEANUP_ALERT_ATTEMPTS: "1" }),
  media: { rooms: async () => [{ name: "R", sid: "RM_1" }], participants: async () => [{ identity: "u", sid: "PA_new" }] }, ...extra });

it("F-T-019-1581/1591 a first pass that finds a replacement and cannot write its fresh check retains the target", async () => {
  const alerts: number[] = [];
  const retries = joinChecker(replaced()).createRemovalRetries((count) => alerts.push(count));
  await retries.failClosed(target);
  expect(alerts).toEqual([1]);
  await retries.close();
  expect(alerts).toEqual([1, 1]);
});

it("F-T-019-1592 a failed replacement write in the retry counts an attempt", async () => {
  const warnRoomCleanup = vi.fn();
  let online = false;
  const media = { rooms: async () => {
    if (!online) throw new Error("unavailable");
    return [{ name: "R", sid: "RM_1" }];
  }, participants: async () => [{ identity: "u", sid: "PA_new" }] };
  const retries = joinChecker(replaced({ media, warnRoomCleanup })).createRemovalRetries(() => undefined);
  await retries.failClosed(target);
  expect(warnRoomCleanup).not.toHaveBeenCalled();
  online = true;
  // close() runs the one pending retry: it finds the replacement, the write fails, and the attempt threshold (1) is met.
  await retries.close();
  expect(warnRoomCleanup).toHaveBeenCalledOnce();
});
