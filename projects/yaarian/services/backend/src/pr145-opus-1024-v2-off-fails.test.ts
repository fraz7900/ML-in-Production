// FIXTURE CHANGE (D-200 item 3, D-155 item 2): the holder below takes FOR NO KEY UPDATE, exactly the statement of cleanRoom's
// lockCleanup after S2a0 (the reviewer used FOR UPDATE as a stand-in for cleanRoom). Schedule and assertions are unchanged.
// PR #145 Opus round-1 reproduction for F-T-029-1024 (drop-in for projects/yaarian/services/backend/src/).
// The legacy v2 OFF runs under `SET LOCAL lock_timeout = '3s'` (consent/routes.ts:164) and now waits FOR SHARE on the pair's
// live call rows (routes.ts:182). cleanRoom's stale-room repair holds a live call's row FOR UPDATE across media RPCs (R13: about
// 5 RPCs of 2 s; rooms/media.ts lockCleanup + repairStaleRoom). Any such hold of 3 s or more makes F's revoke fail and roll back:
// F's consent stays ON, so a revoke is not "immediate on the server" (threat model TB2).
// Base 5f3f5dc: PASS (the OFF never waits on a call row; 200 and the consent row is gone).
// Head 10b73e4: FAIL (500 {"error":"internal"} after about 3 s; the consent row is still there).
// Run: cd projects/yaarian/services/backend && npx vitest run src/pr145-opus-1024-v2-off-fails.test.ts
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PairLockScenario, type Suite } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("PR #145 Opus F-T-029-1024: a legacy v2 OFF during a long hold on the live call row",
  { timeout: 40_000 }, () => {
    let suite: Suite;
    let s: PairLockScenario;
    beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
    afterAll(async () => { await suite?.close(); }, 15_000);
    beforeEach(() => { s = new PairLockScenario(suite); });
    afterEach(async () => { await s.finish(); });

    it("F's v2 OFF commits (the revoke is immediate) while cleanRoom-like work holds the accepted call's row for 4 s", async () => {
      const [f, v] = await s.users(2);
      const id = await s.callEnabled(f!, v!);
      const setup = s.role("setup");
      const created = await s.send(setup, "POST", "/v1/calls", v, { friendshipId: id });
      const callId = created.json<{ id: string }>().id;
      expect((await s.send(setup, "POST", `/v1/calls/${callId}/actions`, f, { callId, action: "accept" })).statusCode).toBe(200);
      const [holder, friend] = [s.role("holder"), s.role("friend")];
      const held = await s.hold(holder, [["SELECT 1 FROM calls WHERE id = $1 FOR NO KEY UPDATE", [callId]]]);
      const releaseLater = new Promise((resolve) => setTimeout(resolve, 4_000)).then(() => held.release());
      const reply = await s.send(friend, "PUT", `/v2/friendships/${id}/call-consent`, f, { friendshipId: id, enabled: false });
      await releaseLater;
      const stillOn = (await suite.pool.query("SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, f!.accountId])).rowCount;
      expect({ status: reply.statusCode, stillOn }).toEqual({ status: 200, stillOn: 0 });
    });
  });
