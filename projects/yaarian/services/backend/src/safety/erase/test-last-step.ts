// T-052 S6a: what the tests of the last step share. Accounts and their rows are made by the real routes and steps. The chat
// and consent steps come from the test files, because a guard counts every other file under src/ that names one of them.
import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, expect, vi } from "vitest";

import { buildApp } from "../../app.js";
import { cleanExpiredErasureHashes } from "../../auth/small-clean.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase } from "../../test-db.js";
import { eraseCallStep } from "./call-step.js";
import { eraseProfileStep } from "./profile-step.js";

export interface PairSteps {
  chat(pool: Pool, friendshipId: string): Promise<{ status: string }>;
  consent(pool: Pool, friendshipId: string, era: number): Promise<{ status: string }>;
}
export type Around = (text: string, run: () => Promise<unknown>, db: PoolClient) => Promise<unknown>;

/** Call it inside a `describe`: it sets up a database and an app for the block, and closes them after it. */
export function lastStepWorld(steps: PairSteps) {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  const appOn = (pool: Pool) => buildApp({ ...suite, pool, media: idleMedia,
    config: { ...suite.config, FRIEND_CALLS_ENABLED: true } });
  const sql = async <T = Record<string, unknown>>(text: string, values: unknown[] = []) =>
    (await suite.pool.query(text, values)).rows as T[];
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    app = appOn(suite.pool);
    people = callPeople(app, suite.pool);
    await sql("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");
  });
  afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); vi.restoreAllMocks(); } });

  const two = async () => [await people.person(), await people.person()] as const;
  // Friends with messages and consent, and with `rang` a friend call that was declined.
  async function friends(a: Person, b: Person, rang = true): Promise<string> {
    const id = await people.enabled(a, b);
    if (rang) {
      const callId = (await people.send("POST", "/v1/calls", a, { friendshipId: id })).json<{ id: string }>().id;
      expect((await people.action(b, callId, "decline")).statusCode).toBe(200);
    }
    return id;
  }
  async function age({ accountId }: Person) {
    const by = "interval '700 hours'";
    await sql(`UPDATE accounts SET closed_at = closed_at - ${by} WHERE id = $1`, [accountId]);
    await sql(`UPDATE account_erasures SET asked_at = asked_at - ${by}, due_at = due_at - ${by},
      sign_in_kept_until = sign_in_kept_until - ${by} WHERE account_id = $1`, [accountId]);
  }
  async function remove(who: Person) {
    expect((await people.send("DELETE", "/v1/account", who)).statusCode).toBe(200);
    await age(who);
  }
  const profile = async (who: Person) => expect(await eraseProfileStep(suite.pool, who.accountId)).toBe(true);
  const erased = async (who: Person) => { await remove(who); await profile(who); };

  // Each step of a pair, run until it has no more batches.
  const STEPS = {
    chat: async (id: string) => { while ((await steps.chat(suite.pool, id)).status === "deleted_batch"); },
    consent: async (id: string) => {
      const [{ era }] = await sql<{ era: string }>("SELECT era FROM consent_era") as [{ era: string }];
      while ((await steps.consent(suite.pool, id, Number(era))).status === "deleted_batch");
    },
    call: async (id: string) => { while ((await eraseCallStep(suite.pool, id)).status === "deleted_batch"); },
  };
  const pairSteps = async (id: string) => { for (const step of Object.values(STEPS)) await step(id); };
  // S3 (friend requests end after 16 days) is not built yet: this one DELETE stands in for it.
  const requestsGone = (who: Person) => sql("DELETE FROM friend_requests WHERE sender = $1 OR recipient = $1", [who.accountId]);
  const hashesGone = () => cleanExpiredErasureHashes(suite.pool);

  // A pool whose connections run `around` for each statement.
  const tapped = (around: Around): Pool => Object.create(suite.pool, { connect: { value: (done?: never) =>
    done ? suite.pool.connect(done) : suite.pool.connect().then((db) => Object.create(db, {
      release: { value: (error?: Error) => db.release(error) },
      query: { writable: true, value: (...args: [string | { text: string }, unknown[]?]) => around(
        typeof args[0] === "string" ? args[0] : args[0].text, () => db.query(...args as [string]), db) },
    })) } }) as Pool;
  const justBefore = (statement: RegExp, act: () => Promise<unknown>) => tapped(async (text, run) => {
    if (statement.test(text)) await act();
    return run();
  });
  // Stops behind the first statement, then behind the second, and so on until a run gets through.
  async function stopped<T>(run: (pool: Pool) => Promise<T>): Promise<{ stops: number; result: T }> {
    for (let stops = 0; ; stops++) {
      let seen = 0;
      const pool = tapped(async (text, go) => {
        const result = await go();
        if (text !== "ROLLBACK" && ++seen === stops + 1) throw new Error("stop");
        return result;
      });
      try {
        return { stops, result: await run(pool) };
      } catch (error) {
        expect((error as Error).message).toBe("stop");
      }
    }
  }

  return { get pool() { return suite.pool; }, get people() { return people; }, appOn, sql, two, friends, age, remove,
    profile, erased, STEPS, pairSteps, requestsGone, hashesGone, tapped, justBefore, stopped };
}
