// T-014 Backend A (PR #91, head 58b9203), Opus second review probe for F-T-014-502.
// Migration 013 applied over a pre-013 schema that holds a legacy accepted call.
// Run: copy to <worktree>/data/<name>/probe/, then from projects/yaarian/services/backend:
//   YAARIAN_DB_TESTS=1 npx vitest run --globals --root <worktree>/data/<name>/probe
// Result at 58b9203: 1 passed (013 is additive; legacy row keeps NULL digest; GET false; retry 409; no winner assigned).
import { createHash, randomBytes } from "node:crypto";

import { buildApp } from "../../../projects/yaarian/services/backend/src/app.js";
import { migrate } from "../../../projects/yaarian/services/backend/src/db.js";
import { isolatedDatabase } from "../../../projects/yaarian/services/backend/src/test-db.js";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const CALL = "call_LegacyLegacyLegacyLegacy";
const CALLER = "acct_LegacyAAAAAAAAAAAAAAAAA";
const CALLEE = "acct_LegacyBBBBBBBBBBBBBBBBB";
const FRIENDSHIP = "fshp_LegacyFFFFFFFFFFFFFFFFF";

it("013 is additive over a legacy accepted call, which keeps a NULL digest and no winner", async () => {
  const db = await isolatedDatabase();
  try {
    // Roll the schema back to pre-013 (this probe only), then seed a legacy accepted call.
    await db.pool.query(`
      DROP TRIGGER calls_clear_accept_session_digest ON calls;
      DROP FUNCTION clear_accept_session_digest();
      ALTER TABLE calls DROP COLUMN accept_session_digest;
      DELETE FROM schema_migrations WHERE filename = '013_accept_session_digest.sql';
    `);
    const token = `yr1_${randomBytes(32).toString("base64url")}`;
    await db.pool.query(`
      INSERT INTO accounts (id, handle, terms_version, declared_adult, age_assurance, status, interests, languages,
        receive_calls, profile_set) VALUES
        ('${CALLER}', 'legacy_a', '2026-12-16', true, 'declared', 'active', '{}', '{en}', true, true),
        ('${CALLEE}', 'legacy_b', '2026-12-16', true, 'declared', 'active', '{}', '{en}', true, true);
      INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES
        ('${FRIENDSHIP}', '${CALLER}', '${CALLEE}', clock_timestamp() - interval '2 days', clock_timestamp());
      INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at) VALUES
        ('${CALL}', '${FRIENDSHIP}', '${CALLER}', '${CALLEE}', 'accepted', clock_timestamp(),
          clock_timestamp() + interval '60 seconds', clock_timestamp());
    `);
    await db.pool.query(`INSERT INTO sessions VALUES ($1, '${CALLEE}', clock_timestamp() + interval '1 day')`, [sha256(token)]);
    await migrate(db.pool);
    const row = (await db.pool.query("SELECT state, accept_session_digest FROM calls WHERE id = $1", [CALL])).rows[0];
    expect(row).toEqual({ state: "accepted", accept_session_digest: null });
    const constraints = (await db.pool.query(`SELECT conname, convalidated FROM pg_constraint
      WHERE conrelid = 'calls'::regclass AND pg_get_constraintdef(oid) LIKE '%accept_session_digest%' ORDER BY conname`)).rows;
    expect(constraints.every((c: { convalidated: boolean }) => c.convalidated)).toBe(true);
    expect(constraints.length).toBe(2);

    const app = buildApp({ ...db, log: () => undefined });
    try {
      const headers = { authorization: `Bearer ${token}`, "call-view": "2" };
      const view = await app.inject({ method: "GET", url: `/v1/calls/${CALL}`, headers });
      expect(view.statusCode).toBe(200);
      expect(view.json()).toMatchObject({ state: "accepted", acceptedByThisSession: false });
      const retry = await app.inject({ method: "POST", url: `/v1/calls/${CALL}/actions`, headers,
        payload: { callId: CALL, action: "accept" } });
      expect(retry.statusCode).toBe(409);
      expect(retry.json()).toEqual({ error: "conflict" });
      expect((await db.pool.query("SELECT accept_session_digest FROM calls WHERE id = $1", [CALL])).rows[0])
        .toEqual({ accept_session_digest: null });
      // Case-insensitive bearer scheme still authenticates in calls/ (same rule as auth/routes.ts viewer()).
      const lower = await app.inject({ method: "GET", url: `/v1/calls/${CALL}`, headers: { authorization: `bearer ${token}` } });
      expect(lower.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  } finally {
    await db.close();
  }
}, 30_000);
