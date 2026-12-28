// T-029 S2a: the live-call lock of a consent OFF (design section 3, "One serialization point for calls"; D-147).
// `lockLiveCalls` is level 9 of the lock order: FOR KEY SHARE (D-200; it was FOR SHARE) on the pair's ringing and accepted calls,
// in ID order. It is shared by the v3 and legacy OFF, and it never ends or changes a call. FOR KEY SHARE conflicts only with FOR
// UPDATE (every grant), not with cleanRoom's FOR NO KEY UPDATE.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lockLiveCalls } from "./consent/off.js";
import { transact } from "./db.js";
import { PairLockScenario, type Suite } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("T-029 S2a lockLiveCalls (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 30_000 }, () => {
  let suite: Suite;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);

  it("takes FOR KEY SHARE on a ringing call: FOR UPDATE (a grant) waits; FOR NO KEY UPDATE (cleanRoom), FOR SHARE and FOR KEY SHARE do not", async () => {
    const s = new PairLockScenario(suite);
    try {
      const [f, v] = await s.users(2);
      const id = await s.callEnabled(f!, v!);
      const created = await s.send(s.role("setup"), "POST", "/v1/calls", v, { friendshipId: id });
      const callId = created.json<{ id: string }>().id;
      await s.finish(); // stop the app roles' background workers, so the probes below can only meet the lock under test
      await transact(suite.pool, async (db) => {
        await lockLiveCalls(db, id);
        const attempt = async (mode: string) => {
          const other = await suite.pool.connect();
          try {
            await other.query("BEGIN");
            return await other.query(`SELECT 1 FROM calls WHERE id = $1 FOR ${mode} NOWAIT`, [callId]).then(() => "granted", (error: { code?: string }) => error.code);
          } finally {
            await other.query("ROLLBACK");
            other.release();
          }
        };
        expect(await attempt("UPDATE")).toBe("55P03");
        expect(await attempt("NO KEY UPDATE")).toBe("granted");
        expect(await attempt("SHARE")).toBe("granted");
        expect(await attempt("KEY SHARE")).toBe("granted");
      });
    } finally {
      await s.finish();
    }
  });

  it("locks no ended call", async () => {
    const s = new PairLockScenario(suite);
    try {
      const [f, v] = await s.users(2);
      const id = await s.callEnabled(f!, v!);
      const created = await s.send(s.role("setup"), "POST", "/v1/calls", v, { friendshipId: id });
      const callId = created.json<{ id: string }>().id;
      await suite.pool.query("UPDATE calls SET state = 'ended' WHERE id = $1", [callId]);
      // The app roles run background workers (sweeps, cleanup) that may briefly hold a call row; stop them first, so the
      // NOWAIT probe below can only meet the lock under test.
      await s.finish();
      await transact(suite.pool, async (db) => {
        await lockLiveCalls(db, id);
        const other = await suite.pool.connect();
        try {
          await other.query("BEGIN");
          expect((await other.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE NOWAIT", [callId])).rowCount).toBe(1);
        } finally {
          await other.query("ROLLBACK");
          other.release();
        }
      });
    } finally {
      await s.finish();
    }
  });
});
