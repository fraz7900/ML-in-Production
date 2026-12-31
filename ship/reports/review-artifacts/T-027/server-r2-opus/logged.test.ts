// Reviewer O, T-027 round 2: what the helper logged() counts, and what it leaves behind.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { logged, unfriendWorld, type UnfriendWorld } from "#src/safety/test-unfriend.js";

const MARKED = "UPDATE OF removed_at ON friendships FOR EACH ROW WHEN (OLD.removed_at IS NULL AND NEW.removed_at IS NOT NULL)";
const MARK = "UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1 AND removed_at IS NULL";

describe("logged()", { timeout: 120_000 }, () => {
  let w: UnfriendWorld;
  beforeAll(async () => { w = await unfriendWorld(); }, 60_000);
  afterAll(async () => { await w?.close(); }, 30_000);

  const left = async () => (await w.sql(`SELECT
    (SELECT count(*)::int FROM pg_trigger WHERE tgname = 'unfriend_note' AND tgrelid IN ('friendships'::regclass, 'room_cleanup'::regclass)) AS triggers,
    to_regclass('unfriend_log') IS NOT NULL AS log, to_regproc('unfriend_note') IS NOT NULL AS note`))[0];
  const CLEAN = { triggers: 0, log: false, note: false };

  it("counts what is committed only, and once", async () => {
    const [one, two, three] = [await w.friends(), await w.friends(), await w.friends()];
    const seen = await logged(w.suite.pool, MARKED, "NEW.id", async () => {
      const db = await w.suite.pool.connect();
      try {
        await db.query("BEGIN");
        await db.query(MARK, [one.id]);
        await db.query("ROLLBACK");
        await db.query("BEGIN");
        await db.query("SAVEPOINT s");
        await db.query(MARK, [two.id]);
        await db.query("ROLLBACK TO SAVEPOINT s");
        await db.query("COMMIT");
      } finally { db.release(); }
      for (const by of [three.x, three.y, three.x]) expect((await w.remove(by, three.id)).statusCode).toBe(204);
      await w.sql("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [three.id]); // moved, not marked anew
    });
    expect(seen).toEqual([three.id]);
    expect(await left()).toEqual(CLEAN);
  });

  it("sees every row, also of a row that is gone afterwards", async () => {
    const { id } = await w.friends();
    const seen = await logged(w.suite.pool, MARKED, "NEW.id", async () => {
      await w.sql(MARK, [id]);
      await w.sql("DELETE FROM messages WHERE friendship_id = $1", [id]);
    });
    expect(seen).toEqual([id]);
    const call = await w.call("accepted");
    const recorded = await logged(w.suite.pool, "INSERT ON room_cleanup FOR EACH ROW", "NEW.call_id", async () => {
      expect((await w.remove(call.caller, call.friendshipId)).statusCode).toBe(204);
    });
    expect([recorded, await w.cleanups(call.id)]).toEqual([[call.id], []]);
    expect(await left()).toEqual(CLEAN);
  });

  it("a test that fails leaves nothing, keeps its own error, and the next one works", async () => {
    const { x, id } = await w.friends();
    let late: PromiseLike<{ statusCode: number }> | undefined;
    await expect(logged(w.suite.pool, MARKED, "NEW.id", async () => {
      late = w.remove(x, id);
      void late.then(() => undefined, () => undefined);
      throw new Error("the test's own");
    })).rejects.toThrow("the test's own");
    expect(await left()).toEqual(CLEAN);
    expect((await late!).statusCode).toBe(204);
    await expect(logged(w.suite.pool, "NONSENSE ON friendships", "NEW.id", async () => undefined)).rejects.toThrow();
    expect(await left()).toEqual(CLEAN);
    const other = await w.friends();
    expect(await logged(w.suite.pool, MARKED, "NEW.id", async () => { await w.remove(other.x, other.id); })).toEqual([other.id]);
  });
});
