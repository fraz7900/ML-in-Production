// F-T-029-2562 (PR #171): a suite that leaves an UNGRANTED pair-key lock in the shared test database makes backend.test.ts
// F-T-016-201 (R3-P1) go on before its own sender waits, because SEND_LOCK_WAITERS counts every ungranted advisory lock of the database.
// The waiter below is the first wait of the rewritten F-T-019-1201 (lockMembership held, the check's P shared queued), held for HOLD_MS.
// Copy to services/backend/src/ and, with YAARIAN_DB_TESTS=1, run while this file is waiting:
//   vitest run src/backend.test.ts -t "R3-P1"      -> expected [] to deeply equal [ { state: 'sending' } ]
// Control: the same command alone passes.
import { afterAll, beforeAll, expect, it } from "vitest";

import { lockMembership, lockPairKeys, transact } from "./db.js";
import { createWorld } from "./join-fixtures.js";
import { isolatedDatabase } from "./test-db.js";

const HOLD_MS = 12_000;
let db: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { db = await isolatedDatabase(); });
afterAll(async () => { await db.close(); });

it("holds one ungranted pair-key lock, as the rewritten F-T-019-1201 does", async () => {
  const w = await createWorld(db.pool);
  let waiting: Promise<void> | undefined;
  await transact(db.pool, async (client) => {
    await lockMembership(client, w.caller, w.callee);
    waiting = transact(db.pool, (other) => lockPairKeys(other, [w.caller, w.callee], "shared"));
    await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
  });
  await waiting;
  expect(waiting).toBeDefined();
}, 30_000);
