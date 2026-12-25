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
interface ClaimAttempt { block: number; ownerLive: boolean; claimed?: boolean }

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
  // Every claim attempt (F-T-029-1602): the candidate block, the live owner observed, and whether the claim itself won.
  const attempts: ClaimAttempt[] = [];
  const redirectQuery = new Proxy(Pool.prototype.query, {
    apply(target, pool, args) {
      if (typeof args[0] === "string") {
        args[0] = args[0].replaceAll("public.suite_lock_seq_block", sequence);
      }
      const result: unknown = Reflect.apply(target, pool, args);
      const sql = typeof args[0] === "string" ? args[0] : "";
      if (!(result instanceof Promise)) return result;
      if (sql.includes("AS owner_exists")) {
        return result.then((reply: { rows: Array<{ block: number; owner_exists: boolean }> }) => {
          attempts.push({ block: reply.rows[0]!.block, ownerLive: reply.rows[0]!.owner_exists });
          return reply;
        });
      }
      if (/^\s*(INSERT INTO|UPDATE) public\.suite_lock_block/.test(sql)) {
        return result.then((reply: { rowCount: number | null }) => {
          const last = attempts.pop();
          if (last) attempts.push({ ...last, claimed: reply.rowCount === 1 });
          return reply;
        });
      }
      return result;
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
    attempts,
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

it.skipIf(skipDbTests)("preserves the winning lease when a delayed allocator has an older snapshot", { timeout: 30_000 }, async (context) => {
  const donor = await isolatedDatabase();
  context.onTestFinished(() => donor.close());
  const { rows } = await donor.pool.query<{ block: number }>(
    "SELECT block FROM public.suite_lock_block WHERE schema_name = $1", [donor.redisPrefix],
  );
  const block = rows[0]!.block;
  const staleOwner = `${donor.redisPrefix}_gone`;
  const winner = `${donor.redisPrefix}_winner`;
  const { open, pool, sequence } = await privateAllocator(context);
  await pool.query("SELECT setval($1::regclass, $2, false)", [sequence, block + 2146 - 1]);

  let pending: Promise<Suite> | undefined;
  try {
    await transact(pool, async (fast) => {
      // Block the delayed allocator at nextval, after PostgreSQL has taken its statement snapshot.
      await fast.query(`ALTER SEQUENCE ${sequence} CACHE 1`);
      const pid = (await fast.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      const stale = await fast.query("UPDATE public.suite_lock_block SET schema_name = $1 WHERE block = $2 AND schema_name = $3",
        [staleOwner, block, donor.redisPrefix]);
      expect(stale.rowCount).toBe(1);
      pending = open();
      void pending.catch(() => undefined);
      await vi.waitFor(async () => {
        const waiting = await pool.query<{ blocked: boolean }>(`
          SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE query LIKE '%nextval%'
            AND $1::int = ANY(pg_blocking_pids(pid))) AS blocked
        `, [pid]);
        expect(waiting.rows[0]?.blocked).toBe(true);
      }, { timeout: 8_000, interval: 15 });

      await fast.query(`CREATE SCHEMA ${winner}`);
      const won = await fast.query(`
        UPDATE public.suite_lock_block SET schema_name = $1 WHERE block = $2 AND schema_name = $3
          AND NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = $3)
      `, [winner, block, staleOwner]);
      expect(won.rowCount).toBe(1);
      // Return the sequence to the candidate that the winner just claimed.
      await fast.query("SELECT nextval($1::regclass) FROM generate_series(1, 2146)", [sequence]);
    });

    const late = (await pending)!;
    const holder = await pool.query<{ schema_name: string }>("SELECT schema_name FROM public.suite_lock_block WHERE block = $1", [block]);
    expect({ winnerStillOwnsBlock: holder.rows[0]?.schema_name === winner, lateTookBlock: holder.rows[0]?.schema_name === late.redisPrefix })
      .toEqual({ winnerStillOwnsBlock: true, lateTookBlock: false });
  } finally {
    await pending?.catch(() => undefined);
    await pool.query(`DROP SCHEMA IF EXISTS ${winner}`);
    await pool.query("DELETE FROM public.suite_lock_block WHERE block = $1 AND schema_name = $2", [block, winner]);
  }
});

it.skipIf(skipDbTests)("explains how to recover when all suite lock blocks are leased", { timeout: 30_000 }, async () => {
  // Simulate every candidate being held by a live suite without filling the shared lease table.
  const occupiedClaims = new Proxy(Pool.prototype.query, {
    apply(target, pool, args) {
      if (typeof args[0] === "string" && args[0].includes("LEFT JOIN public.suite_lock_block")) {
        return Promise.resolve({ rows: [{ block: 1, owner: "suite_occupied", owner_exists: true }] });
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
  const { open, close, pool, sequence, attempts } = await privateAllocator(context);
  const first = await open();
  const leasesFor = async (suite: Suite) => (await pool.query<{ block: number }>("SELECT block FROM public.suite_lock_block WHERE schema_name = $1", [suite.redisPrefix])).rows;
  const firstLease = await leasesFor(first);
  expect(firstLease).toHaveLength(1); // exactly one lease row per owner (F-T-029-1601): a duplicate must fail here
  const freed = firstLease[0]!.block;
  await close(first);
  expect(await leasesFor(first)).toEqual([]);

  // Retry the released candidate (F-T-030-1881/1891). The retry's first candidate is the freed block by construction. It must be
  // leased again unless THIS allocator saw it contested: a live owner on the candidate read, or a lost claim (F-T-029-1602: a
  // later snapshot cannot say whether it was free at claim time). The test names no block number.
  await pool.query(`SELECT setval($1::regclass, (SELECT last_value FROM ${sequence}), false)`, [sequence]);
  attempts.splice(0);
  const second = await open();
  const tried = attempts.splice(0);
  expect(tried[0]?.block, "the retry starts at the freed block").toBe(freed);
  const secondLease = await leasesFor(second);
  expect(secondLease).toHaveLength(1);
  const contested = tried.some((attempt) => attempt.block === freed && (attempt.ownerLive || attempt.claimed === false));
  if (!contested) expect(secondLease[0]!.block, "an uncontested freed block is leased again").toBe(freed);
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
