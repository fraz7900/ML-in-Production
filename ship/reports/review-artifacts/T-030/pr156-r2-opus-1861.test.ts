// PR #156 round-2 Opus repro, F-T-030-1861 (MINOR): the private allocator of src/test-db.test.ts redirects BOTH
// public.suite_lock_seq_block and public.suite_lock_block to a scratch schema. Suites it opens therefore lease their block
// only in the private table and can be handed a block that a real suite (another vitest worker / test file on the shared
// yaarian_t009_test) holds in public.suite_lock_block at the same moment. Both suites then use the same lock_seq range,
// so they share A/P/C/R advisory keys: the F-T-030-1641 collision this PR removes, reintroduced by its own tests.
// The private tests always use blocks 1, 2, 3, 2001 and 2002, so a real suite that leases one of those while
// test-db.test.ts runs collides with it. This repro forces the coincidence: a real suite is opened first, then a "private"
// suite is steered onto the same block exactly as the committed tests steer theirs (setval on the private sequence).
// Run: copy to src/ of a scratch copy of the head backend and `npx vitest run <copy>/pr156-r2-opus-1861.test.ts`.
// Expected at 9d05bee: FAIL, overlap = the real suite's keys, acquired = false.
import { newOpaqueId } from "@yaarian/shared";
import { Pool } from "pg";
import { expect, it, vi } from "vitest";

import { transact } from "./db.js";
import { isolatedDatabase } from "./test-db.js";

async function insertAccounts(pool: Pool) {
  const { rows } = await pool.query<{ lock_seq: number }>(`
    INSERT INTO accounts (id, handle, terms_version, declared_adult)
    VALUES ($1, $1, '2026-12-16', true), ($2, $2, '2026-12-16', true)
    RETURNING lock_seq
  `, [newOpaqueId("acct"), newOpaqueId("acct")]);
  return rows.map(({ lock_seq }) => lock_seq).sort((a, b) => a - b);
}

it("a private-allocator suite never shares a block with a live real suite", { timeout: 30_000 }, async ({ onTestFinished }) => {
  // A real suite, as any other test file would open it (public allocator, public lease).
  const real = await isolatedDatabase();
  onTestFinished(() => real.close());
  const realKey = await insertAccounts(real.pool);
  const realBlock = Math.floor((realKey[0]! - 1) / 1_000_000);

  // privateAllocator() of src/test-db.test.ts, verbatim redirect.
  const fixture = await isolatedDatabase();
  const sequence = `${fixture.redisPrefix}.suite_lock_seq_block`;
  const leases = `${fixture.redisPrefix}.suite_lock_block`;
  const redirectQuery = new Proxy(Pool.prototype.query, {
    apply(target, pool, args) {
      if (typeof args[0] === "string") {
        args[0] = args[0].replaceAll("public.suite_lock_seq_block", sequence).replaceAll("public.suite_lock_block", leases);
      }
      return Reflect.apply(target, pool, args);
    },
  });
  const spy = vi.spyOn(Pool.prototype, "query").mockImplementation(redirectQuery);
  let priv: Awaited<ReturnType<typeof isolatedDatabase>> | undefined;
  try {
    await fixture.pool.query(`CREATE SEQUENCE ${sequence}`);
    // The committed tests steer the private sequence the same way (setval), e.g. block 2 in the lease-release test.
    await fixture.pool.query("SELECT setval($1::regclass, $2, false)", [sequence, realBlock === 1 ? 2146 : realBlock - 1]);
    priv = await isolatedDatabase();
  } finally {
    spy.mockRestore();
  }
  onTestFinished(async () => {
    vi.spyOn(Pool.prototype, "query").mockImplementation(redirectQuery);
    try {
      await priv?.close();
    } finally {
      vi.restoreAllMocks();
      await fixture.close();
    }
  });

  const privKey = await insertAccounts(priv!.pool);
  const acquired = await transact(real.pool, async (holder) => {
    await holder.query("SELECT pg_advisory_xact_lock($1, $2)", realKey);
    return transact(priv!.pool, async (other) =>
      (await other.query<{ acquired: boolean }>("SELECT pg_try_advisory_xact_lock($1, $2) AS acquired", privKey)).rows[0]?.acquired);
  });
  console.log(JSON.stringify({ realBlock, realKey, privKey, acquired }));
  expect({ overlap: realKey.filter((k) => privKey.includes(k)), acquired }).toEqual({ overlap: [], acquired: true });
});
