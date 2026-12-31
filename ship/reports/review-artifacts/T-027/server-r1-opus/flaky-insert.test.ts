// Reviewer O, T-027, F-T-027-302: the INSERT of `U1 without a call there is no event …` (safety/unfriend.test.ts:68-70), word for
// word. It reads clock_timestamp() twice; when a microsecond passes between them, expires_at - created_at is more than
// 5 minutes and talk_requests_window_check refuses the row. The test is red then, whatever the route does.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it } from "vitest";

import { unfriendWorld, type UnfriendWorld } from "#src/safety/test-unfriend.js";

let w: UnfriendWorld;
beforeAll(async () => { w = await unfriendWorld(); }, 60_000);
afterAll(async () => { await w?.close(); }, 20_000);

const insert = (created: string, from: string) => `INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key,
      created_at, expires_at) VALUES ($1,'practice',$2,$3,'en','practice_short','pending',gen_random_uuid(),
      ${created}, ${from} + interval '5 minutes')`;

async function refusedOf(tries: number, text: string): Promise<number> {
  let refused = 0;
  for (let i = 0; i < tries; i++) {
    const [x, y] = [await w.people.person(), await w.people.person()];
    try {
      await w.sql(text, [newOpaqueId("treq"), x.accountId, y.accountId]);
    } catch (error) {
      if ((error as { constraint?: string }).constraint !== "talk_requests_window_check") throw error;
      refused++;
    }
  }
  return refused;
}

it("the set-up of the test is refused by chance; one time for both is never refused", async () => {
  const asWritten = await refusedOf(200, insert("clock_timestamp()", "clock_timestamp()"));
  const oneTime = await refusedOf(200, insert("statement_timestamp()", "statement_timestamp()"));
  process.stdout.write(`PROBE refused of 200: as written ${asWritten}, with statement_timestamp() ${oneTime}\n`);
  expect(oneTime).toBe(0);
  expect(asWritten).toBe(0); // red: this is the finding
}, 120_000);
