// T-029 S1 (D-156 item 2): chat takes no friendship or account row lock, so two friends' final messages can commit at
// the same moment and each transaction counts only its own. A recheck after the message commits (under the shared pair
// keys, recounting) makes whichever commits second persist the warm-up edge. backend.test.ts "warms exactly once" is the
// end-to-end guard (one consent.updated per side); this pins the stored edge across repeated interleavings.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { PairLockScenario, idleMedia, type Suite } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const WARMUP_MIN_MESSAGES_EACH = 5;
const INTERLEAVINGS = 6;

describe.skipIf(skipDbTests)("T-029 S1 chat warm-up recheck (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 30_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite); });
  afterEach(async () => { await s.finish(); });

  const warmedUp = async (id: string) =>
    (await suite.pool.query<{ warmed: boolean }>("SELECT warmed_up_at IS NOT NULL AS warmed FROM friendships WHERE id = $1", [id])).rows[0]!.warmed;

  it("persists the warm-up edge when the final messages of both friends are sent concurrently", async () => {
    for (let round = 0; round < INTERLEAVINGS; round++) {
      const [a, b] = await s.users(2);
      const id = await s.befriend(a!, b!);
      for (let sent = 1; sent < WARMUP_MIN_MESSAGES_EACH; sent++) {
        await s.chat(id, a!);
        await s.chat(id, b!);
      }
      expect(await warmedUp(id)).toBe(false);
      const finals = await Promise.all([s.chat(id, a!, s.role("final-a")), s.chat(id, b!, s.role("final-b"))]);
      expect(finals.map((response) => response.statusCode)).toEqual([201, 201]);
      expect(await warmedUp(id), `round ${round}`).toBe(true);
    }
  });

  // F-T-029-542: the recheck failing because the pair is no longer eligible is expected and loses nothing; it logs nothing.
  // A deferred trigger removes the friendship inside the message's own COMMIT, so the recheck deterministically gets 404.
  it("logs nothing when the post-commit recheck finds the friendship gone (4xx)", async () => {
    const [a, b] = await s.users(2);
    const id = await s.befriend(a!, b!);
    await suite.pool.query(`
      CREATE FUNCTION unfriend_on_commit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN UPDATE friendships SET removed_at = clock_timestamp() WHERE id = NEW.friendship_id; RETURN NEW; END $$;
      CREATE CONSTRAINT TRIGGER unfriend AFTER INSERT ON messages DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION unfriend_on_commit();
    `);
    const lines: string[] = [];
    const push = { standard: async () => undefined, voip: async () => undefined };
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia, push,
      log: (line) => lines.push(line) });
    try {
      const response = await app.inject({ method: "POST", url: `/v1/friendships/${id}/messages`,
        headers: { authorization: `Bearer ${a!.sessionToken}` }, payload: { friendshipId: id, text: "hello" } });
      expect(response.statusCode).toBe(201);
      expect(lines.filter((line) => line.includes("delivery_dropped"))).toEqual([]);
    } finally {
      await app.close();
      await suite.pool.query("DROP TRIGGER unfriend ON messages");
    }
  });
});
