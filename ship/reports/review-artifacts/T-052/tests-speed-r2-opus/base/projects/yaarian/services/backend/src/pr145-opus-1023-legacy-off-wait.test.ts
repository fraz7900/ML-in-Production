// FIXTURE CHANGE (D-200 item 3, D-155 item 2): the holder below takes FOR NO KEY UPDATE, exactly the statement of cleanRoom's
// lockCleanup after S2a0 (the reviewer used FOR UPDATE as a stand-in for cleanRoom). Schedule and assertions are unchanged.
// PR #145 Opus round-1 reproduction for F-T-029-1023 (drop-in for projects/yaarian/services/backend/src/).
// S2a makes the legacy consent OFF wait FOR SHARE on the pair's live call rows (consent/routes.ts:182) while it still holds the
// transitional account-row FOR UPDATE on BOTH accounts (activeFriendship -> lockAccounts, routes.ts:167). A holder of the live
// call row (cleanRoom's stale-room repair holds it FOR UPDATE across media RPCs, rooms/media.ts:242-243 and repairStaleRoom; a
// mint or accept under lockCall) now stretches F's hold on V's account row from milliseconds to the holder's duration, and V's
// requests that need V's own account row wait on F's silent revoke, or fail.
// Base 5f3f5dc: both tests PASS (F's OFF never waits on a call row, so it commits at once and V completes).
// Head 10b73e4: both FAIL. Test 1: V's settings PUT is "coupled" (blocked by F). Test 2: V's v2 GET hits its 3 s lock_timeout
// and gets an error instead of its idle twin's 200.
// Run: cd projects/yaarian/services/backend && npx vitest run src/pr145-opus-1023-legacy-off-wait.test.ts
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PairLockScenario, type Role, type Suite, type User } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

type LiveCall = { f: User; v: User; id: string; callId: string };

describe.skipIf(skipDbTests)("PR #145 Opus F-T-029-1023: legacy OFF waits on a live call while holding V's account row",
  { timeout: 40_000 }, () => {
    let suite: Suite;
    let s: PairLockScenario;
    beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
    afterAll(async () => { await suite?.close(); }, 15_000);
    beforeEach(() => { s = new PairLockScenario(suite); });
    afterEach(async () => { await s.finish(); });

    async function liveCall(): Promise<LiveCall> {
      const [f, v] = await s.users(2);
      const id = await s.callEnabled(f!, v!);
      const setup = s.role("setup");
      const created = await s.send(setup, "POST", "/v1/calls", v, { friendshipId: id });
      expect(created.statusCode).toBe(201);
      const callId = created.json<{ id: string }>().id;
      expect((await s.send(setup, "POST", `/v1/calls/${callId}/actions`, f, { callId, action: "accept" })).statusCode).toBe(200);
      return { f: f!, v: v!, id, callId };
    }

    // A holder of the live call row (as cleanRoom's stale-room repair or a mint holds it), then F's legacy v1 OFF. Returns once
    // F's OFF has finished (base) or is blocked (head), so the same test runs on both heads.
    async function offDuringCallHold(p: LiveCall, holder: Role, friend: Role) {
      await s.hold(holder, [["SELECT 1 FROM calls WHERE id = $1 FOR NO KEY UPDATE", [p.callId]]]);
      const off = s.start(() => s.send(friend, "PUT", `/v1/friendships/${p.id}/call-consent`, p.f, { friendshipId: p.id, enabled: false }));
      await s.until("F's OFF finished or blocked", async () => off.done || (await s.blockedBackends(friend)).length > 0);
      return off;
    }

    it("V's call-settings PUT completes while F's legacy OFF meets a held live call (H-2081b, legacy)", async () => {
      const p = await liveCall();
      const [holder, friend, viewer] = [s.role("holder"), s.role("friend"), s.role("viewer")];
      await offDuringCallHold(p, holder, friend);
      const verdict = await s.observe(viewer, friend,
        () => s.send(viewer, "PUT", "/v1/me/call-settings", p.v, { receiveCalls: false, quietHours: null }),
        async () => !(await suite.pool.query<{ receive_calls: boolean }>(
          "SELECT receive_calls FROM accounts WHERE id = $1", [p.v.accountId])).rows[0]!.receive_calls,
        5_000);
      expect(verdict.kind).toBe("completed");
    });

    it("V's v2 consent GET gets its idle twin's status while F's legacy OFF meets a held live call (2044 class)", async () => {
      const [holder, friend, viewer, idleViewer] = [s.role("holder"), s.role("friend"), s.role("viewer"), s.role("idle")];
      const idle = await liveCall();
      const twin = await s.send(idleViewer, "GET", `/v2/friendships/${idle.id}/call-consent`, idle.v);
      expect(twin.statusCode).toBe(200);
      const p = await liveCall();
      await offDuringCallHold(p, holder, friend);
      const started = Date.now();
      const reply = await s.send(viewer, "GET", `/v2/friendships/${p.id}/call-consent`, p.v);
      expect({ status: reply.statusCode, body: reply.statusCode === 200 ? "ok" : reply.body, ms: Date.now() - started < 3_000 })
        .toEqual({ status: twin.statusCode, body: "ok", ms: true });
    });
  });
