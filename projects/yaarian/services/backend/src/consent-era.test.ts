// T-030 slice 5b (design #106 section 11 W4 "Restore (2043)"; D-136, D-143, D-178, D-180): the restore barrier on real Postgres.
// The era authority is CONSENT_ERA in configuration, checked against the singleton consent_era row at startup (D-180).
// A "restore" here puts the consent rows and the era row back to a captured backup, as a restored database would.
import { randomUUID } from "node:crypto";

import { newOpaqueId, type OrderedConsentUpdate } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { relationship } from "./calls/routes.js";
import { lockPairKeys, readAccounts, transact } from "./db.js";
import { decideOrderedConsent, loadOrderedConsent, type OrderedConsentDecision } from "./consent/ordering.js";
import { enforceEraBarrier, EraBehind, readServingEra } from "./consent/era.js";
import * as receipts from "./consent/receipts.js";
import { HttpError } from "./http.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;
const COUNTER_TABLES = ["consents", "consent_owners", "consent_writers", "consent_ops"] as const;

describe.skipIf(skipDbTests)("T-030 slice 5b restore barrier (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 30_000 }, () => {
  let suite: Suite;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);

  const db = () => suite.pool;
  const storedEra = async () => Number((await db().query<{ era: string }>("SELECT era::text FROM consent_era")).rows[0]!.era);
  const setEra = (era: number) => db().query("UPDATE consent_era SET era = $1", [era]);

  async function friends() {
    const [a, b] = [newOpaqueId("acct"), newOpaqueId("acct")].sort() as [string, string];
    const id = newOpaqueId("fshp");
    await db().query(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
      ($1, $1, '2026-12-16', true), ($2, $2, '2026-12-16', true)`, [a, b]);
    await db().query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), now())", [id, a, b]);
    return { id, a, b };
  }
  type Friends = Awaited<ReturnType<typeof friends>>;

  // The caller side of a slice 6 route: the era is the STORED era, read under the fence, never a cached value.
  async function write(f: Friends, writer: string, fields: Partial<OrderedConsentUpdate> & { era: number },
    processEra = fields.era): Promise<OrderedConsentDecision> {
    return transact(db(), async tx => {
      await lockPairKeys(tx, [f.a, f.b], "shared");
      const era = await readServingEra(tx, processEra);
      const scope = { friendshipId: f.id, account: f.a, friend: f.b, era, warmedUp: true };
      const rows = await loadOrderedConsent(tx, scope, writer);
      return decideOrderedConsent(tx, scope, rows, { friendshipId: f.id, enabled: true, writer, op: randomUUID(), writeSeq: 1, base: 0, ...fields });
    });
  }
  const refusedReason = (d: OrderedConsentDecision) => d.kind === "refused" ? d.conflict.reason : d.kind;

  async function state(f: Friends) {
    const q = async (sql: string) => (await db().query(sql, [f.id])).rows;
    return {
      on: (await q("SELECT account_id FROM consents WHERE friendship_id = $1 ORDER BY 1")).map(r => r.account_id as string),
      owners: await q(`SELECT account_id, own_version::int, write_stamp::int, confirmed_revision, confirmed_value, generation::int
        FROM consent_owners WHERE friendship_id = $1 ORDER BY 1`),
      writers: (await q("SELECT count(*)::int n FROM consent_writers WHERE friendship_id = $1"))[0].n as number,
      ops: (await q("SELECT count(*)::int n FROM consent_ops WHERE friendship_id = $1"))[0].n as number,
      legacy: (await q(`SELECT consent_confirmed_revision_a, consent_confirmed_value_a, consent_generation_a::int AS generation_a,
        consent_confirmed_revision_b, consent_confirmed_value_b, consent_generation_b::int AS generation_b FROM friendships WHERE id = $1`))[0],
    };
  }

  // What a backup holds for this friendship: the consent rows and the era row at that time.
  async function backup(f: Friends) {
    const tables: Record<string, unknown> = {};
    for (const table of COUNTER_TABLES) {
      tables[table] = (await db().query(`SELECT coalesce(jsonb_agg(t), '[]'::jsonb) AS rows FROM ${table} t WHERE friendship_id = $1`, [f.id])).rows[0].rows;
    }
    return { tables, era: await storedEra() };
  }
  async function restore(f: Friends, saved: Awaited<ReturnType<typeof backup>>) {
    await db().query("DELETE FROM consent_ops WHERE friendship_id = $1", [f.id]);
    await db().query("DELETE FROM consent_writers WHERE friendship_id = $1", [f.id]);
    await db().query("DELETE FROM consents WHERE friendship_id = $1", [f.id]);
    await db().query(`UPDATE consent_owners o SET own_version = r.own_version, write_stamp = r.write_stamp, generation = r.generation,
      confirmed_revision = r.confirmed_revision, confirmed_value = r.confirmed_value
      FROM jsonb_populate_recordset(null::consent_owners, $2::jsonb) r WHERE o.friendship_id = r.friendship_id AND o.account_id = r.account_id`,
    [f.id, JSON.stringify(saved.tables.consent_owners)]);
    for (const table of ["consents", "consent_writers", "consent_ops"]) {
      await db().query(`INSERT INTO ${table} SELECT * FROM jsonb_populate_recordset(null::${table}, $1::jsonb)`, [JSON.stringify(saved.tables[table])]);
    }
    await setEra(saved.era);
  }

  async function dirty(f: Friends) {
    await write(f, randomUUID(), { era: await storedEra(), enabled: true });
    await db().query(`UPDATE consent_owners SET confirmed_revision = 5, confirmed_value = 7, generation = 4 WHERE friendship_id = $1`, [f.id]);
    await db().query(`UPDATE friendships SET consent_confirmed_revision_a = 5, consent_confirmed_value_a = 7, consent_generation_a = 4,
      consent_confirmed_revision_b = 6, consent_confirmed_value_b = 4, consent_generation_b = 9 WHERE id = $1`, [f.id]);
    await db().query("INSERT INTO consents VALUES ($1, $2) ON CONFLICT DO NOTHING", [f.id, f.b]);
  }

  describe("the startup check against the stored era", () => {
    it("starts the schema at the bootstrap era 1 and serves a configured era equal to it without a reset", async () => {
      const f = await friends();
      await dirty(f);
      const before = await state(f);
      expect(await storedEra()).toBe(1);
      expect(await enforceEraBarrier(db(), 1)).toEqual({ era: 1, reset: false });
      expect(await state(f)).toEqual(before);
    });

    it("refuses a configured era below the stored one and changes nothing", async () => {
      const f = await friends();
      await dirty(f);
      await setEra(4);
      const before = await state(f);
      await expect(enforceEraBarrier(db(), 3)).rejects.toThrow(EraBehind);
      await expect(enforceEraBarrier(db(), 3)).rejects.toMatchObject({ message: "consent_era_behind" });
      expect(await storedEra()).toBe(4);
      expect(await state(f)).toEqual(before);
      await setEra(1);
    });

    it("runs the barrier once for a higher era: the same era again is then a no-op", async () => {
      expect(await enforceEraBarrier(db(), 2)).toEqual({ era: 2, reset: true });
      expect(await storedEra()).toBe(2);
      expect(await enforceEraBarrier(db(), 2)).toEqual({ era: 2, reset: false });
      await setEra(1);
    });

    it("waits for an ordered write that holds the era fence, and fails the startup if it does not finish in time", async () => {
      await setEra(1);
      await transact(db(), async held => {
        await readServingEra(held, 1);
        await expect(enforceEraBarrier(db(), 2, { lockTimeoutMs: 200 })).rejects.toMatchObject({ code: "55P03" });
      });
      expect(await storedEra()).toBe(1);
      expect(await enforceEraBarrier(db(), 2)).toMatchObject({ reset: true });
      await setEra(1);
    });
  });

  describe("the reset (W4: both sides OFF, fences, confirmations and counters cleared, receipts invalidated)", () => {
    it("resets every friendship's consent, writers, ops, counters and confirmations in one step", async () => {
      const [f, g] = [await friends(), await friends()];
      await dirty(f);
      await dirty(g);
      expect((await state(f)).on).toHaveLength(2);
      expect(await enforceEraBarrier(db(), 7)).toEqual({ era: 7, reset: true });
      for (const x of [f, g]) {
        const after = await state(x);
        expect(after.on).toEqual([]);
        expect(after.writers).toBe(0);
        expect(after.ops).toBe(0);
        expect(after.owners).toHaveLength(2);
        for (const owner of after.owners) {
          expect(owner).toMatchObject({ own_version: 0, write_stamp: 0, confirmed_revision: null, confirmed_value: null });
        }
        // Generation moves forward so every outstanding v1/v2 receipt of the old state is refused.
        expect(after.owners.map(o => o.generation)).toEqual([5, 5]);
        expect(after.legacy).toMatchObject({ consent_confirmed_revision_a: null, consent_confirmed_value_a: null, generation_a: 5,
          consent_confirmed_revision_b: null, consent_confirmed_value_b: null, generation_b: 10 });
      }
      await setEra(1);
    });

    it("leaves call eligibility gone: mutual consent is false on the path mint, join and ring use", async () => {
      const f = await friends();
      await dirty(f);
      await transact(db(), async tx => {
        const accounts = await readAccounts(tx, f.a, f.b);
        const friendship = (await tx.query("SELECT * FROM friendships WHERE id = $1", [f.id])).rows[0];
        expect(await relationship(tx, friendship, accounts, f.a, f.b, true)).toMatchObject({ mutualConsent: true });
      });
      await enforceEraBarrier(db(), 8);
      await transact(db(), async tx => {
        const accounts = await readAccounts(tx, f.a, f.b);
        const friendship = (await tx.query("SELECT * FROM friendships WHERE id = $1", [f.id])).rows[0];
        expect(await relationship(tx, friendship, accounts, f.a, f.b, true)).toMatchObject({ mutualConsent: false, areFriends: true });
      });
      await setEra(1);
    });
  });

  describe("2043 restore replays (#106 11.4), storage halves", () => {
    it("back up ON, write again, restore, tap OFF with the old base: OFF is served and the restored ON never is", async () => {
      const f = await friends();
      const w = randomUUID();
      await write(f, w, { era: 1, writeSeq: 1, enabled: true });
      const saved = await backup(f);
      await write(f, w, { era: 1, writeSeq: 2, enabled: false, base: 1 });
      await restore(f, saved);
      expect((await state(f)).on).toEqual([f.a]);

      expect(await enforceEraBarrier(db(), 2)).toEqual({ era: 2, reset: true });
      expect((await state(f)).on).toEqual([]);
      // The writer's old-era tap (era 1) is refused before any effect; the new-era OFF with base 2 is applied.
      expect(refusedReason(await write(f, w, { era: 1, writeSeq: 3, enabled: false, base: 2 }, 2))).toBe("era");
      const off = await write(f, randomUUID(), { era: 2, writeSeq: 1, enabled: false, base: 2 });
      expect(off).toMatchObject({ kind: "applied", offer: { mine: false, era: 2, ownVersion: 1 } });
      expect((await state(f)).on).toEqual([]);
      await setEra(1);
    });

    it.each([false, true])("back up %s, delay ON 1, commit OFF 2, restore, release ON 1: refused, OFF stands", async (backupHoldsOn) => {
      const f = await friends();
      const [wOff, wOn] = [randomUUID(), randomUUID()];
      await write(f, wOff, { era: 1, writeSeq: 1, enabled: backupHoldsOn });
      const saved = await backup(f);
      await write(f, wOff, { era: 1, writeSeq: 2, enabled: false, base: 1 });
      await restore(f, saved);

      await enforceEraBarrier(db(), 2);
      const released = await write(f, wOn, { era: 1, writeSeq: 1, enabled: true, base: 1 }, 2);
      expect(refusedReason(released)).toBe("era");
      expect(released).toMatchObject({ conflict: { era: 2 } });
      const after = await state(f);
      expect(after.on).toEqual([]);
      expect(after.writers).toBe(0);
      expect(after.ops).toBe(0);
      await setEra(1);
    });
  });

  describe("the runtime fence (a stale primary is refused, never served)", () => {
    it("returns the stored era when the process era matches", async () => {
      await setEra(3);
      await expect(transact(db(), tx => readServingEra(tx, 3))).resolves.toBe(3);
      await setEra(1);
    });

    it.each([[2, 3], [4, 3]])("refuses with 503 when the process era is %s and the stored era is %s", async (processEra, stored) => {
      await setEra(stored);
      const error = await transact(db(), tx => readServingEra(tx, processEra)).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(HttpError);
      expect(error).toMatchObject({ status: 503, code: "internal" });
      await setEra(1);
    });

    it("lets a barrier commit only after an in-flight write releases the fence, so no old-era write lands after the reset", async () => {
      const f = await friends();
      await setEra(1);
      let barrier: Promise<unknown> = Promise.resolve();
      await transact(db(), async tx => {
        await lockPairKeys(tx, [f.a, f.b], "shared");
        await readServingEra(tx, 1);
        barrier = enforceEraBarrier(db(), 2);
        await new Promise(resolve => setTimeout(resolve, 300));
        expect(await storedEra()).toBe(1);
        await tx.query("INSERT INTO consents VALUES ($1, $2)", [f.id, f.a]);
      });
      await barrier;
      expect(await storedEra()).toBe(2);
      expect((await state(f)).on).toEqual([]);
      await setEra(1);
    });
  });

  describe("refusing startup without the barrier (app.ready)", () => {
    const start = (era: number) => buildApp({ pool: db(), config: { ...suite.config, CONSENT_ERA: era }, redisPrefix: suite.redisPrefix, maintenance: true });

    it("fails to start when the configured era is below the stored one", async () => {
      await setEra(5);
      const app = start(4);
      await expect(app.ready()).rejects.toThrow("consent_era_behind");
      await app.close();
      await setEra(1);
    });

    it("starts, and resets consent first, when the configured era is higher", async () => {
      const f = await friends();
      await dirty(f);
      const app = start(6);
      await app.ready();
      expect(await storedEra()).toBe(6);
      expect((await state(f)).on).toEqual([]);
      await app.close();
      await setEra(1);
    });
  });

  describe("receipt keys per era", () => {
    const consentState = { friendshipId: newOpaqueId("fshp"), mine: true, mutual: false, warmedUp: true };
    const viewer = newOpaqueId("acct");

    it("opens a receipt only under the era it was issued for", () => {
      const offer = receipts.issueOffer(consentState, viewer, "3", 2);
      expect(receipts.openReceipt(offer.receipt, viewer, consentState.friendshipId, 2)).toMatchObject({ value: 5, generation: "3" });
      expect(receipts.openReceipt(offer.receipt, viewer, consentState.friendshipId, 3)).toBeUndefined();
      expect(receipts.openReceipt(offer.receipt, viewer, consentState.friendshipId, 1)).toBeUndefined();
      expect(receipts.openReceipt(offer.receipt, viewer, consentState.friendshipId)).toBeUndefined();
    });

    it("keeps v1 and v2 receipts, issued without an era, exactly as before and never valid for an era", () => {
      const legacy = receipts.issueOffer(consentState, viewer, "3");
      expect(receipts.openReceipt(legacy.receipt, viewer, consentState.friendshipId)).toMatchObject({ generation: "3" });
      expect(receipts.openReceipt(legacy.receipt, viewer, consentState.friendshipId, 1)).toBeUndefined();
    });
  });
});
