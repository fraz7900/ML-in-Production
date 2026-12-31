
import { vi } from "vitest";
const lost = vi.hoisted(()=>new Set<string>());
vi.mock("../rooms/media.js",async original => {
  const media = await original();
  return {...media, queueRoomCleanup: async (db, deliver, services, id, ...rest) => {
    const waiting = await db.query("SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))");
    if (waiting.rowCount) {
      lost.add(id);
      return false;
    }
    return media.queueRoomCleanup(db,deliver,services,id,...rest);
  }};
});
// T-027 slice 2 (U4): a removal beside whatever else happens to the pair, and beside a held call row.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import type { Person } from "../test-call-ends.js";
import { unfriendWorld, type UnfriendWorld } from "./test-unfriend.js";

describe.skipIf(skipDbTests)("T-027 removing a friend beside others (requires compose)", { timeout: 60_000 }, () => {
  let w: UnfriendWorld;
  beforeAll(async () => { w = await unfriendWorld(); }, 60_000);
  afterAll(async () => { await w?.close(); }, 20_000);

  const waitingFor = async (holder: number) => (await w.sql<{ pid: number }>(
    "SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [holder])).at(0)?.pid;
  const watched = <T>(request: PromiseLike<T>) => {
    const seen = { answered: false };
    return { seen, reply: Promise.resolve(request).finally(() => { seen.answered = true; }) };
  };
  const ownPid = async (db: { query: (sql: string) => Promise<{ rows: { pid?: number }[] }> }) =>
    (await db.query("SELECT pg_backend_pid() AS pid")).rows[0]!.pid!;

  // Holds the removal right after it marked the friendship, under its keys, until `beside` waits behind it.
  async function paused(removal: () => PromiseLike<{ statusCode: number }>, id: string,
    beside: () => PromiseLike<{ statusCode: number }>): Promise<number[]> {
    await w.suite.pool.query(`CREATE FUNCTION hold_unfriend() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      PERFORM pg_advisory_xact_lock(hashtext('${w.suite.redisPrefix}'), 1); RETURN NEW; END $$;
      CREATE TRIGGER hold_unfriend AFTER UPDATE ON friendships FOR EACH ROW
      WHEN (OLD.id = '${id}' AND OLD.removed_at IS NULL) EXECUTE FUNCTION hold_unfriend()`);
    const gate = await w.suite.pool.connect();
    try {
      await gate.query("SELECT pg_advisory_lock(hashtext($1), 1)", [w.suite.redisPrefix]);
      const first = watched(removal());
      let held: number | undefined;
      await expect.poll(async () => (held = await waitingFor(await ownPid(gate))), { timeout: 10_000 }).toBeDefined();
      const second = watched(beside());
      await expect.poll(async () => second.seen.answered || await waitingFor(held!) !== undefined, { timeout: 10_000 }).toBe(true);
      expect(second.seen.answered).toBe(false); // it waits for the removal
      await gate.query("SELECT pg_advisory_unlock(hashtext($1), 1)", [w.suite.redisPrefix]);
      return [(await first.reply).statusCode, (await second.reply).statusCode];
    } finally {
      await gate.query("SELECT pg_advisory_unlock_all()");
      gate.release();
      await w.suite.pool.query("DROP FUNCTION hold_unfriend() CASCADE");
    }
  }
  const ends = (who: Person, from: number) => w.events.mock.calls.slice(from)
    .filter(([accounts, body]) => accounts.includes(who.accountId) && /^call\./.test(body.type)).map(([, body]) => body.type);

  type Pair = { x: Person; y: Person; id: string; callId: string };
  const withCall = async (): Promise<Pair> => {
    const { caller, callee, id: callId, friendshipId } = await w.call("accepted");
    return { x: caller, y: callee, id: friendshipId, callId };
  };

  it.each([
    ["a block by the friend", 204, (p: Pair) => w.people.block(p.y, p.x)],
    ["a block by the remover", 204, (p: Pair) => w.people.block(p.x, p.y)],
    ["a consent switched off", 404, (p: Pair) => w.people.send("PUT", `/v1/friendships/${p.id}/call-consent`, p.y,
      { friendshipId: p.id, enabled: false })],
    ["a hang-up", 200, (p: Pair) => w.people.action(p.y, p.callId, "end")],
    ["a message being sent", 404, (p: Pair) => w.people.send("POST", `/v1/friendships/${p.id}/messages`, p.y,
      { friendshipId: p.id, text: "late" })],
    ["a removal by the other side", 204, (p: Pair) => w.remove(p.y, p.id)],
  ] as const)("U4 beside %s: one change, one end for each, no error", async (_name, status, beside) => {
    const pair = await withCall();
    const from = w.events.mock.calls.length;
    expect(await paused(() => w.remove(pair.x, pair.id), pair.id, () => beside(pair))).toEqual([204, status]);
    expect(await w.stored(pair.id)).toEqual({ removed: true, consents: 0 });
    expect(await w.callState(pair.callId)).toBe("ended");
    expect(lost.has(pair.callId)).toBe(true); // verify the fault fired in every such race

    for (const one of [pair.x, pair.y]) await expect.poll(() => ends(one, from)).toEqual(["call.ended"]);
  });

  it("U4 beside a new call: the call is refused", async () => {
    const { x, y, id } = await w.friends();
    expect(await paused(() => w.remove(x, id), id,
      () => w.people.send("POST", "/v1/calls", y, { friendshipId: id }))).toEqual([204, 404]);
    expect(await w.sql("SELECT 1 FROM calls WHERE friendship_id = $1", [id])).toEqual([]);
  });

  it("U4 waits for whoever holds the pair key shared, as a message on its way does", async () => {
    const { x, y, id } = await w.friends();
    const holder = await w.suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock_shared(min(lock_seq), max(lock_seq)) FROM accounts WHERE id = ANY($1)",
        [[x.accountId, y.accountId]]);
      const removal = watched(w.remove(x, id));
      const pid = await ownPid(holder);
      await expect.poll(async () => removal.seen.answered || await waitingFor(pid) !== undefined, { timeout: 10_000 }).toBe(true);
      expect(removal.seen.answered).toBe(false);
      await holder.query("COMMIT");
      expect((await removal.reply).statusCode).toBe(204);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  });

  // Holds the row of the call, as a room repair does.
  async function heldRow(callId: string, act: (pid: number) => Promise<void>) {
    const holder = await w.suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR NO KEY UPDATE", [callId]);
      await act(await ownPid(holder));
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  }

  it("a held call row: 503 after the wait, nothing stored and nothing sent; then the removal works", async () => {
    const pair = await withCall();
    const from = w.events.mock.calls.length;
    await heldRow(pair.callId, async () => {
      const began = performance.now();
      const reply = await w.remove(pair.x, pair.id);
      const took = performance.now() - began;
      expect([reply.statusCode, reply.json()]).toEqual([503, { error: "internal" }]);
      expect(took).toBeGreaterThan(4_000);
      expect(took).toBeLessThan(8_000);
    });
    expect(await w.stored(pair.id)).toEqual({ removed: false, consents: 2 });
    expect(await w.callState(pair.callId)).toBe("accepted");
    expect(w.events.mock.calls.slice(from)).toEqual([]);
    expect((await w.remove(pair.x, pair.id)).statusCode).toBe(204);
    expect(await w.callState(pair.callId)).toBe("ended");
  });

  it("a held call row: a block sent meanwhile is stored soon after", async () => {
    const pair = await withCall();
    await heldRow(pair.callId, async (pid) => {
      const removal = watched(w.remove(pair.x, pair.id));
      await expect.poll(() => waitingFor(pid), { timeout: 10_000 }).toBeDefined();
      const began = performance.now();
      expect((await w.people.block(pair.y, pair.x)).statusCode).toBe(204);
      expect(performance.now() - began).toBeLessThan(8_000);
      expect((await removal.reply).statusCode).toBe(503);
    });
    expect(await w.sql("SELECT 1 FROM blocks WHERE blocker = $1", [pair.y.accountId])).toHaveLength(1);
  });
});
