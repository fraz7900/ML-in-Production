// Opus PR #147 review: cleanRoom's whole write set (NKU + UPDATE calls SET room_*) stays NO KEY UPDATE, in both orders
// against a FOR KEY SHARE holder; and an FK insert referencing calls(id) (reports) is not blocked by it.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PairLockScenario, type Suite } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const CLEAN = `UPDATE calls SET room_ready_at = NULL, room_nonce = NULL, room_sid = NULL, room_retry_at = clock_timestamp() WHERE id = $1`;

describe("cleanRoom write set lock mode", { timeout: 30_000 }, () => {
  let suite: Suite; let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite); });
  afterEach(async () => { await s.finish(); });

  async function accepted() {
    const [f, v] = await s.users(2);
    const id = await s.callEnabled(f!, v!);
    const setup = s.role("setup");
    const callId = (await s.send(setup, "POST", "/v1/calls", v, { friendshipId: id })).json<{ id: string }>().id;
    expect((await s.send(setup, "POST", `/v1/calls/${callId}/actions`, f, { callId, action: "accept" })).statusCode).toBe(200);
    return { callId, f: f!, v: v! };
  }
  async function tryOn(sql: string, params: unknown[]) {
    const c = await suite.pool.connect();
    try { await c.query("BEGIN"); await c.query("SET LOCAL lock_timeout = '300ms'");
      return await c.query(sql, params).then(() => "granted", (e: { code?: string }) => e.code ?? "error");
    } finally { await c.query("ROLLBACK"); c.release(); }
  }

  it("cleanRoom first, then KEY SHARE / FK insert / SHARE / UPDATE probes", async () => {
    const { callId, f, v } = await accepted();
    const a = await suite.pool.connect();
    try {
      await a.query("BEGIN");
      await a.query("SELECT id FROM calls WHERE id = $1 FOR NO KEY UPDATE", [callId]);
      await a.query(CLEAN, [callId]);
      expect(await tryOn("SELECT 1 FROM calls WHERE id = $1 FOR KEY SHARE", [callId])).toBe("granted");
      expect(await tryOn(`INSERT INTO reports (id, reporter, target, context, category, call_id, created_at, retain_until)
        VALUES ('rpt_x', $2, $3, 'call', 'other', $1, now(), now())`, [callId, f.accountId, v.accountId])).toBe("granted");
      expect(await tryOn("SELECT 1 FROM calls WHERE id = $1 FOR SHARE", [callId])).toBe("55P03");
      expect(await tryOn("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [callId])).toBe("55P03");
    } finally { await a.query("ROLLBACK"); a.release(); }
  });

  it("KEY SHARE holder first: cleanRoom's lock and UPDATE do not wait", async () => {
    const { callId } = await accepted();
    const ks = await suite.pool.connect();
    try {
      await ks.query("BEGIN");
      await ks.query("SELECT 1 FROM calls WHERE id = $1 FOR KEY SHARE", [callId]);
      const c = await suite.pool.connect();
      try {
        await c.query("BEGIN"); await c.query("SET LOCAL lock_timeout = '300ms'");
        await c.query("SELECT id FROM calls WHERE id = $1 FOR NO KEY UPDATE", [callId]);
        await c.query(CLEAN, [callId]);
        await c.query("COMMIT");
      } finally { c.release(); }
    } finally { await ks.query("ROLLBACK"); ks.release(); }
  });
});
