// T-029 S2b-1 (design section 3 "Projection", round 2 "All consumers"): ONE SQL warm-up function,
// friendship_warmed(friendship, min_messages_each, min_age_hours, now) =
//   removed_at IS NULL AND (warmed_up_at IS NOT NULL OR <the friendshipWarmedUp predicate over the stored messages and since>),
// used by every consumer, so a lagging edge write never denies a ring or a push. Behaviour of the predicate is that of
// `friendshipWarmedUp` in @yaarian/shared (WARMUP_MIN_MESSAGES_EACH / WARMUP_MIN_AGE_HOURS).
import { friendshipWarmedUp, newOpaqueId, type WarmupPolicy } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { friendshipPushEligible } from "./delivery.js";
import { PairLockScenario, tableLock, type Suite } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const HOUR_MS = 3_600_000;
const COUNTS = [0, 1, 4, 5, 6];
const AGES_HOURS = [0, 23.9, 24, 25];
const POLICIES: WarmupPolicy[] = [{ minMessagesEach: 5, minAgeHours: 24 }, { minMessagesEach: 0, minAgeHours: 24 }, { minMessagesEach: 3, minAgeHours: 0 },
  // Above int4 and at the config ceiling (a safe integer): the function takes bigint thresholds and never overflows (F-T-029-1401).
  { minMessagesEach: 2_147_483_648, minAgeHours: 24 }, { minMessagesEach: 5, minAgeHours: 2_147_483_648 },
  { minMessagesEach: Number.MAX_SAFE_INTEGER, minAgeHours: Number.MAX_SAFE_INTEGER }];

describe.skipIf(skipDbTests)("T-029 S2b-1 warm-up projection (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 60_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite); });
  afterEach(async () => { await s.finish(); });

  const warmed = async (id: string, policy: WarmupPolicy, now: Date) => (await suite.pool.query<{ warmed: boolean }>(
    "SELECT friendship_warmed($1, $2, $3, $4) AS warmed", [id, policy.minMessagesEach, policy.minAgeHours, now])).rows[0]!.warmed;
  async function setMessages(id: string, a: string, b: string, counts: [number, number]) {
    await suite.pool.query("DELETE FROM messages WHERE friendship_id = $1", [id]);
    for (const [sender, count] of [[a, counts[0]], [b, counts[1]]] as const) {
      for (let i = 0; i < count; i++) {
        await suite.pool.query("INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1, $2, $3, 'hi', now())",
          [newOpaqueId("msg"), id, sender]);
      }
    }
  }

  it("equals friendshipWarmedUp for every combination of counts, age and policy", async () => {
    const [a, b] = await s.users(2);
    const id = await s.befriend(a!, b!);
    const now = new Date();
    for (const messagesFromA of COUNTS) {
      for (const messagesFromB of COUNTS) {
        await setMessages(id, a!.accountId, b!.accountId, [messagesFromA, messagesFromB]);
        for (const ageHours of AGES_HOURS) {
          const friendsSince = new Date(now.getTime() - ageHours * HOUR_MS);
          await suite.pool.query("UPDATE friendships SET since = $2 WHERE id = $1", [id, friendsSince]);
          for (const policy of POLICIES) {
            expect(await warmed(id, policy, now), JSON.stringify({ messagesFromA, messagesFromB, ageHours, policy }))
              .toBe(friendshipWarmedUp({ messagesFromA, messagesFromB, friendsSince }, policy, now));
          }
        }
      }
    }
  });

  it("is true once persisted whatever the messages say, false once removed, and false for an unknown friendship", async () => {
    const [a, b] = await s.users(2);
    const id = await s.befriend(a!, b!);
    const policy = POLICIES[0]!;
    expect(await warmed(id, policy, new Date())).toBe(false);
    await suite.pool.query("UPDATE friendships SET warmed_up_at = now() WHERE id = $1", [id]);
    expect(await warmed(id, policy, new Date())).toBe(true);
    await suite.pool.query("UPDATE friendships SET removed_at = now() WHERE id = $1", [id]);
    expect(await warmed(id, policy, new Date())).toBe(false);
    expect(await warmed("fshp_missing", policy, new Date())).toBe(false);
  });

  // The consumers. A friendship that is warm by the predicate but whose edge is not persisted yet (a lagging write) must
  // not deny a push that needs warm-up; a friendship that is not warm still does.
  describe("consumers read the projection, not warmed_up_at alone", () => {
    const policy = POLICIES[0]!;
    async function mutualPair(counts: [number, number]) {
      const [a, b] = await s.users(2);
      const id = await s.befriend(a!, b!);
      await setMessages(id, a!.accountId, b!.accountId, counts);
      for (const user of [a!, b!]) await suite.pool.query("INSERT INTO consents VALUES ($1, $2)", [id, user.accountId]);
      return { a: a!, b: b!, id };
    }

    it("push: the mutual push is eligible for a computed-warm friendship whose edge is not persisted", async () => {
      const { a, b, id } = await mutualPair([5, 5]);
      expect((await suite.pool.query("SELECT warmed_up_at FROM friendships WHERE id = $1", [id])).rows[0]!.warmed_up_at).toBeNull();
      expect(await friendshipPushEligible(suite.pool, id, a.accountId, b.accountId, true, policy)).toBe(true);
    });

    it("push: a friendship that is not warm is still refused", async () => {
      const { a, b, id } = await mutualPair([2, 5]);
      expect(await friendshipPushEligible(suite.pool, id, a.accountId, b.accountId, true, policy)).toBe(false);
    });

    // The sweep persists every computed-warm friendship (count path and age path), not the age path only.
    it("sweep: the maintenance loop persists a count-path edge", async () => {
      const { id } = await mutualPair([5, 5]);
      const app = buildApp({ ...suite, maintenance: true });
      try {
        await app.ready();
        await s.until("warmed_up_at persisted by the sweep", async () => (await suite.pool.query(
          "SELECT 1 FROM friendships WHERE id = $1 AND warmed_up_at IS NOT NULL", [id])).rowCount === 1, 8_000);
      } finally {
        await app.close();
      }
    });
  });

  // Paired race (D-156): chat takes no friendship lock, so two friends' final messages commit together and each counts only
  // its own. The recount after COMMIT, through the projection, must still persist the edge, and both sends succeed.
  it("race: both friends' fifth messages commit together and the edge is persisted", async () => {
    const [a, b] = await s.users(2);
    const id = await s.befriend(a!, b!);
    await setMessages(id, a!.accountId, b!.accountId, [4, 4]);
    const [holder, roleA, roleB] = [s.role("holder"), s.role("a"), s.role("b")];
    const held = await s.hold(holder, [tableLock("messages")]);
    const first = await s.park(roleA, () => s.chat(id, a!, roleA), holder);
    const second = await s.park(roleB, () => s.chat(id, b!, roleB), holder);
    await held.release();
    expect((await Promise.all([first.promise, second.promise])).map((reply) => reply.statusCode)).toEqual([201, 201]);
    await s.until("the edge persisted", async () => (await suite.pool.query(
      "SELECT 1 FROM friendships WHERE id = $1 AND warmed_up_at IS NOT NULL", [id])).rowCount === 1);
  });
});
