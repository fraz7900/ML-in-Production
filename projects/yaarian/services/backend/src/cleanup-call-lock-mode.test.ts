// T-029 S2a0 (D-200 item 2, D-201): the mode of cleanRoom's call lock. A stale-room repair holds the live call's row across media
// RPCs (T-016 backlog, design OQ-2). It takes FOR NO KEY UPDATE: it still conflicts with every grant (call FOR UPDATE) and with
// another cleanup pass, but not with FOR KEY SHARE, the mode the consent OFF's live-call lock takes once S2a (#145) lands, so a
// revoke never waits behind LiveKit. FOR SHARE is refused too (a FOR SHARE mutant of lockCleanup must fail). Probes use NOWAIT on
// their own connection while the repair is blocked inside its probe RPC, released by the test after the probes (no timer).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { idleMedia, PairLockScenario, type Suite } from "./pair-lock-harness.js";
import { retryRoomCleanup, type Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";


describe.skipIf(skipDbTests)("T-029 S2a0 cleanRoom's call lock mode (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 30_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite); });
  afterEach(async () => { await s.finish(); });

  async function attempt(callId: string, mode: string): Promise<string> {
    const other = await suite.pool.connect();
    try {
      await other.query("BEGIN");
      return await other.query(`SELECT 1 FROM calls WHERE id = $1 FOR ${mode} NOWAIT`, [callId])
        .then(() => "granted", (error: { code?: string }) => error.code ?? "error");
    } finally {
      await other.query("ROLLBACK");
      other.release();
    }
  }

  it("while a stale-room repair holds the call, FOR KEY SHARE is granted and FOR UPDATE and FOR NO KEY UPDATE are refused", async () => {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!);
    const setup = s.role("setup");
    const created = await s.send(setup, "POST", "/v1/calls", v, { friendshipId: id });
    const callId = created.json<{ id: string }>().id;
    expect((await s.send(setup, "POST", `/v1/calls/${callId}/actions`, f, { callId, action: "accept" })).statusCode).toBe(200);
    let probing = false;
    let releaseProbe!: () => void;
    const gate = new Promise<void>((resolve) => { releaseProbe = resolve; });
    const media: Media = { ...idleMedia, probe: async () => {
      probing = true;
      await gate; // event-driven: held until the probes below are done, however long they take
      return null;
    } };
    await suite.pool.query("INSERT INTO room_cleanup (call_id, stale_sid, attempts) VALUES ($1, 'RM_stale', 0)", [callId]);
    const cleaner = s.role("cleaner");
    const repair = s.start(() => retryRoomCleanup({ pool: cleaner.pool, media, config: suite.config, warnRoomCleanup: () => undefined }));
    await s.until("cleanRoom blocked in its probe", async () => probing);
    try {
      expect(await attempt(callId, "UPDATE")).toBe("55P03");
      expect(await attempt(callId, "NO KEY UPDATE")).toBe("55P03");
      expect(await attempt(callId, "SHARE")).toBe("55P03");
      expect(await attempt(callId, "KEY SHARE")).toBe("granted");
    } finally {
      releaseProbe();
      await repair.promise;
    }
  });
});
