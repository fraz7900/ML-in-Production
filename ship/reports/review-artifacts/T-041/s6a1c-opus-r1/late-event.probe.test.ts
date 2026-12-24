// Review of S6a1c: can the event of one test arrive in the next one (the suite's `events` is one variable)?
// The same hooks as talk/routes.test.ts: a create as the last act of a test, then finish(), restoreAllMocks(), reset.
import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { Delivery } from "@src/delivery.js";
import { PairLockScenario, type User } from "@src/pair-lock-harness.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let s: PairLockScenario;
let events: string[] = [];
let round = 0;
const times: string[] = [];
let strays = 0;
const mark = (what: string) => { times.push(`${Math.round(performance.now() * 10) / 10} ${what}`); };
const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);

beforeAll(async () => {
  suite = await isolatedDatabase();
  await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
});
afterAll(async () => {
  process.stdout.write(`PROBE strays in ${round} rounds: ${strays}\nPROBE ${times.slice(0, 18).join(" | ")}\n`);
  await suite?.close();
});
beforeEach(() => {
  s = new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++round}` });
  events = [];
  mark(`reset ${round}`);
  const send = Delivery.prototype.event;
  vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
    if ("request" in body) { events.push(body.request.id); mark(`event ${body.request.id.slice(-4)}`); }
    return send.call(this, accounts, body, ...rest);
  });
});
afterEach(async () => { await s.finish(); mark("finished"); vi.restoreAllMocks(); });

async function people(count: number): Promise<User[]> {
  const made = await s.users(count);
  await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)", made.map((u) => u.accountId));
  return made;
}

it.each(Array.from({ length: 30 }, (_, i) => i))("round %i", async () => {
  const [a, b] = await people(2);
  strays += events.length;
  const reply = await s.send(s.role("ask"), "POST", "/v1/talk-requests", a!,
    { kind: "practice", language: "en", promptId: "practice_short", to: b!.accountId, idempotencyKey: randomUUID() });
  expect(reply.statusCode).toBe(201);
  mark(`reply ${reply.json().id.slice(-4)} events ${events.length}`);
});
