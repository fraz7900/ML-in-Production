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
  // Force sequence values without moving the shared counter. All suites still share one lease table.
  const fixture = await isolatedDatabase();
  const sequence = `${fixture.redisPrefix}.suite_lock_seq_block`;
  const suites = new Set<Suite>();
  const redirectQuery = new Proxy(Pool.prototype.query, {
    apply(target, pool, args) {
      if (typeof args[0] === "string") {
        args[0] = args[0].replaceAll("public.suite_lock_seq_block", sequence);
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

it.skipIf(skipDbTests)("keeps a forced candidate distinct from a live suite's public lease", { timeout: 30_000 }, async (context) => {
  const real = await isolatedDatabase();
  context.onTestFinished(() => real.close());
  const realKey = await insertAccounts(real.pool);
  const { rows } = await real.pool.query<{ block: number }>("SELECT block FROM public.suite_lock_block WHERE schema_name = $1", [real.redisPrefix]);
  const realBlock = rows[0]!.block;

  const { open, pool, sequence } = await privateAllocator(context);
  await pool.query("SELECT setval($1::regclass, $2, false)", [sequence, realBlock + 2146 - 1]);
  await expectDisjointPairKeys(real, realKey, await open());
});

it.skipIf(skipDbTests)("explains how to recover when all suite lock blocks are leased", { timeout: 30_000 }, async () => {
  // Simulate every candidate being held by a live suite without filling the shared lease table.
  const occupiedClaims = new Proxy(Pool.prototype.query, {
    apply(target, pool, args) {
      if (typeof args[0] === "string" && args[0].includes("INSERT INTO public.suite_lock_block")) {
        return Promise.resolve({ rows: [] });
      }
      return Reflect.apply(target, pool, args);
    },
  });
  const spy = vi.spyOn(Pool.prototype, "query").mockImplementation(occupiedClaims);
  try {
    await expect(isolatedDatabase()).rejects.toThrow(/suite_\* schemas left behind by killed runs.*Drop those schemas.*lease rows.*automatically/i);
  } finally {
    spy.mockRestore();
  }
});

it.skipIf(skipDbTests)("keeps a live suite's pair key distinct across both allocator rotations", { timeout: 30_000 }, async (context) => {
  const { open, pool, sequence } = await privateAllocator(context);
  const first = await open();
  const firstKey = await insertAccounts(first.pool);
  const { rows } = await pool.query<{ last_value: string }>(`SELECT last_value FROM ${sequence}`);

  for (const rotation of [2000, 2146]) {
    await pool.query("SELECT setval($1::regclass, $2::bigint + $3::int, false)", [sequence, rows[0]!.last_value, rotation]);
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
  const { open, close, pool, sequence } = await privateAllocator(context);
  const first = await open();
  const leasesFor = async (suite: Suite) => (await pool.query("SELECT block FROM public.suite_lock_block WHERE schema_name = $1", [suite.redisPrefix])).rows;
  expect(await leasesFor(first)).toHaveLength(1);
  await close(first);
  expect(await leasesFor(first)).toEqual([]);

  // Retry the released candidate. A concurrent suite can claim it first, so check the new suite's lease by owner.
  await pool.query(`SELECT setval($1::regclass, (SELECT last_value FROM ${sequence}), false)`, [sequence]);
  const second = await open();
  expect(await leasesFor(second)).toHaveLength(1);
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
