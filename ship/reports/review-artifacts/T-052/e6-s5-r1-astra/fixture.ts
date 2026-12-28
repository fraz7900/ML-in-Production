import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { lockPairKeys, transact } from "@src/db.js";
import { Delivery } from "@src/delivery.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { sweepPass } from "@src/rooms/sweep.js";
import type { Services } from "@src/services.js";
import { deleteExpiredReports } from "@src/safety/routes.js";
import { suspend } from "@src/staff/decide.js";
import { readReport } from "@src/staff/report.js";
import { callPeople, type Person } from "@src/test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "@src/test-db.js";
import { seedPracticeCall } from "@src/test-practice-call.js";
import { callEraseTables, callEraseWorkSql, eraseCallStep } from "@src/safety/erase/call-step.js";
import { eraseMap } from "@src/safety/erase/map.js";

export let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
export let app: ReturnType<typeof buildApp>;
export let people: ReturnType<typeof callPeople>;
beforeAll(async () => {
  if (skipDbTests) return;
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, FRIEND_CALLS_ENABLED: true } });
  people = callPeople(app, suite.pool);
});
afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); vi.restoreAllMocks(); } });

export const sql = (text: string, values: unknown[] = []) => suite.pool.query(text, values);
export const line = (hours: number) => sql("UPDATE erase_line SET line = now() + $1 * interval '1 hour'", [hours]);
export const removed = (id: string, hours: number) => sql("UPDATE friendships SET removed_at = now() - $2 * interval '1 hour' WHERE id = $1", [id, hours]);
export const step = (id: string) => eraseCallStep(suite.pool, id);
export const work = async (id: string) => (await sql(`SELECT ${callEraseWorkSql("f")} AS work FROM friendships f WHERE id = $1`, [id])).rows[0].work;
export const snapshot = (ids: string[]) => Promise.all(["calls", "call_participants", "call_refs"].map(async (table) =>
  (await sql(`SELECT xmin::text, to_jsonb(t) AS row FROM ${table} t WHERE ${table === "call_participants" ? "call_id" : "id"}
    = ANY($1) ORDER BY 2`, [ids])).rows));

export async function pair(a?: Person) {
  const caller = a ?? await people.person(), callee = await people.person();
  const id = await people.enabled(caller, callee);
  return { id, caller, callee };
}
type Pair = Awaited<ReturnType<typeof pair>>;
export async function seed({ id, caller, callee }: Pair, state: string, count = 1): Promise<string[]> {
  const ids = Array.from({ length: count }, () => newOpaqueId("call"));
  await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
    SELECT x, $2, $3, $4, $5, now(), now() + interval '1 minute', CASE WHEN $5 IN ('accepted','ended') THEN now() END
    FROM unnest($1::text[]) x`, [ids, id, caller.accountId, callee.accountId, state]);
  await sql(`INSERT INTO call_participants (call_id, account_id, identity)
    SELECT x, a, md5(x || a) FROM unnest($1::text[]) x CROSS JOIN unnest($2::text[]) a`, [ids, [caller.accountId, callee.accountId]]);
  return ids;
}

