// Question 1 (F-T-051-346): whatever `between` throws, when and how, nothing half closed is stored or told.
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp } from "@src/app.js";
import { closeAccount, endForBarred } from "@src/auth/close-account.js";
import { transactWithin } from "@src/budget.js";
import { lockAccountForStatus } from "@src/db.js";
import { change } from "@src/delivery.js";
import { HttpError } from "@src/http.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import type { Services } from "@src/services.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
const sent: string[] = [];
let services: Services;
beforeAll(async () => {
  RateLimiter.prototype.check = async () => undefined;
  suite = await isolatedDatabase();
  app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
  people = callPeople(app, suite.pool);
  services = { pool: suite.pool, config: suite.config, delivery: { event: async (_a: string[], body: { type: string }) => { sent.push(body.type); },
    standard: () => undefined, warnEventRefused: () => undefined } } as unknown as Services;
});
afterAll(async () => { await app?.close(); await suite?.close(); });

class Marked extends HttpError { constructor() { super(409, "conflict", true); } }
const marked = () => new HttpError(429, "rate_limited", true, "talk_insert_met_row");
const kinds: Record<string, () => unknown> = {
  "sync marked": () => { throw marked(); },
  "async marked": async () => { throw marked(); },
  "later marked": async () => { await new Promise((r) => setTimeout(r, 20)); throw marked(); },
  "rejected promise, marked": () => Promise.reject(marked()),
  "subclass marked": () => { throw new Marked(); },
  "frozen marked": () => { throw Object.freeze(marked()); },
  "thenable that rejects marked": () => ({ then: (_ok: unknown, no: (e: unknown) => void) => no(marked()) }),
  "thenable that throws marked": () => ({ then: () => { throw marked(); } }),
  "getter then throws marked": () => Object.defineProperty({}, "then", { get() { throw marked(); } }),
  "unmarked": () => { throw new HttpError(409, "conflict"); },
  "plain error": () => { throw new Error("x"); },
  "undefined": () => { throw undefined; },
  "marked inside a cause": () => { throw new Error("x", { cause: marked() }); },
};
async function prepared(status: "active" | "suspended") {
  const [who, other, asker] = [await people.person(), await people.person(), await people.person()];
  await people.askFriend(asker, who);
  await people.askFriend(who, other);
  if (status === "suspended") {
    await suite.pool.query("UPDATE accounts SET status = 'suspended', suspended_until = now() + interval '1 day', status_reason = 'harassment' WHERE id = $1", [who.accountId]);
  }
  return who.accountId;
}
const stored = async (id: string) => (await suite.pool.query(`SELECT a.status, a.closed_at, a.line_id, a.install_hash,
  (SELECT count(*)::int FROM sessions WHERE account_id = $1) AS sessions,
  (SELECT array_agg(status ORDER BY id) FROM friend_requests WHERE $1 IN (sender, recipient)) AS requests FROM accounts a WHERE id = $1`, [id])).rows[0];

for (const way of ["closeAccount", "endForBarred"] as const) for (const budget of [false, true]) {
  it(`${way}, ${budget ? "with" : "without"} a budget: nothing half is stored or told`, async () => {
    const bad: string[] = [];
    for (const [name, thrower] of Object.entries(kinds)) {
      const id = await prepared(way === "closeAccount" ? "active" : "suspended").catch((error) => { throw new Error(`fixture: ${error}`); });
      const before = await stored(id);
      sent.length = 0;
      let error: unknown;
      let threw = false;
      const heldCall = budget ? "within-budget" as const : "skip" as const;
      const work = async (db: never, deliver: never) => {
        const key = (await lockAccountForStatus(db, id))!;
        if (way === "closeAccount") await closeAccount({ db, deliver, services }, key, { onlyIf: "not-closed", between: thrower as never, heldCall, mark: "none", erase: "nothing" });
        else await endForBarred({ db, deliver, services }, key, { between: thrower as never, heldCall });
      };
      try {
        if (budget) await transactWithin(suite.pool, 5_000, ((db: never) => work(db, (() => undefined) as never)) as never);
        else await change(suite.pool, work as never);
      } catch (one) { error = one; threw = true; }
      const after = await stored(id);
      if (JSON.stringify(after) !== JSON.stringify(before)) bad.push(`${name}: stored ${JSON.stringify(after)}`);
      if (sent.length) bad.push(`${name}: told ${sent.join()}`);
      if (!threw) bad.push(`${name}: nothing went up`);
      if (/(^|[ ,])marked$/.test(name) && name !== "unmarked" && !(name.startsWith("subclass")) && !(error instanceof HttpError && error.status === 429 && error.code === "rate_limited" && error.logCode === "talk_insert_met_row" && !error.commit)) {
        bad.push(`${name}: went up as ${String(error)}`);
      }
    }
    expect(bad).toEqual([]);
  });
}

it("control: what does not throw closes, and is stored", async () => {
  const id = await prepared("active");
  await change(suite.pool, async (db, deliver) => {
    const key = (await lockAccountForStatus(db, id))!;
    await closeAccount({ db, deliver, services }, key, { onlyIf: "not-closed", between: async () => undefined, heldCall: "skip", mark: "none", erase: "nothing" });
  });
  expect(await stored(id)).toMatchObject({ status: "closed", sessions: 0 });
});

// What a caller stored before the closing in the same transaction and marks to keep, thrown outside `between`, still commits.
it("control: a marked error that is thrown outside the guard keeps what it kept before", async () => {
  const id = await prepared("active");
  await change(suite.pool, async (db) => {
    await db.query("UPDATE accounts SET receive_calls = false WHERE id = $1", [id]);
    throw marked();
  }).catch(() => undefined);
  expect((await suite.pool.query("SELECT receive_calls FROM accounts WHERE id = $1", [id])).rows[0].receive_calls).toBe(false);
  void randomUUID;
});
