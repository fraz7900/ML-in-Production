import type { Socket } from "node:net";

import type { PoolClient, QueryConfig } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { drainDetached, joinChecker, processInboxEvent } from "./rooms/join-check.js";
import { joinClock } from "./rooms/join-phases.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("join database expiry and retention", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await db?.close(); }, 15_000);

  const item = (id: string) => ({ id, roomName: "room_fixture", roomSid: "RM_fixture",
    identity: "participant_fixture", participantSid: "PA_fixture" });
  const offline = async () => { throw new Error("LiveKit unavailable"); };
  const services = (warnRoomCleanup = vi.fn()) => ({
    ...db, media: { rooms: offline }, warnRoomCleanup,
  }) as unknown as Services;

  it("AT-silent-call: ten silent U calls expire, discard their clients and retain the targets", async () => {
    const admit = vi.fn();
    const retries = joinChecker(services()).createRemovalRetries(admit);
    const sockets = new Set<Socket>();
    const removed = vi.fn();
    const timeouts: (number | undefined)[] = [];
    const queries = new Map<PoolClient, PoolClient["query"]>();
    const suppressReply = (client: PoolClient) => {
      const query = client.query;
      queries.set(client, query);
      client.query = function (...args: [string | (QueryConfig & { query_timeout?: number }), ...unknown[]]) {
        const [request] = args;
        const sql = typeof request === "string" ? request : request.text;
        if (sql.includes("DO UPDATE SET work") && sockets.size < 10) {
          timeouts.push(typeof request === "string" ? undefined : request.query_timeout);
          const { connection: { stream } } = client as PoolClient & { connection: { stream: Socket } };
          sockets.add(stream);
          stream.pause();
        }
        return Reflect.apply(query, client, args);
      } as PoolClient["query"];
    };
    const restoreQuery = (_error: Error | undefined, client: PoolClient) => {
      const query = queries.get(client);
      if (query) client.query = query;
      queries.delete(client);
    };
    db.pool.on("acquire", suppressReply);
    db.pool.on("remove", removed);
    db.pool.on("release", restoreQuery);
    const requests = Array.from({ length: 10 }, (_, index) => retries.failClosed(item(`silent_${index}`)));
    try {
      await expect.poll(() => sockets.size, { timeout: 1500 }).toBe(10);
      expect(db.pool.totalCount).toBe(10);
      expect(admit).not.toHaveBeenCalled();
      expect(timeouts).toEqual(Array<number>(10).fill(2500));
      await expect.poll(() => removed.mock.calls.length, { timeout: 3500 }).toBe(10);
      expect(admit.mock.calls).toEqual(Array<number[]>(10).fill([1]));
      expect((await db.pool.query("SELECT 1 AS ok")).rows).toEqual([{ ok: 1 }]);
    } finally {
      db.pool.off("acquire", suppressReply);
      db.pool.off("remove", removed);
      for (const socket of sockets) socket.resume();
      await Promise.all(requests);
      await drainDetached(db);
      db.pool.off("release", restoreQuery);
      await retries.close();
    }
  }, 10_000);

  it("AT-silent-call: the server ends a held idle intake and lets the next U commit", async () => {
    const holder = await db.pool.connect();
    const target = item("idle_intake");
    let disconnected = false;
    const ended = new Promise<void>((resolve, reject) => holder.once("error", (error: Error & { code?: string }) => {
      disconnected = true;
      holder.release(error);
      if (error.code === "25P03") resolve();
      else reject(error);
    }));
    const svc = services();
    try {
      expect((await holder.query("SHOW idle_in_transaction_session_timeout")).rows[0])
        .toEqual({ idle_in_transaction_session_timeout: "30s" });
      expect((await holder.query("SHOW statement_timeout")).rows[0]).toEqual({ statement_timeout: "12s" });
      await holder.query("BEGIN");
      await holder.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid)
        VALUES ($1, 'participant_joined', 1, $2, $3, $4, $5)`,
      [target.id, target.roomName, target.roomSid, target.identity, target.participantSid]);
      await ended;
      await joinChecker(svc).failClosed(target);
      expect((await db.pool.query("SELECT work FROM livekit_inbox WHERE event_id = $1", [target.id])).rows)
        .toEqual([{ work: "remove" }]);
    } finally {
      if (!disconnected) {
        await holder.query("ROLLBACK");
        holder.release();
      }
      await drainDetached(svc);
    }
  }, 40_000);

  it("AT-r10-alerts: saving at four attempts and 59 seconds preserves the alert clock", async () => {
    const warn = vi.fn();
    const svc = services(warn);
    const target = item("saved_alert_clock");
    const wakes: (() => void)[] = [];
    const timer = vi.spyOn(joinClock, "schedule").mockImplementation((delay, wake) => {
      if (delay % 1000 === 0 && delay <= 4000) {
        wakes.push(wake);
        return () => { const index = wakes.indexOf(wake); if (index >= 0) wakes.splice(index, 1); };
      }
      return () => undefined;
    });
    await db.pool.query("CREATE SEQUENCE expiry_alert_attempt");
    await db.pool.query(`CREATE FUNCTION reject_first_saves() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF nextval('expiry_alert_attempt') <= 4 THEN RAISE EXCEPTION 'unavailable'; END IF;
        RETURN NEW;
      END $$`);
    await db.pool.query(`CREATE TRIGGER reject_first_saves BEFORE INSERT ON livekit_inbox
      FOR EACH ROW EXECUTE FUNCTION reject_first_saves()`);
    const firstSeen = Date.now() - 59_000;
    const wall = vi.spyOn(Date, "now").mockReturnValue(firstSeen + 59_000);
    const retries = joinChecker(svc).createRemovalRetries(vi.fn());
    try {
      await retries.failClosed({ ...target, firstSeen });
      for (let attempt = 1; attempt <= 4; attempt++) {
        await expect.poll(() => wakes.length).toBe(1);
        wakes.shift()!();
      }
      await expect.poll(async () => (await db.pool.query(
        "SELECT attempts, received_at, alerted FROM livekit_inbox WHERE event_id = $1", [target.id],
      )).rows[0]).toEqual({ attempts: 4, received_at: new Date(firstSeen), alerted: false });
      expect(warn).not.toHaveBeenCalled();
      await processInboxEvent(svc, target.id);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      await retries.close();
      wall.mockRestore();
      timer.mockRestore();
      await db.pool.query("DROP TRIGGER reject_first_saves ON livekit_inbox");
    }
  });
});
