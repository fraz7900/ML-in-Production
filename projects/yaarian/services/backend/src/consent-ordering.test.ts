// T-030 slice 4 (design #106 section 11 W3, D-136, D-143): the server-side write-ordering decision, on real Postgres.
// The function is reached only from here in this slice (no route yet, slice 6). Each W3 refusal has a paired accept path.
import { randomUUID } from "node:crypto";

import { OrderedConsentConflict, type OrderedConsentUpdate } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lockPairKeys, transact } from "./db.js";
import { decideOrderedConsent, loadOrderedConsent, type OrderedConsentDecision } from "./consent/ordering.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const ERA = 1;
type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;
interface WriterState { writer: string; high: number; last_off: number }

describe.skipIf(skipDbTests)("T-030 slice 4 W3 ordering decision (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 30_000 }, () => {
  let suite: Suite;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);

  const nonce = () => randomUUID();

  async function pair(warmed = true) {
    const [a, b] = [`acct_${nonce().slice(0, 8)}`, `acct_${nonce().slice(0, 8)}`].sort();
    const friendshipId = `fshp_${nonce().slice(0, 8)}`;
    await suite.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
      ($1, $1, '2026-12-16', true), ($2, $2, '2026-12-16', true)`, [a, b]);
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), $4)",
      [friendshipId, a, b, warmed ? new Date() : null]);
    const scope = (account: string, friend: string, era = ERA) => ({ friendshipId, account, friend, era, warmedUp: warmed });
    return { friendshipId, a: a!, b: b!, forA: scope(a!, b!), forB: scope(b!, a!), warmed };
  }
  type Pair = Awaited<ReturnType<typeof pair>>;
  type Scope = Pair["forA"];

  const update = (scope: Scope, writer: string, fields: Partial<OrderedConsentUpdate> = {}): OrderedConsentUpdate =>
    ({ friendshipId: scope.friendshipId, enabled: true, writer, op: nonce(), writeSeq: 1, base: 0, era: ERA, ...fields });

  // An existing locked consent transaction: the caller holds the pair keys, then the decision runs.
  const submit = (scope: Scope, body: OrderedConsentUpdate): Promise<OrderedConsentDecision> =>
    transact(suite.pool, async db => {
      await lockPairKeys(db, [scope.account, scope.friend], "shared");
      const rows = await loadOrderedConsent(db, scope, body.writer);
      return decideOrderedConsent(db, scope, rows, body);
    });

  async function stored(p: Pair, account: string) {
    const owner = (await suite.pool.query<{ v: number; stamp: number; generation: number }>(
      "SELECT own_version::int AS v, write_stamp::int AS stamp, generation::int AS generation FROM consent_owners WHERE friendship_id = $1 AND account_id = $2",
      [p.friendshipId, account])).rows[0];
    const writers = (await suite.pool.query<WriterState>(
      "SELECT writer, high::int AS high, last_off::int AS last_off FROM consent_writers WHERE friendship_id = $1 AND account_id = $2 ORDER BY writer",
      [p.friendshipId, account])).rows;
    const ops = (await suite.pool.query("SELECT count(*)::int AS n FROM consent_ops WHERE friendship_id = $1 AND account_id = $2",
      [p.friendshipId, account])).rows[0].n as number;
    const on = (await suite.pool.query("SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2",
      [p.friendshipId, account])).rowCount === 1;
    return { ...owner, writers, ops, on };
  }
  const writerRow = (s: Awaited<ReturnType<typeof stored>>, writer: string) => s.writers.find(row => row.writer === writer);

  function refused(decision: OrderedConsentDecision) {
    if (decision.kind !== "refused") throw new Error(`expected a refusal, got ${JSON.stringify(decision)}`);
    expect(OrderedConsentConflict.safeParse(decision.conflict).success).toBe(true);
    return decision.conflict;
  }
  function applied(decision: OrderedConsentDecision) {
    if (decision.kind !== "applied") throw new Error(`expected accept, got ${JSON.stringify(decision)}`);
    return decision;
  }

  describe("accept path (W3 step 3)", () => {
    it("records the op, raises ownVersion and high, adds membership and stamps the change", async () => {
      const p = await pair();
      const w = nonce();
      const result = applied(await submit(p.forA, update(p.forA, w, { writeSeq: 5 })));
      expect(result).toMatchObject({ offer: { friendshipId: p.friendshipId, mine: true, mutual: false, warmedUp: true,
        era: ERA, ownVersion: 1 }, high: 5 });
      expect(result.offer).not.toHaveProperty("receipt");
      expect(await stored(p, p.a)).toMatchObject({ v: 1, stamp: 1, ops: 1, on: true, generation: 0 });
      expect(writerRow(await stored(p, p.a), w)).toEqual({ writer: w, high: 5, last_off: 0 });
    });

    it("reports mutual when the friend's membership is on, and never touches the friend's owner row", async () => {
      const p = await pair();
      await submit(p.forB, update(p.forB, nonce()));
      const result = applied(await submit(p.forA, update(p.forA, nonce())));
      expect(result.offer).toMatchObject({ mine: true, mutual: true, ownVersion: 1 });
      expect(await stored(p, p.b)).toMatchObject({ v: 1, stamp: 1 });
    });

    it("increments ownVersion on a no-op ON but not the change-only write stamp", async () => {
      const p = await pair();
      const w = nonce();
      await submit(p.forA, update(p.forA, w, { writeSeq: 1 }));
      const again = applied(await submit(p.forA, update(p.forA, w, { writeSeq: 2, base: 1 })));
      expect(again.offer.ownVersion).toBe(2);
      expect(await stored(p, p.a)).toMatchObject({ v: 2, stamp: 1, on: true });
    });

    it("stamps last_off with the new ownVersion on OFF, removes membership, and stamps the change", async () => {
      const p = await pair();
      const w = nonce();
      await submit(p.forA, update(p.forA, w, { writeSeq: 1 }));
      const off = applied(await submit(p.forA, update(p.forA, w, { writeSeq: 2, enabled: false, base: 1 })));
      expect(off.offer).toMatchObject({ mine: false, mutual: false, ownVersion: 2 });
      const s = await stored(p, p.a);
      expect(s).toMatchObject({ v: 2, stamp: 2, on: false });
      expect(writerRow(s, w)).toEqual({ writer: w, high: 2, last_off: 2 });
    });

    it("counts a no-op OFF too (ownVersion and last_off move, the stamp does not) and never compares its base", async () => {
      const p = await pair();
      const w = nonce();
      const off = applied(await submit(p.forA, update(p.forA, w, { enabled: false, base: 999 })));
      expect(off.offer.ownVersion).toBe(1);
      const s = await stored(p, p.a);
      expect(s).toMatchObject({ v: 1, stamp: 0, on: false });
      expect(writerRow(s, w)!.last_off).toBe(1);
    });

    it("never rotates the generation on a write", async () => {
      const p = await pair();
      await submit(p.forA, update(p.forA, nonce()));
      await submit(p.forA, update(p.forA, nonce(), { enabled: false }));
      expect((await stored(p, p.a)).generation).toBe(0);
    });

    it("accepts an OFF before warm-up", async () => {
      const p = await pair(false);
      const off = applied(await submit(p.forA, update(p.forA, nonce(), { enabled: false })));
      expect(off.offer).toMatchObject({ mine: false, warmedUp: false });
    });
  });

  describe("era (409 era)", () => {
    it("refuses a mismatched era and commits nothing: not high, not the op", async () => {
      const p = await pair();
      const w = nonce();
      const body = update(p.forA, w, { writeSeq: 7, era: 2 });
      expect(refused(await submit(p.forA, body))).toEqual({ error: "conflict", reason: "era", high: 0, ownVersion: 0, era: ERA });
      expect(await stored(p, p.a)).toMatchObject({ v: 0, ops: 0, on: false, writers: [{ writer: w, high: 0, last_off: 0 }] });
      applied(await submit(p.forA, { ...body, era: ERA }));
    });

    it("checks the era before a decided op", async () => {
      const p = await pair();
      const w = nonce();
      const first = update(p.forA, w);
      applied(await submit(p.forA, first));
      expect(refused(await submit(p.forA, { ...first, era: 2 })).reason).toBe("era");
    });
  });

  describe("duplicate (409 duplicate)", () => {
    it("refuses a decided op again, without echo or change, even from an old sequence number", async () => {
      const p = await pair();
      const w = nonce();
      const first = update(p.forA, w, { writeSeq: 3 });
      applied(await submit(p.forA, first));
      const before = await stored(p, p.a);
      expect(refused(await submit(p.forA, first))).toEqual({ error: "conflict", reason: "duplicate", high: 3, ownVersion: 1, era: ERA });
      expect(await stored(p, p.a)).toEqual(before);
      // Paired accept path: a fresh op with a higher sequence is decided.
      applied(await submit(p.forA, update(p.forA, w, { writeSeq: 4, base: 1 })));
    });

    it("checks the decided op before the sequence", async () => {
      const p = await pair();
      const w = nonce();
      const first = update(p.forA, w, { writeSeq: 3 });
      applied(await submit(p.forA, first));
      expect(refused(await submit(p.forA, { ...first, writeSeq: 1 })).reason).toBe("duplicate");
    });
  });

  describe("sequence (409 sequence)", () => {
    it("refuses writeSeq at or below this writer's high and commits nothing, never comparing the OFF base", async () => {
      const p = await pair();
      const w = nonce();
      applied(await submit(p.forA, update(p.forA, w, { writeSeq: 5 })));
      const before = await stored(p, p.a);
      for (const writeSeq of [5, 4]) {
        const conflict = refused(await submit(p.forA, update(p.forA, w, { writeSeq, enabled: false, base: 0 })));
        expect(conflict).toEqual({ error: "conflict", reason: "sequence", high: 5, ownVersion: 1, era: ERA });
      }
      expect(await stored(p, p.a)).toEqual(before);
      // Paired accept path (2042): rotate to the returned high + 1 with a fresh op.
      applied(await submit(p.forA, update(p.forA, w, { writeSeq: 6, enabled: false })));
    });

    it("lets a late, older ON lose to a newer same-writer OFF without an echo (1905)", async () => {
      const p = await pair();
      const w = nonce();
      applied(await submit(p.forA, update(p.forA, w, { writeSeq: 2, enabled: false })));
      const late = refused(await submit(p.forA, update(p.forA, w, { writeSeq: 1, enabled: true })));
      expect(late.reason).toBe("sequence");
      expect((await stored(p, p.a)).on).toBe(false);
    });

    it("keeps a same-writer reversal on the sequence alone: its own last_off never makes its ON unseen", async () => {
      const p = await pair();
      const w = nonce();
      applied(await submit(p.forA, update(p.forA, w, { writeSeq: 1, enabled: false })));
      applied(await submit(p.forA, update(p.forA, w, { writeSeq: 2, enabled: true, base: 0 })));
      expect(refused(await submit(p.forA, update(p.forA, w, { writeSeq: 2, enabled: false }))).reason).toBe("sequence");
    });
  });

  describe("unseen (409 unseen)", () => {
    it("refuses an ON whose base is ahead of ownVersion, committing high and the op only", async () => {
      const p = await pair();
      const w = nonce();
      const body = update(p.forA, w, { writeSeq: 9, base: 1 });
      expect(refused(await submit(p.forA, body))).toEqual({ error: "conflict", reason: "unseen", high: 9, ownVersion: 0, era: ERA });
      expect(await stored(p, p.a)).toMatchObject({ v: 0, stamp: 0, ops: 1, on: false, writers: [{ writer: w, high: 9, last_off: 0 }] });
      expect(refused(await submit(p.forA, body)).reason).toBe("duplicate");
      // Paired accept path: base equal to ownVersion.
      applied(await submit(p.forA, update(p.forA, w, { writeSeq: 10, base: 0 })));
    });

    it("refuses an ON that has not seen another writer's OFF, and accepts an explicit ON that observed it", async () => {
      const p = await pair();
      const [wa, wb] = [nonce(), nonce()];
      applied(await submit(p.forA, update(p.forA, wa, { enabled: false, base: 0 })));
      const unseen = refused(await submit(p.forA, update(p.forA, wb, { writeSeq: 1, base: 0 })));
      expect(unseen).toMatchObject({ reason: "unseen", high: 1, ownVersion: 1 });
      expect((await stored(p, p.a)).on).toBe(false);
      applied(await submit(p.forA, update(p.forA, wb, { writeSeq: 2, base: 1 })));
      expect((await stored(p, p.a)).on).toBe(true);
    });

    it("checks unseen before the warm-up gate", async () => {
      const p = await pair(false);
      expect(refused(await submit(p.forA, update(p.forA, nonce(), { base: 3 }))).reason).toBe("unseen");
    });
  });

  describe("warmup (409 not_warmed_up)", () => {
    it("refuses an unwarmed ON, committing high and the op only, with no echo", async () => {
      const p = await pair(false);
      const w = nonce();
      const body = update(p.forA, w, { writeSeq: 4 });
      expect(refused(await submit(p.forA, body))).toEqual({ error: "not_warmed_up", reason: "warmup", high: 4, ownVersion: 0, era: ERA });
      expect(await stored(p, p.a)).toMatchObject({ v: 0, stamp: 0, ops: 1, on: false, writers: [{ writer: w, high: 4, last_off: 0 }] });
      expect(refused(await submit(p.forA, body)).reason).toBe("duplicate");
    });

    it("accepts the same ON once the friendship is warmed up", async () => {
      const p = await pair(false);
      const w = nonce();
      refused(await submit(p.forA, update(p.forA, w, { writeSeq: 1 })));
      applied(await submit({ ...p.forA, warmedUp: true }, update(p.forA, w, { writeSeq: 2 })));
    });
  });

  describe("ordering replays the storage decides without routes (#106 section 11.3 and 11.4)", () => {
    it("1941: a late older OFF cannot commit after a newer ON, so the ON stands", async () => {
      const p = await pair();
      const w = nonce();
      applied(await submit(p.forA, update(p.forA, w, { writeSeq: 2, enabled: true })));
      expect(refused(await submit(p.forA, update(p.forA, w, { writeSeq: 1, enabled: false }))).reason).toBe("sequence");
      expect((await stored(p, p.a)).on).toBe(true);
    });

    it("1942/1961: after B's OFF commits, A's exact retry of its committed ON conflicts with no echo needed", async () => {
      const p = await pair();
      const [wa, wb] = [nonce(), nonce()];
      const onA = update(p.forA, wa, { writeSeq: 1 });
      applied(await submit(p.forA, onA));
      applied(await submit(p.forA, update(p.forA, wb, { writeSeq: 1, enabled: false, base: 0 })));
      expect(refused(await submit(p.forA, onA)).reason).toBe("duplicate");
      expect((await stored(p, p.a)).on).toBe(false);
    });

    it("1942/1961 reversed: A's committed OFF, B's ON that observed it, then A's exact OFF retry conflicts", async () => {
      const p = await pair();
      const [wa, wb] = [nonce(), nonce()];
      const offA = update(p.forA, wa, { writeSeq: 1, enabled: false });
      applied(await submit(p.forA, offA));
      applied(await submit(p.forA, update(p.forA, wb, { writeSeq: 1, enabled: true, base: 1 })));
      expect(refused(await submit(p.forA, offA)).reason).toBe("duplicate");
      expect((await stored(p, p.a)).on).toBe(true);
    });

    it("1961: if A's ON was never served, B's last_off still fences it", async () => {
      const p = await pair();
      const [wa, wb] = [nonce(), nonce()];
      applied(await submit(p.forA, update(p.forA, wb, { writeSeq: 1, enabled: false })));
      expect(refused(await submit(p.forA, update(p.forA, wa, { writeSeq: 1, enabled: true, base: 0 }))).reason).toBe("unseen");
      expect((await stored(p, p.a)).on).toBe(false);
    });

    it("1943: an OFF that was owed and arrives late is still applied, even on top of a newer ON from another writer", async () => {
      const p = await pair();
      const [wa, wb] = [nonce(), nonce()];
      applied(await submit(p.forA, update(p.forA, wb, { writeSeq: 1, enabled: true })));
      const owedOff = update(p.forA, wa, { writeSeq: 1, enabled: false, base: 0 });
      applied(await submit(p.forA, owedOff));
      expect((await stored(p, p.a)).on).toBe(false);
      expect(refused(await submit(p.forA, owedOff)).reason).toBe("duplicate");
    });

    it("2041/1981: another writer's unseen ON loses to a committed OFF, and each writer's high is its own", async () => {
      const p = await pair();
      const [wa, wb] = [nonce(), nonce()];
      // A's ON 101 (base 0) is delayed; B's OFF 1 commits first; A's ON is then released.
      applied(await submit(p.forA, update(p.forA, wb, { writeSeq: 1, enabled: false })));
      const delayedOn = refused(await submit(p.forA, update(p.forA, wa, { writeSeq: 101, enabled: true, base: 0 })));
      expect(delayedOn).toMatchObject({ reason: "unseen", high: 101 });
      expect((await stored(p, p.a)).on).toBe(false);
      // A's high is 141; B's OFF 101 succeeds without 41 more taps.
      applied(await submit(p.forA, update(p.forA, wa, { writeSeq: 141, enabled: false })));
      applied(await submit(p.forA, update(p.forA, wb, { writeSeq: 101, enabled: false })));
      const s = await stored(p, p.a);
      expect([writerRow(s, wa)!.high, writerRow(s, wb)!.high]).toEqual([141, 101]);
    });

    it("2042: a writer minted after a lost journal starts again at 1 and is accepted", async () => {
      const p = await pair();
      applied(await submit(p.forA, update(p.forA, nonce(), { writeSeq: 80, enabled: false })));
      applied(await submit(p.forA, update(p.forA, nonce(), { writeSeq: 1, enabled: true, base: 1 })));
      expect((await stored(p, p.a)).writers.map(row => row.high).sort((x, y) => x - y)).toEqual([1, 80]);
    });

    it("2043 (era part): a write minted in a previous era is refused before any effect", async () => {
      const p = await pair();
      const w = nonce();
      const stale = refused(await submit({ ...p.forA, era: 2 }, update(p.forA, w, { writeSeq: 1, enabled: true, era: 1 })));
      expect(stale).toMatchObject({ reason: "era", era: 2 });
      expect(await stored(p, p.a)).toMatchObject({ v: 0, ops: 0, on: false });
    });
  });
});
