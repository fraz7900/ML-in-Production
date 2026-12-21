import { newOpaqueId } from "@yaarian/shared";
import { Pool } from "pg";
import { expect, it, vi, type TestContext } from "vitest";

import { transact } from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

async function insertAccounts(pool: Pool) {
  const { rows } = await pool.query<{ lock_seq: number }>(`
    INSERT INTO accounts (id, handle, terms_version, declared_adult)
    VALUES ($1, $1, '2026-12-16', true), ($2, $2, '2026-12-16', true)
    RETURNING lock_seq
  `, [newOpaqueId("acct"), newOpaqueId("acct")]);
  return rows.map(({ lock_seq }) => lock_seq).sort((a, b) => a - b);
}

type Suite = Awaited<ReturnType<typeof isolatedDatabase>>;

async function expectDisjointPairKeys(first: Suite, firstKey: number[], second: Suite) {
  const secondKey = await insertAccounts(second.pool);
  const acquired = await transact(first.pool, async (holder) => {
    await holder.query("SELECT pg_advisory_xact_lock($1, $2)", firstKey);
    return transact(second.pool, async (other) => {
      const { rows } = await other.query<{ acquired: boolean }>("SELECT pg_try_advisory_xact_lock($1, $2) AS acquired", secondKey);
      return rows[0]?.acquired;
    });
  });

  expect({ overlap: firstKey.filter((seq) => secondKey.includes(seq)), acquired }).toEqual({ overlap: [], acquired: true });
}

it.skipIf(skipDbTests)("isolates account lock sequences and pair advisory locks across suites", { timeout: 30_000 }, async ({ onTestFinished }) => {
  const first = await isolatedDatabase();
  onTestFinished(() => first.close());
  const second = await isolatedDatabase();
  onTestFinished(() => second.close());

  await expectDisjointPairKeys(first, await insertAccounts(first.pool), second);
});

async function privateAllocator({ onTestFinished }: TestContext) {
  // Redirect allocator SQL to a scratch schema so forced wraps cannot change other test files' counters or leases.
  const fixture = await isolatedDatabase();
  const sequence = `${fixture.redisPrefix}.suite_lock_seq_block`;
  const leases = `${fixture.redisPrefix}.suite_lock_block`;
  const suites = new Set<Suite>();
  const redirectQuery = new Proxy(Pool.prototype.query, {
    apply(target, pool, args) {
      if (typeof args[0] === "string") {
        args[0] = args[0].replaceAll("public.suite_lock_seq_block", sequence).replaceAll("public.suite_lock_block", leases);
      }
      return Reflect.apply(target, pool, args);
    },
  });
  const spy = vi.spyOn(Pool.prototype, "query").mockImplementation(redirectQuery);
  onTestFinished(async () => {
    try {
      await Promise.all([...suites].map((suite) => suite.close()));
    } finally {
      spy.mockRestore();
      await fixture.close();
    }
  });
  await fixture.pool.query(`CREATE SEQUENCE ${sequence}`);

  return {
    pool: fixture.pool,
    sequence,
    leases,
    async open() {
      const suite = await isolatedDatabase();
      suites.add(suite);
      return suite;
    },
    async close(suite: Suite) {
      suites.delete(suite);
      await suite.close();
    },
  };
}

it.skipIf(skipDbTests)("keeps a live suite's pair key distinct across both allocator rotations", { timeout: 30_000 }, async (context) => {
  const { open, pool, sequence } = await privateAllocator(context);
  const first = await open();
  const firstKey = await insertAccounts(first.pool);

  // The next open is 2000 allocations after the first, and the following open is 2146 after the first.
  for (const skipped of [1999, 145]) {
    await pool.query("SELECT nextval($1::regclass) FROM generate_series(1, $2::int)", [sequence, skipped]);
    await expectDisjointPairKeys(first, firstKey, await open());
  }
});

it.skipIf(skipDbTests)("reserves the low identity block even at a wrap", { timeout: 30_000 }, async (context) => {
  const { open, pool, sequence } = await privateAllocator(context);
  for (const previous of [1999, 2145]) {
    await pool.query("SELECT setval($1::regclass, $2, true)", [sequence, previous]);
    const suite = await open();
    expect(Math.min(...await insertAccounts(suite.pool))).toBeGreaterThan(1_000_000);
  }
});

it.skipIf(skipDbTests)("releases a block on close so the next suite can lease it", { timeout: 30_000 }, async (context) => {
  const { open, close, pool, sequence, leases } = await privateAllocator(context);
  const first = await open();
  const firstKey = await insertAccounts(first.pool);
  await close(first);
  expect((await pool.query(`SELECT block FROM ${leases} WHERE schema_name = $1`, [first.redisPrefix])).rows).toEqual([]);

  await pool.query("SELECT setval($1::regclass, 1, false)", [sequence]);
  const second = await open();
  expect(await insertAccounts(second.pool)).toEqual(firstKey);
});

it.skipIf(skipDbTests)("refuses identities beyond the end of a suite's block", { timeout: 30_000 }, async ({ onTestFinished }) => {
  const suite = await isolatedDatabase();
  onTestFinished(() => suite.close());
  const [offset] = await insertAccounts(suite.pool);
  const end = offset! + 999_999;
  await suite.pool.query(`ALTER TABLE accounts ALTER COLUMN lock_seq RESTART WITH ${end - 1}`);
  expect(await insertAccounts(suite.pool)).toEqual([end - 1, end]);
  await expect(insertAccounts(suite.pool)).rejects.toMatchObject({ code: "2200H" });
});
