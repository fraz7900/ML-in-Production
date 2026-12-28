// T-029 S2a0 (D-200 item 2; F-T-029-1024 for v2, F-T-029-1026 for v3): a consent OFF must not wait for cleanRoom's stale-room
// repair. The repair holds the live call's row across media RPCs (probe, close; about 10 s in all: T-016 backlog, design OQ-2).
// An OFF that waited behind it ran into its lock budget (v2 3 s, v3 W5 1 s) and failed with the consent still ON (TB2: a revoke is
// immediate on the server). With the lock-mode split (cleanRoom FOR NO KEY UPDATE, the OFF's live-call lock FOR KEY SHARE,
// every grant FOR UPDATE) the OFF commits while the repair is still blocked in its RPC; a grant still waits for the OFF (H-102c).
import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { idleMedia, PairLockScenario, type Suite, type User } from "./pair-lock-harness.js";
import { retryRoomCleanup, type Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const PROBE_BLOCK_MS = 4_000;
const V2_REPLY_MS = 1_000;
// A v3 reply is held to the scheduled release t+2 s (W5), so its bound is the release plus a margin; well below the 4 s block.
const V3_REPLY_MS = 3_000;

describe.skipIf(skipDbTests)("T-029 S2a0: a consent OFF during a stale-room repair (requires compose; YAARIAN_DB_TESTS=0 skips)",
  { timeout: 40_000 }, () => {
    let suite: Suite;
    let s: PairLockScenario;
    beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
    afterAll(async () => { await suite?.close(); }, 15_000);
    beforeEach(() => { s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true }); });
    afterEach(async () => { await s.finish(); });

    async function acceptedCall() {
      const [f, v] = await s.users(2);
      const id = await s.callEnabled(f!, v!);
      const setup = s.role("setup");
      const created = await s.send(setup, "POST", "/v1/calls", v, { friendshipId: id });
      const callId = created.json<{ id: string }>().id;
      expect((await s.send(setup, "POST", `/v1/calls/${callId}/actions`, f, { callId, action: "accept" })).statusCode).toBe(200);
      return { f: f!, v: v!, id, callId };
    }

    // A stale-room repair whose probe blocks for PROBE_BLOCK_MS: cleanRoom is inside its transaction, holding the call row.
    async function startBlockedRepair(callId: string) {
      let probing = false;
      const media: Media = { ...idleMedia, probe: async () => {
        probing = true;
        await new Promise((resolve) => setTimeout(resolve, PROBE_BLOCK_MS));
        return null;
      } };
      await suite.pool.query("INSERT INTO room_cleanup (call_id, stale_sid, attempts) VALUES ($1, 'RM_stale', 0)", [callId]);
      const cleaner = s.role("cleaner");
      const repair = s.start(() => retryRoomCleanup({ pool: cleaner.pool, media, config: suite.config, warnRoomCleanup: () => undefined }));
      await s.until("cleanRoom blocked in its probe", async () => probing);
      return { cleaner, repair };
    }
    const inTransaction = async (appName: string) => (await suite.pool.query(
      "SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND xact_start IS NOT NULL", [appName])).rowCount === 1;
    const consentRows = async (id: string, user: User) => (await suite.pool.query(
      "SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, user.accountId])).rowCount;

    it.each([
      ["v2", V2_REPLY_MS, (id: string, f: User) => ({ url: `/v2/friendships/${id}/call-consent`, body: { friendshipId: id, enabled: false }, user: f })],
      ["v3", V3_REPLY_MS, (id: string, f: User) => ({ url: `/v3/friendships/${id}/call-consent`, user: f,
        body: { friendshipId: id, enabled: false, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: 1 } })],
    ] as const)("F's %s OFF returns 200 and removes the consent while cleanRoom is blocked in its RPC", async (_name, bound, request) => {
      const { f, id, callId } = await acceptedCall();
      const { cleaner, repair } = await startBlockedRepair(callId);
      const { url, body, user } = request(id, f);
      const started = Date.now();
      const reply = await s.send(s.role("friend"), "PUT", url, user, body);
      const elapsed = Date.now() - started;
      const stillRepairing = await inTransaction(cleaner.appName);
      expect({ status: reply.statusCode, gone: await consentRows(id, f), stillRepairing }).toEqual({ status: 200, gone: 0, stillRepairing: true });
      expect(elapsed).toBeLessThan(bound);
      await repair.promise;
      expect((await suite.pool.query("SELECT state FROM calls WHERE id = $1", [callId])).rows).toEqual([{ state: "accepted" }]);
    });
  });
