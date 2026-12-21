// T-029 S2b-2 (design section 3 "Mutual rise: the notice job", schema half): migration 021 (`pair_notice`, `reply_seen_*`),
// the write that returns mutual=true recording the stamp pair it saw on its OWN owner row (`recordReplySeen`, in
// `decideOrderedConsent`), and the era reset clearing what was announced and seen.
import { randomUUID } from "node:crypto";

import { newOpaqueId, type OrderedConsentUpdate } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { enforceEraBarrier, readServingEra } from "./consent/era.js";
import { decideOrderedConsent, loadOrderedConsent } from "./consent/ordering.js";
import { lockPairKeys, transact } from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;

describe.skipIf(skipDbTests)("T-029 S2b-2 notice schema (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 30_000 }, () => {
  let suite: Suite;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  const db = () => suite.pool;

  async function friends() {
    const [a, b] = [newOpaqueId("acct"), newOpaqueId("acct")].sort() as [string, string];
    const id = newOpaqueId("fshp");
    await db().query(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
      ($1, $1, '2026-12-16', true), ($2, $2, '2026-12-16', true)`, [a, b]);
    await db().query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), now())", [id, a, b]);
    return { id, a, b };
  }
  type Friends = Awaited<ReturnType<typeof friends>>;

  async function write(f: Friends, account: string, friend: string, enabled: boolean, fields: Partial<OrderedConsentUpdate> = {}) {
    return transact(db(), async (tx) => {
      await lockPairKeys(tx, [f.a, f.b], "shared");
      const era = await readServingEra(tx, 1);
      const scope = { friendshipId: f.id, account, friend, era, warmedUp: true };
      const writer = randomUUID();
      const rows = await loadOrderedConsent(tx, scope, writer);
      return decideOrderedConsent(tx, scope, rows,
        { friendshipId: f.id, enabled, writer, op: randomUUID(), writeSeq: 1, base: 0, ...fields });
    });
  }
  const owners = async (f: Friends) => (await db().query(
    `SELECT account_id, write_stamp::int AS stamp, reply_seen_a::int AS seen_a, reply_seen_b::int AS seen_b
     FROM consent_owners WHERE friendship_id = $1 ORDER BY account_id`, [f.id])).rows;
  const announced = async (f: Friends) => (await db().query(
    "SELECT announced_a::int AS a, announced_b::int AS b FROM pair_notice WHERE friendship_id = $1", [f.id])).rows;

  it("gives every friendship one pair_notice row at zero, and refuses a half-set reply_seen pair", async () => {
    const f = await friends();
    expect(await announced(f)).toEqual([{ a: 0, b: 0 }]);
    await expect(db().query("UPDATE consent_owners SET reply_seen_a = 1 WHERE friendship_id = $1 AND account_id = $2", [f.id, f.a]))
      .rejects.toThrow(/consent_owners_reply_seen_pair/);
  });

  it("a write that returns mutual=true records the stamp pair it saw on its own row only; no other write records one", async () => {
    const f = await friends();
    expect((await write(f, f.a, f.b, true)).kind).toBe("applied");
    expect((await owners(f)).map((o) => o.seen_a)).toEqual([null, null]); // not mutual yet
    const second = await write(f, f.b, f.a, true);
    expect(second).toMatchObject({ kind: "applied", offer: { mutual: true } });
    const [rowA, rowB] = await owners(f);
    expect(rowA).toMatchObject({ stamp: 1, seen_a: null, seen_b: null }); // the friend's row is never written by this request
    expect(rowB).toMatchObject({ stamp: 1, seen_a: 1, seen_b: 1 });
    expect(await announced(f)).toEqual([{ a: 0, b: 0 }]);
  });

  it("the era reset clears reply_seen and announced, so no new stamp pair can equal an old one", async () => {
    const f = await friends();
    await write(f, f.a, f.b, true);
    await write(f, f.b, f.a, true);
    await db().query("UPDATE pair_notice SET announced_a = 1, announced_b = 1 WHERE friendship_id = $1", [f.id]);
    expect(await enforceEraBarrier(db(), 9)).toEqual({ era: 9, reset: true });
    expect((await owners(f)).map((o) => [o.stamp, o.seen_a, o.seen_b])).toEqual([[0, null, null], [0, null, null]]);
    expect(await announced(f)).toEqual([{ a: 0, b: 0 }]);
    await db().query("UPDATE consent_era SET era = 1");
  });
});
