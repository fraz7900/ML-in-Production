// FIXTURE CHANGE (D-200 item 3, D-155 item 2): the holder below takes FOR NO KEY UPDATE, exactly the statement of cleanRoom's
// lockCleanup after S2a0 (the reviewer used FOR UPDATE as a stand-in for cleanRoom). Schedule and assertions are unchanged.
// PR #145 Opus round-1 probe for F-T-029-1026 (pre-existing on main 5f3f5dc, out of this diff; drop-in for src/).
// The v3 OFF has waited FOR SHARE on the pair's live calls since T-030 slice 6 (main), under W5's 1 s lock cap. A holder of the
// accepted call's row for 2 s (cleanRoom's stale-room repair holds it across media RPCs) makes F's v3 revoke fail; it is not
// applied. Same root cause as F-T-029-1024 on the legacy route.
// Run: cd projects/yaarian/services/backend && npx vitest run src/pr145-opus-1026-v3-off-behind-call-hold.test.ts
import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PairLockScenario, type Suite } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("PR #145 Opus F-T-029-1026: a v3 OFF during a 2 s hold on the live call row", { timeout: 40_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true }); });
  afterEach(async () => { await s.finish(); });

  it("F's v3 OFF is applied while cleanRoom-like work holds the accepted call's row for 2 s", async () => {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!);
    const setup = s.role("setup");
    const created = await s.send(setup, "POST", "/v1/calls", v, { friendshipId: id });
    const callId = created.json<{ id: string }>().id;
    expect((await s.send(setup, "POST", `/v1/calls/${callId}/actions`, f, { callId, action: "accept" })).statusCode).toBe(200);
    const [holder, friend] = [s.role("holder"), s.role("friend")];
    const held = await s.hold(holder, [["SELECT 1 FROM calls WHERE id = $1 FOR NO KEY UPDATE", [callId]]]);
    const releaseLater = new Promise((resolve) => setTimeout(resolve, 2_000)).then(() => held.release());
    const reply = await s.send(friend, "PUT", `/v3/friendships/${id}/call-consent`, f,
      { friendshipId: id, enabled: false, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: 1 });
    await releaseLater;
    const stillOn = (await suite.pool.query("SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, f!.accountId])).rowCount;
    expect({ status: reply.statusCode, stillOn }).toEqual({ status: 200, stillOn: 0 });
  });
});
