// Shared by the probes of review T-052 S3 (Opus). Own database only.
import { randomUUID } from "node:crypto";
import { newOpaqueId } from "../../projects/yaarian/packages/shared/dist/index.js";
import { buildApp } from "../../projects/yaarian/services/backend/src/app.ts";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.ts";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.ts";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";

process.env.NODE_ENV = "test";
if (process.env.YAARIAN_TEST_DATABASE !== "yaarian_t052s3o_test") throw new Error("wrong database");

export { newOpaqueId, randomUUID };
export const suite = await isolatedDatabase();
export const { pool } = suite;
export const app = buildApp({ ...suite, media: idleMedia });
export const people = callPeople(app, pool);
export const sql = (text: string, args: unknown[] = []) => pool.query(text, args);
export const setLine = (hours: number) =>
  sql("UPDATE erase_line SET line = now() - $1 * interval '1 hour'", [hours]);
export async function request(sender: string, recipient: string, status: string, held: boolean, hours: number) {
  const id = newOpaqueId("freq");
  await sql(`INSERT INTO friend_requests (id, sender, recipient, status, held, intro_prompt_id, created_at, expires_at)
    SELECT $1,$2,$3,$4,$5,'new_here', e - interval '14 days', e FROM (SELECT now() - $6 * interval '1 hour' AS e) t`,
  [id, sender, recipient, status, held, hours]);
  return id;
}
export async function finish(failures: string[]) {
  for (const line of failures.slice(0, 25)) console.log("FAIL", line);
  console.log(failures.length ? `RESULT red ${failures.length}` : "RESULT green");
  await app.close();
  await suite.close();
}
