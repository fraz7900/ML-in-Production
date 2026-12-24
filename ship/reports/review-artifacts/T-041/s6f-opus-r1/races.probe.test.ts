// The pass beside the real routes on the same old row: the repeat of a create, the read, both actions; and the edge of a day.
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it } from "vitest";

import { PairLockScenario, type User } from "@src/pair-lock-harness.js";
import { deleteOldTalkRequests } from "@src/talk/retention.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let s: PairLockScenario;
let a: User;
let b: User;
const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
const pass = () => deleteOldTalkRequests(suite.pool, 24);

beforeAll(async () => {
  suite = await isolatedDatabase();
  s = new PairLockScenario(suite);
  await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
});
afterAll(async () => { await s?.finish(); await suite?.close(); });

// Created `created` ago and ended `closed` ago.
async function stored(created: string, closed: string, key: string = randomUUID(), status = "cancelled") {
  const id = newOpaqueId("treq");
  await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key, created_at,
    expires_at, closed_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4, $5, now() - $6::interval,
    now() - $6::interval + interval '5 minutes', now() - $7::interval)`, id, a.accountId, b.accountId, status, key, created, closed);
  return id;
}
async function fresh() {
  await run("DELETE FROM talk_requests");
  [a, b] = await s.users(2) as [User, User];
  await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
    [a.accountId, b.accountId]);
}
const ask = (key: string) => s.send(s.role("ask"), "POST", "/v1/talk-requests", a,
  { kind: "practice", language: "en", promptId: "practice_short", to: b.accountId, idempotencyKey: key });
const act = (who: User, id: string, action: string) => s.send(s.role("act"), "POST", `/v1/talk-requests/${id}/actions`, who,
  { requestId: id, action });

it("keeps a request that was made more than a day ago but ended less than a day ago", async () => {
  await fresh();
  const late = await stored("24 hours 3 minutes", "23 hours 59 minutes");
  await pass();
  expect((await run("SELECT id FROM talk_requests")).rows).toEqual([{ id: late }]);
});

it("answers a repeat with the old request or makes a new one, never a fault, while the row goes", async () => {
  const seen: Record<string, number> = {};
  const pairs: [User, User][] = [];
  for (let i = 0; i < 8; i += 1) { await fresh(); pairs.push([a, b]); }
  for (let round = 0; round < 72; round += 1) {
    await run("DELETE FROM talk_requests");
    [a, b] = pairs[round % 8]!;
    const key = randomUUID();
    const id = await stored("2 days", "2 days", key);
    const replies = await Promise.all([ask(key), act(a, id, "cancel"), act(b, id, "decline"),
      new Promise((resolve) => { setTimeout(resolve, round % 30); }).then(pass)]);
    const word = replies.slice(0, 3).map((reply) => (reply as { statusCode: number }).statusCode).join(",");
    seen[word] = (seen[word] ?? 0) + 1;
    expect([200, 201]).toContain(replies[0].statusCode);
    expect([200, 404]).toContain(replies[1].statusCode);
    expect([404, 409]).toContain(replies[2].statusCode);
  }
  console.log("ask, cancel, decline:", JSON.stringify(seen));
});
