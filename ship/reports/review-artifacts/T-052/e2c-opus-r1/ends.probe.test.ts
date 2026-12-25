// Fresh Opus, round 1 of T-052 E2c at e79eaed1: every way a transaction ends, and what is asked of the key then.
// Writes what happens to ends-results.txt; asserts what must hold.
import { appendFileSync, writeFileSync } from "node:fs";

import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { closeAccount, type Closing } from "@src/auth/close-account.js";
import { hasLockBudget, transactWithin } from "@src/budget.js";
import { keyHolds, lockAccountForStatus, transact, whileRunning, type AccountKey } from "@src/db.js";
import { change, type Deliver } from "@src/delivery.js";
import { HttpError } from "@src/http.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import type { Services } from "@src/services.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const RESULTS = new URL("ends-results.txt", import.meta.url);
const say = (...parts: unknown[]) => appendFileSync(RESULTS, `${parts.map((part) => typeof part === "string" ? part : JSON.stringify(part) ?? "undefined").join(" ")}\n`);
const base: Closing = { onlyIf: "not-closed", between: "nothing", heldCall: "skip", mark: "none", erase: "nothing" };
const unsent: Deliver = Object.assign(() => undefined, { required: () => undefined });
type Kept = { db: PoolClient; key: AccountKey };

describe("T-052 E2c, the end of a transaction", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let services: Services;
  const close = (db: PoolClient, key: AccountKey) => closeAccount({ db, deliver: unsent, services }, key, base);
  const account = async (id: string) => (await suite.pool.query(`SELECT status,
    (SELECT count(*)::int FROM sessions WHERE account_id = $1) AS signins FROM accounts WHERE id = $1`, [id])).rows[0]!;
  const outcome = (work: Promise<unknown>) => work.then((value) => ({ value: value ?? "undefined" }),
    (error: Error & { status?: number; code?: string }) => ({ error: error.message, status: error.status, code: error.code }));

  beforeAll(async () => {
    writeFileSync(RESULTS, "");
    suite = await isolatedDatabase();
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, suite.pool);
    services = { pool: suite.pool, config: suite.config, delivery: {
      event: async () => undefined, standard: () => undefined, warnEventRefused: () => undefined, missedCall: () => undefined,
    } } as unknown as Services;
  }, 30_000);
  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); await suite?.close(); }, 30_000);

  const ways = { transact, within: <T>(pool: Pool, run: (db: PoolClient) => Promise<T>) => transactWithin(pool, 5_000, run) };

  it.each(["transact", "within"] as const)("%s: refused after each end, good before it", async (way) => {
    const begin = ways[way];
    const ends: Record<string, (kept: Kept) => Promise<unknown>> = {
      commit: async () => "done",
      "plain error": async () => { throw new Error("x"); },
      "error that commits": async () => { throw Object.assign(new HttpError(409, "conflict" as never), { commit: true }); },
      "statement error": ({ db }) => db.query("SELECT 1/0"),
      "statement error swallowed": async ({ db }) => { await db.query("SELECT 1/0").catch(() => undefined); return "swallowed"; },
      "deferred error in COMMIT": async ({ db }) => {
        await db.query("CREATE TEMP TABLE e2c_defer (a int UNIQUE DEFERRABLE INITIALLY DEFERRED) ON COMMIT DROP");
        await db.query("INSERT INTO e2c_defer VALUES (1), (1)");
      },
      "connection killed": async ({ db }) => {
        const pid = (await db.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
        await suite.pool.query("SELECT pg_terminate_backend($1)", [pid]);
        await new Promise((resolve) => setTimeout(resolve, 100));
        await db.query("SELECT 1");
      },
    };
    for (const [name, end] of Object.entries(ends)) {
      const who = await people.person();
      let kept!: Kept;
      let during: unknown;
      const result = await outcome(begin(suite.pool, async (db) => {
        kept = { db, key: (await lockAccountForStatus(db, who.accountId))! };
        during = keyHolds(kept.key, db);
        return end(kept);
      }));
      // The raw client under it: transactWithin's own query() cannot be replaced.
      const spy = vi.spyOn(Object.getPrototypeOf(kept.db), "query" as never).mockImplementation((() => { throw new Error("a statement was sent"); }) as never);
      let after: unknown;
      try { after = await outcome(close(kept.db, kept.key)); } finally { spy.mockRestore(); }
      say(way, "|", name, "| result", result, "| during", during, "| after", after, await account(who.accountId));
      expect(during).toBe(true);
      expect(after).toMatchObject({ error: "an account key closes only in the transaction that took it" });
      expect(await account(who.accountId)).toEqual({ status: "active", signins: 1 });
    }
  });

  it("COMMIT itself: the mark is off before it is sent, also with hooks", async () => {
    const who = await people.person();
    let kept!: Kept;
    const seen: unknown[] = [];
    await transact(suite.pool, async (db) => { kept = { db, key: (await lockAccountForStatus(db, who.accountId))! }; }, {
      beforeCommit: () => { seen.push(keyHolds(kept.key, kept.db)); }, afterCommit: () => { seen.push(keyHolds(kept.key, kept.db)); } });
    say("hooks before and after COMMIT", seen);
    expect(seen).toEqual([false, false]);
  });

  it("two transactions beside each other, and one inside the other", async () => {
    const [a, b] = [await people.person(), await people.person()];
    await transact(suite.pool, async (outer) => {
      const outerKey = (await lockAccountForStatus(outer, a.accountId))!;
      let inner!: Kept;
      await transactWithin(suite.pool, 5_000, async (db) => {
        inner = { db, key: (await lockAccountForStatus(db, b.accountId))! };
        const cross = [keyHolds(inner.key, outer), keyHolds(outerKey, db), keyHolds(inner.key, db), keyHolds(outerKey, outer)];
        say("beside", cross);
        expect(cross).toEqual([false, false, true, true]);
      });
      expect([keyHolds(inner.key, inner.db), keyHolds(outerKey, outer)]).toEqual([false, true]);
      expect(await close(outer, outerKey)).toBeDefined();
    });
    expect([(await account(a.accountId)).status, (await account(b.accountId)).status]).toEqual(["closed", "active"]);
  });

  it("the raw client under both ways carries no mark, during and after, also when handed out again", async () => {
    for (const begin of [ways.transact, ways.within]) {
      let raw!: PoolClient;
      const symbols = () => { const all: string[] = []; for (let at: object | null = raw; at; at = Object.getPrototypeOf(at)) all.push(...Object.getOwnPropertySymbols(at).map(String)); return all.filter((one) => /transaction|budget/.test(one)); };
      await begin(suite.pool, async (db) => { raw = Object.getPrototypeOf(db); say("raw during", symbols(), hasLockBudget(raw), "wrapper", Object.getOwnPropertySymbols(db).map(String)); expect(symbols()).toEqual([]); });
      say("raw after", symbols());
      expect([symbols(), hasLockBudget(raw)]).toEqual([[], false]);
    }
  });

  it("wrappers: inherited both ways, and gone with the end; a copy of the properties", async () => {
    const who = await people.person();
    let wrapped!: Kept, copied!: Kept;
    await transactWithin(suite.pool, 5_000, async (db) => {
      const wrapper = Object.create(db) as PoolClient;
      wrapped = { db: wrapper, key: (await lockAccountForStatus(wrapper, who.accountId))! };
      const copy = Object.assign(Object.create(Object.getPrototypeOf(db)) as PoolClient, db, { query: db.query });
      copied = { db: copy, key: (await lockAccountForStatus(copy, who.accountId))! };
      say("wrapper during", keyHolds(wrapped.key, wrapper), hasLockBudget(wrapper), "| key of the client on its wrapper", keyHolds((await lockAccountForStatus(db, who.accountId))!, wrapper), "| copy during", keyHolds(copied.key, copy), hasLockBudget(copy));
      expect([keyHolds(wrapped.key, wrapper), hasLockBudget(wrapper)]).toEqual([true, true]);
    });
    say("wrapper after", keyHolds(wrapped.key, wrapped.db), "| copy after", keyHolds(copied.key, copied.db));
    expect(keyHolds(wrapped.key, wrapped.db)).toBe(false);
  });

  it("objects that are no key, and one made through a real key's own class", async () => {
    const [who, other] = [await people.person(), await people.person()];
    await transact(suite.pool, async (db) => {
      const key = (await lockAccountForStatus(db, who.accountId))!;
      const made: Record<string, unknown> = {
        literal: { accountId: other.accountId, db }, spread: { ...key }, create: Object.create(key), proxy: new Proxy(key, {}), clone: structuredClone(key),
        undefined: undefined, null: null, text: "acct", number: 1, prototype: Object.getPrototypeOf(key),
        "same class called again": Reflect.construct(key.constructor, [other.accountId, db]),
      };
      for (const [name, value] of Object.entries(made)) say("object", name, await outcome(Promise.resolve().then(() => keyHolds(value as never, db))));
      for (const [name, value] of Object.entries(made)) if (name !== "same class called again") expect(keyHolds(value as never, db), name).toBe(false);
      expect(keyHolds(key, db)).toBe(true);
    });
  });

  it("a throw in the marking itself, and an operation that throws before its first await", async () => {
    const sync = () => { throw new Error("sync"); };
    for (const begin of [ways.transact, ways.within]) {
      say("sync throw", await outcome(begin(suite.pool, sync as never)));
      const { rows } = await suite.pool.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name = current_setting('application_name') AND state LIKE 'idle in transaction%'");
      expect(rows[0].n).toBe(0);
    }
    const frozen = Object.freeze({ query: async () => undefined }) as unknown as PoolClient;
    say("a frozen client", await outcome(whileRunning(frozen, async () => "ran")));
    const setter = new Proxy({}, { set: () => { throw new Error("no marks here"); } }) as PoolClient;
    say("a client that throws at the mark", await outcome(whileRunning(setter, async () => "ran")));
    say("free connections", suite.pool.totalCount, suite.pool.idleCount, suite.pool.waitingCount);
    expect(suite.pool.idleCount).toBe(suite.pool.totalCount);
  });

  it("a closing that nobody awaits: begun before the end, finished after it", async () => {
    const who = await people.person();
    let late!: Promise<unknown>;
    await transact(suite.pool, async (db) => {
      const key = (await lockAccountForStatus(db, who.accountId))!;
      late = outcome(close(db, key).then(Boolean));
    });
    say("not awaited:", await late, await account(who.accountId));
  });

  it("retry: each attempt has its own client and its own key", async () => {
    const who = await people.person();
    const kept: Kept[] = [];
    for (let attempt = 0; attempt < 3; attempt++) {
      await outcome(change(suite.pool, async (db) => {
        kept.push({ db, key: (await lockAccountForStatus(db, who.accountId))! });
        const good = kept.map((one) => keyHolds(one.key, db));
        expect(good).toEqual(kept.map((_, index) => index === attempt));
        if (attempt < 2) throw new Error("again");
        expect(await close(db, kept[attempt]!.key)).toBeDefined();
      }));
    }
    expect((await account(who.accountId)).status).toBe("closed");
  });

  it("cost of the marking", async () => {
    const client = Object.create({}) as PoolClient;
    const started = process.hrtime.bigint();
    for (let round = 0; round < 100_000; round++) await whileRunning(client, async () => undefined);
    say("microseconds for one marking:", Number(process.hrtime.bigint() - started) / 1e3 / 100_000);
  });
});
