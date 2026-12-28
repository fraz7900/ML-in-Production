// T-052 S4: the consent step of erasing an ended pair.
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

import type { HTTPMethods } from "fastify";
import type { Pool, PoolClient } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { enforceEraBarrier } from "../../consent/era.js";
import { runNoticeJob } from "../../consent/notice.js";
import { lockPairKeys, transact } from "../../db.js";
import { Delivery } from "../../delivery.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import type { Services } from "../../services.js";
import { suspend } from "../../staff/decide.js";
import { friendshipOf } from "../../staff/read.js";
import { readReport } from "../../staff/report.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { CONSENT_ERASE_BUDGET_MS, consentEraseList, consentEraseWorkSql, eraseConsentStep } from "./consent-step.js";
import { eraseMap } from "./map.js";

const TABLES = ["consent_ops", "consent_writers", "consent_owners", "consents", "pair_notice"];
const NONE = [0, 0, 0, 0, 0];

describe.skipIf(skipDbTests)("eraseConsentStep (T-052 S4)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  beforeEach(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, CONSENT_V3_ENABLED: true } });
    people = callPeople(app, suite.pool);
  });
  afterEach(async () => {
    try { await app.close(); } finally { await suite.close(); }
  });

  const sql = async <T extends object = Record<string, unknown>>(text: string, values: unknown[] = []) =>
    (await suite.pool.query<T>(text, values)).rows;
  const era = async () => Number((await sql<{ era: string }>("SELECT era FROM consent_era"))[0]!.era);
  const step = async (id: string) => eraseConsentStep(suite.pool, id, await era());
  async function drain(id: string) {
    const done: [string, number][] = [];
    for (;;) {
      const { status, deleted } = await step(id);
      done.push([status, deleted]);
      if (status !== "deleted_batch") return done;
    }
  }
  const counts = async (id: string) => Promise.all(TABLES.map(async (table) =>
    (await sql<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE friendship_id = $1`, [id]))[0]!.n));
  const work = async (id: string) => (await sql<{ work: boolean }>(
    `SELECT ${consentEraseWorkSql("f")} AS work FROM friendships f WHERE id = $1`, [id]))[0]!.work;
  // Every row of the pair with its transaction id: an equal answer means that nothing was written.
  const everything = async (id: string) => Promise.all([...TABLES, "friendships"].map((table) => sql(`SELECT t.xmin::text,
    row_to_json(t)::text AS row FROM ${table} t WHERE ${table === "friendships" ? "id" : "friendship_id"} = $1 ORDER BY 2`, [id])));
  async function pair(a?: Person) {
    const [caller, callee] = [a ?? await people.person(), await people.person()];
    const id = await people.enabled(caller, callee);
    return { a: caller, b: callee, id, keys: [caller.accountId, callee.accountId] };
  }
  // Each side gets `writers` phones with `ops` operations in all, and every consent column of the friendship a value.
  async function fill(id: string, keys: string[], writers = 2, ops = 3) {
    for (const account of keys) {
      await sql(`INSERT INTO consent_writers (friendship_id, account_id, writer, high)
        SELECT $1, $2, md5($2 || g)::uuid, 5 FROM generate_series(1, $3::int) g`, [id, account, writers]);
      await sql(`INSERT INTO consent_ops (friendship_id, account_id, writer, op)
        SELECT $1, $2, md5($2 || (1 + g % $3::int))::uuid, md5($2 || 'op' || g)::uuid FROM generate_series(1, $4::int) g`,
      [id, account, writers, ops]);
    }
    await sql(`UPDATE friendships SET warmed_up_at = since, consent_confirmed_revision_a = 1, consent_confirmed_value_a = 5,
      consent_confirmed_revision_b = 2, consent_confirmed_value_b = 4, consent_generation_a = 3, consent_generation_b = 4,
      consent_write_stamp_a = 5, consent_write_stamp_b = 6 WHERE id = $1`, [id]);
    await sql("UPDATE consent_owners SET own_version = 2, generation = 4 WHERE friendship_id = $1", [id]);
    await sql("UPDATE pair_notice SET announced_a = 3, announced_b = 3 WHERE friendship_id = $1", [id]);
  }
  const lineNow = (shift = "0 hours") => sql("UPDATE erase_line SET line = clock_timestamp() + $1::interval", [shift]);
  // Moves a closing and a deletion request of the account back; an account with neither is left as it is.
  async function age({ accountId }: Person, hours = 49) {
    const by = "$2::int * interval '1 hour'";
    await sql(`UPDATE accounts SET closed_at = closed_at - ${by} WHERE id = $1`, [accountId, hours]);
    await sql(`UPDATE account_erasures SET asked_at = asked_at - ${by}, due_at = due_at - ${by},
      sign_in_kept_until = sign_in_kept_until - ${by} WHERE account_id = $1`, [accountId, hours]);
  }
  async function end(id: string, hours = 49) {
    await sql("UPDATE friendships SET removed_at = clock_timestamp() - $2::int * interval '1 hour' WHERE id = $1", [id, hours]);
    await lineNow();
  }
  async function endedPair(hours = 49) {
    const made = await pair();
    await fill(made.id, made.keys);
    await end(made.id, hours);
    return made;
  }

  it("removes everything in bounded batches, survives a kill after or inside each, and does nothing twice", async () => {
    const { id, keys } = await pair();
    await fill(id, keys, 300, 550);
    await end(id);
    const done: [string, number][] = [], after: number[][] = [], took: number[] = [];
    do {
      const started = performance.now();
      const { status, deleted } = await step(id);
      took.push(performance.now() - started);
      done.push([status, deleted]);
      after.push(await counts(id));
    } while (done.at(-1)![0] === "deleted_batch" && done.length < 9);
    expect(done).toEqual([...[500, 500, 100, 500, 100].map((n) => ["deleted_batch", n]), ["erased", 0]]);
    expect(after).toEqual([[600, 600, 2, 2, 1], [100, 600, 2, 2, 1], [0, 600, 2, 2, 1],
      [0, 100, 2, 2, 1], [0, 0, 2, 2, 1], NONE]);
    process.stdout.write(`S4 longest step: ${Math.round(Math.max(...took))} ms\n`);
    expect(Math.max(...took)).toBeLessThan(CONSENT_ERASE_BUDGET_MS);
    const [row] = await sql(`SELECT ${[...consentEraseList.emptied, ...consentEraseList.zeroed].join()},
      removed_at IS NOT NULL AS removed FROM friendships WHERE id = $1`, [id]);
    expect(row).toEqual({ removed: true, ...Object.fromEntries(consentEraseList.emptied.map((c) => [c, null])),
      ...Object.fromEntries(consentEraseList.zeroed.map((c) => [c, "0"])) });
    expect(await work(id)).toBe(false);
    const left = await everything(id);
    expect(await drain(id)).toEqual([["nothing_left", 0]]);
    expect(await everything(id)).toEqual(left);
  });

  it.each(["pair_notice", "friendships"])("changes nothing of the last group when it is stopped at %s", async (table) => {
    const { id } = await pair();
    await end(id);
    const before = await everything(id);
    await transact(suite.pool, async (db) => {
      await db.query(`SELECT 1 FROM ${table} WHERE ${table === "friendships" ? "id" : "friendship_id"} = $1 FOR UPDATE`, [id]);
      await expect(step(id)).rejects.toThrow(/lock timeout/i);
    });
    expect(await everything(id)).toEqual(before);
    expect(await drain(id)).toEqual([["erased", 0]]);
  });

  // F-T-052-1321, 1601: five deletes of 0.26 s are each far inside the limit of a statement, and together, 1.3 s, just
  // outside the call's. The error is that of the time running out, during a statement or between two.
  it("gives the whole call one second, not every statement", async () => {
    const { id } = await pair();
    await end(id);
    const before = await everything(id);
    await sql("CREATE FUNCTION slow() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN PERFORM pg_sleep(0.26); RETURN NULL; END'");
    for (const table of TABLES) await sql(`CREATE TRIGGER slow BEFORE DELETE ON ${table} FOR EACH STATEMENT EXECUTE FUNCTION slow()`);
    await expect(step(id)).rejects.toThrow(/statement timeout|Query read timeout/);
    expect(await everything(id)).toEqual(before);
  });

  // F-T-052-1322: the era row first. A step that waits for it holds no pair key yet, as a consent write does not.
  it("holds no pair key while it waits for the era row", async () => {
    const { id } = await endedPair();
    let held: unknown[] = [];
    const done = await people.whileHeld((db) => db.query("SELECT 1 FROM consent_era FOR UPDATE"), () => step(id), async () => {
      held = await sql(`SELECT (SELECT count(*)::int FROM pg_locks l WHERE l.pid = a.pid AND l.locktype = 'advisory') AS keys
        FROM pg_stat_activity a WHERE a.application_name = current_schema() AND cardinality(pg_blocking_pids(a.pid)) > 0`);
    });
    expect(held).toEqual([{ keys: 0 }]);
    expect(done.status).toBe("deleted_batch");
  });

  it("is due only when the pair ended for good, by the line and by the database's clock", async () => {
    const staff = { pool: suite.pool, delivery: new Delivery(undefined) };
    const remove = async (who: Person) => expect((await people.send("DELETE", "/v1/account", who)).statusCode).toBe(200);
    const bar = async (who: Person) => expect((await suspend(staff, "s1", who.accountId,
      { reason: "rules", until: new Date(Date.now() + 86_400_000) })).answer).toBe("done");
    type Made = Awaited<ReturnType<typeof pair>>;
    const blocked = (hours: number) => async ({ a, b, id }: Made) => {
      expect((await people.block(a, b)).statusCode).toBe(204);
      await end(id, hours);
    };
    const cases: [string, "erased" | "not_due", (made: Made) => Promise<unknown>][] = [
      ["a block, 47 hours", "not_due", blocked(47)],
      ["a block, 49 hours", "erased", blocked(49)],
      ["47 hours with a line moved by a wrong clock", "not_due", async (made) => { await blocked(47)(made); await lineNow("1 year"); }],
      ["49 hours with a line that stood still", "not_due", async (made) => { await blocked(49)(made); await lineNow("-50 hours"); }],
      ["a suspension only", "not_due", async ({ b }) => {
        await bar(b);
        await sql("ALTER TABLE accounts DISABLE TRIGGER accounts_set_barred_at");
        await sql("UPDATE accounts SET barred_at = clock_timestamp() - interval '50 hours' WHERE id = $1", [b.accountId]);
        await sql("ALTER TABLE accounts ENABLE TRIGGER accounts_set_barred_at");
        await lineNow();
      }],
      ["a deletion while suspended", "erased", async ({ b }) => { await bar(b); await remove(b); await age(b); await lineNow(); }],
      ["both people deleted", "erased", async ({ a, b }) => {
        for (const who of [a, b]) { await remove(who); await age(who); }
        await lineNow();
      }],
    ];
    for (const [name, status, ending] of cases) {
      await lineNow(); // the case before may have left the line ahead, where no request can be accepted (S3)
      const made = await pair();
      await fill(made.id, made.keys);
      await ending(made);
      const before = await everything(made.id);
      expect((await drain(made.id)).at(-1)![0], name).toBe(status);
      if (status === "not_due") expect(await everything(made.id), name).toEqual(before);
      else expect([await counts(made.id), await work(made.id)], name).toEqual([NONE, false]);
    }
  });

  it("keeps another pair of the same person to the byte, and needs the pair key and the served era", async () => {
    const { a, id, keys } = await endedPair();
    const other = await pair(a);
    await fill(other.id, other.keys);
    const [kept, before] = [await everything(other.id), await everything(id)];
    await transact(suite.pool, async (db) => {
      await lockPairKeys(db, keys, "shared");
      const started = performance.now();
      await expect(step(id)).rejects.toThrow(/lock timeout/i);
      expect(performance.now() - started).toBeLessThan(CONSENT_ERASE_BUDGET_MS);
    });
    await expect(eraseConsentStep(suite.pool, id, 2)).rejects.toMatchObject({ status: 503 });
    expect(await everything(id)).toEqual(before);
    await Promise.all([drain(id), drain(id)]);
    expect(await counts(id)).toEqual(NONE);
    expect(await everything(other.id)).toEqual(kept);
    expect(await step("fshp_unknown")).toEqual({ status: "nothing_left", deleted: 0 });
  });

  // The second session waits for the first, and the first waits for the holder.
  const chained = async (holder: number, first: number, second: number) => (await sql(`SELECT 1
    WHERE $1 = ANY(pg_blocking_pids($2)) AND $2 = ANY(pg_blocking_pids($3))`, [holder, first, second])).length;
  // `first` stops at what `hold` takes, keeping its own locks; `second` then waits for `first`; then the hold goes.
  async function inOrder<A, B>(hold: string, values: unknown[], first: () => Promise<A>, second: () => Promise<B>): Promise<[A, B]> {
    let two: Promise<B> | undefined;
    let holder = 0;
    const one = await people.whileHeld(async (db) => {
      holder = (await db.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      await db.query(hold, values);
    }, first, async () => {
      const waiting = await sql<{ pid: number }>(`SELECT pid FROM pg_stat_activity
        WHERE application_name = $1 AND $2 = ANY(pg_blocking_pids(pid))`, [suite.redisPrefix, holder]);
      expect(waiting).toHaveLength(1);
      const checkouts = vi.spyOn(suite.pool, "connect");
      two = second();
      await expect.poll(async () => {
        const checkout: unknown = checkouts.mock.results.findLast(({ value }: { value: unknown }) => value instanceof Promise)?.value;
        const client = await (checkout as Promise<PoolClient & { processID: number }> | undefined);
        return chained(holder, waiting[0]!.pid, client?.processID ?? 0);
      }, { interval: 5 }).toBeGreaterThan(0).finally(() => { checkouts.mockRestore(); });
    });
    return [one, await two!];
  }
  const friendshipRow = "SELECT 1 FROM friendships WHERE id = $1 FOR UPDATE";
  const noticeRow = "SELECT 1 FROM pair_notice WHERE friendship_id = $1 FOR UPDATE";
  const gone = async (id: string) => {
    await drain(id);
    expect([await counts(id), await work(id)]).toEqual([NONE, false]);
  };

  it("goes before or after a second block and a notice job without a deadlock, and nothing comes back", async () => {
    const services = { pool: suite.pool, config: suite.config, delivery: new Delivery(undefined) } as Services;
    for (const stepFirst of [true, false]) {
      const { a, b, id } = await pair();
      expect((await people.block(a, b)).statusCode).toBe(204);
      await end(id);
      const block = () => people.block(b, a);
      const [, reply] = stepFirst ? await inOrder(friendshipRow, [id], () => step(id), block)
        : (await inOrder("LOCK TABLE blocks IN EXCLUSIVE MODE", [], block, () => step(id))).reverse();
      expect(reply).toMatchObject({ statusCode: 204 });
      await gone(id);
      const next = await endedPair();
      const job = () => runNoticeJob(services, next.id);
      if (stepFirst) await inOrder(friendshipRow, [next.id], () => drain(next.id), job);
      else await inOrder("LOCK TABLE blocks IN ACCESS EXCLUSIVE MODE", [], job, () => drain(next.id));
      await gone(next.id);
      await job();
      expect(await work(next.id)).toBe(false);
    }
  });

  const v3 = (who: Person, id: string) => app.inject({ method: "PUT", url: `/v3/friendships/${id}/call-consent`,
    headers: { authorization: `Bearer ${who.sessionToken}` },
    payload: { friendshipId: id, enabled: true, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: 1 } });

  it("erases what a v3 write under way stores, and refuses one that comes later", async () => {
    const { a, id } = await pair();
    const [reply, first] = await inOrder("SELECT 1 FROM consent_owners WHERE friendship_id = $1 FOR UPDATE", [id],
      async () => await v3(a, id), async () => { await end(id); return step(id); });
    // The write finds the pair ended, so it refuses the toggle, and still stores its writer and operation.
    expect([reply.json().reason, first]).toEqual(["warmup", { status: "deleted_batch", deleted: 1 }]);
    await gone(id);
    expect((await v3(a, id)).statusCode).toBe(404);
    expect(await work(id)).toBe(false);
  });

  it("goes before or after a raise of the era, and a raise moves only what is not erased", async () => {
    const generations = async (id: string) => (await sql<{ g: string }>(`SELECT concat_ws(',', consent_generation_a,
      consent_generation_b, (SELECT string_agg(generation::text, ',') FROM consent_owners WHERE friendship_id = $1)) AS g
      FROM friendships WHERE id = $1`, [id]))[0]!.g;
    const living = await pair(), ended = await endedPair(47);
    await fill(living.id, living.keys);
    const erased: string[] = [];
    for (const stepFirst of [true, false]) {
      const { id } = await endedPair();
      const raise = async () => enforceEraBarrier(suite.pool, await era() + 1);
      const next = async () => eraseConsentStep(suite.pool, id, await era() + 1);
      if (stepFirst) await inOrder(noticeRow, [id], () => drain(id), raise);
      else await inOrder("LOCK TABLE consent_ops IN SHARE MODE", [], raise, next);
      await gone(id);
      erased.push(id);
    }
    // The second raise came after the first pair's step, and no step has run for that pair since.
    expect([await generations(erased[0]!), await work(erased[0]!)]).toEqual(["0,0", false]);
    expect(await generations(living.id)).toBe("5,6,6,6");
    expect(await generations(ended.id)).toBe("5,6,6,6");
  });

  it("lists what the map gives to it, and sees each leftover as work", async () => {
    const tables = Object.entries(eraseMap).filter(([, table]) => table.emptiedBy === "consent").map(([name]) => name);
    expect([...consentEraseList.tables].sort()).toEqual(tables.sort());
    const mapped = (disposition: string) => Object.entries(eraseMap).flatMap(([name, table]) => table.columns
      .filter((group) => group[4] === "consent" && group[1] === disposition)
      .flatMap((group) => group[0].map((column) => `${name}.${column}`))).sort();
    expect(consentEraseList.emptied.map((c) => `friendships.${c}`).sort()).toEqual(mapped("emptied"));
    expect(consentEraseList.zeroed.map((c) => `friendships.${c}`).sort()).toEqual(mapped("reset"));
    const { a, id } = await endedPair();
    await gone(id);
    const owners = "INSERT INTO consent_owners (friendship_id, account_id) VALUES ($1, $2)";
    const writers = "INSERT INTO consent_writers (friendship_id, account_id, writer) VALUES ($1, $2, md5($2)::uuid)";
    const set = (values: string) => [`UPDATE friendships SET ${values} WHERE id = $1 AND $2 <> ''`];
    const leftovers = [[owners], [owners, writers],
      [owners, writers, "INSERT INTO consent_ops VALUES ($1, $2, md5($2)::uuid, md5($1)::uuid)"],
      ["INSERT INTO consents VALUES ($1, $2)"], ["INSERT INTO pair_notice (friendship_id) SELECT $1 WHERE $2 <> ''"],
      set("warmed_up_at = since"), set("consent_confirmed_revision_a = 1, consent_confirmed_value_a = 0"),
      set("consent_confirmed_revision_b = 1, consent_confirmed_value_b = 0"),
      ...consentEraseList.zeroed.map((column) => set(`${column} = 1`))];
    for (const inserts of leftovers) {
      for (const insert of inserts) await sql(insert, [id, a.accountId]);
      expect(await work(id), inserts.at(-1)).toBe(true);
      await gone(id);
    }
  });

  it("changes no answer to the other person, and none to staff", async () => {
    for (const how of ["a block", "a deletion"]) {
      const { a, b, id } = await pair();
      await fill(id, [a.accountId, b.accountId]);
      const call = (await people.send("POST", "/v1/calls", a, { friendshipId: id })).json<{ id: string }>().id;
      expect((await people.action(b, call, "decline")).statusCode).toBe(200);
      const [{ id: messageId }] = await sql<{ id: string }>("SELECT id FROM messages WHERE sender = $1", [a.accountId]) as [{ id: string }];
      const report = (context: "chat" | "call") => people.send("POST", "/v1/reports", b, { targetAccountId: a.accountId,
        context, category: "other", ...(context === "chat" ? { messageId } : { callId: call }) });
      expect((await report("chat")).statusCode).toBe(204);
      const [{ id: reportId }] = await sql<{ id: string }>("SELECT id FROM reports WHERE reporter = $1", [b.accountId]) as [{ id: string }];
      if (how === "a block") expect((await people.block(a, b)).statusCode).toBe(204);
      else expect((await people.send("DELETE", "/v1/account", a)).statusCode).toBe(200);
      await sql("UPDATE friendships SET removed_at = removed_at - interval '49 hours' WHERE id = $1", [id]);
      await age(a);
      await lineNow();
      const headers = { authorization: `Bearer ${b.sessionToken}`, "consent-writer": randomUUID() };
      const send = async (method: HTTPMethods, url: string, payload?: object) => {
        const reply = await app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
        return `${method} ${url} ${reply.statusCode} ${reply.body}`;
      };
      const consent = (version: string) => `/${version}/friendships/${id}/call-consent`;
      const receipt = `cr1_${"a".repeat(341)}A`, on = { friendshipId: id, enabled: true };
      const answers = async () => [
        await send("GET", `/v1/friendships/${id}/messages`), await send("GET", "/v1/friendships"),
        await send("GET", consent("v1")), await send("PUT", consent("v1"), on),
        await send("GET", consent("v2")), await send("PUT", consent("v2"), on),
        await send("POST", `${consent("v2")}/confirm`, { receipt }),
        // Two at once: the third would be turned away by the per-account admission of v3 during the 2 s reply hold.
        ...await Promise.all([send("GET", consent("v3")), send("POST", `${consent("v3")}/confirm`, { receipt })]),
        await v3(b, id).then((reply) => `${reply.statusCode} ${reply.body}`),
        await send("POST", "/v1/calls", { friendshipId: id }), await send("GET", `/v1/calls/${call}`),
        await send("POST", `/v1/calls/${call}/token`), (await report("chat")).statusCode, (await report("call")).statusCode,
        await transact(suite.pool, (db) => friendshipOf(db, [a.accountId], [b.accountId], [a.accountId, b.accountId])),
        await readReport(suite.pool, { staff: "s1" }, reportId, { confirmed: true, logOpen: false }),
      ];
      const before = await answers();
      expect(before.at(-2), how).toMatchObject({ closed: how === "a deletion" });
      expect(before.at(-1), how).toMatchObject({ answer: "shown" });
      await gone(id);
      expect(await answers(), how).toEqual(before);
    }
  });

  it("leaves no part of the last group behind when the line passes the pair in the middle of a call", async () => {
    const { id } = await pair();
    await end(id);
    await lineNow("-50 hours");
    await sql(`CREATE FUNCTION move_line() RETURNS trigger LANGUAGE plpgsql AS
      'BEGIN UPDATE erase_line SET line = clock_timestamp(); RETURN NULL; END'`);
    await sql("CREATE TRIGGER move_line BEFORE DELETE ON consent_owners FOR EACH STATEMENT EXECUTE FUNCTION move_line()");
    const before = await everything(id);
    expect((await step(id)).status).toBe("not_due");
    expect(await everything(id)).toEqual(before);
  });

  it.each([
    ["DELETE FROM consent_owners"], ["DELETE FROM consents"], ["DELETE FROM pair_notice"], ["SELECT 1 WHERE EXISTS"],
    ["SELECT 1 WHERE EXISTS", 1], ["DELETE FROM consent_ops", 0],
  ])("rolls back when the clock retreats after %s (operations per side: %s)", async (marker, ops?: number) => {
    const { id, b, keys } = await pair();
    if (ops !== undefined) await fill(id, keys, 2, ops);
    expect((await people.send("DELETE", "/v1/account", b)).statusCode).toBe(200);
    await age(b);
    await lineNow("-48 hours");
    const before = await everything(id);
    await sql(`CREATE FUNCTION statement_timestamp() RETURNS timestamptz LANGUAGE sql STABLE AS
      $$ SELECT pg_catalog.statement_timestamp() + COALESCE(NULLIF(current_setting('test.clock_delta', true), ''), '0')::interval $$`);
    let moved = false;
    const pool = { connect: async () => {
      const client = await suite.pool.connect();
      return Object.assign(Object.create(null) as PoolClient, {
        release: client.release.bind(client),
        query: async (text: string, values?: unknown[]) => {
          const result = await client.query(text, values);
          if (text === "BEGIN")
            await client.query("SELECT set_config('search_path', quote_ident(current_schema()) || ',pg_catalog', true)");
          if (!moved && text.includes(marker)) {
            await client.query("SET LOCAL test.clock_delta = '-2 hours'");
            moved = (await client.query<{ moved: boolean }>(`SELECT statement_timestamp() -
              pg_catalog.statement_timestamp() = interval '-2 hours' AS moved`)).rows[0]!.moved;
          }
          return result;
        },
      });
    } } as Pool;
    const result = await eraseConsentStep(pool, id, await era());
    expect({ moved, result, rows: await everything(id) })
      .toEqual({ moved: true, result: { status: "not_due", deleted: 0 }, rows: before });
    await gone(id);
  });

  it("accepts t as the outer friendship alias", async () => {
    const { id } = await endedPair();
    const result = await sql(`SELECT ${consentEraseWorkSql("t")} AS work FROM friendships t WHERE t.id = $1`, [id])
      .catch((error: unknown) => error);
    expect(result).toEqual([{ work: true }]);
  });

  it("ignores an unrelated lock chain", async () => {
    const other = await isolatedDatabase();
    let first: Promise<unknown> | undefined, second: Promise<unknown> | undefined;
    const [holder, one, two] = await Promise.all([other.pool.connect(), other.pool.connect(), other.pool.connect()]);
    const lock = "LOCK TABLE pair_notice IN ACCESS EXCLUSIVE MODE";
    const waiting = async () => (await sql(`SELECT 1 FROM pg_stat_activity
      WHERE application_name = $1 AND cardinality(pg_blocking_pids(pid)) > 0`, [other.redisPrefix])).length;
    try {
      await Promise.all([holder, one, two].map((client) => client.query("BEGIN")));
      await holder.query(lock);
      first = one.query(lock);
      await expect.poll(waiting).toBe(1);
      second = two.query(lock);
      await expect.poll(waiting).toBe(2);
      expect(await chained(0, 0, 0)).toBe(0);
    } finally {
      await holder.query("ROLLBACK"); await first;
      await one.query("ROLLBACK"); await second; await two.query("ROLLBACK");
      for (const client of [holder, one, two]) client.release();
      await other.close();
    }
  });

  it("has the loop of the mode `all` as its only caller in src/", async () => {
    const root = new URL("../../", import.meta.url);
    const files = (await readdir(root, { recursive: true })).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"));
    const naming = async (pattern: RegExp) => (await Promise.all(files.map(async (file) =>
      pattern.test(await readFile(new URL(file, root), "utf8")) ? [file] : []))).flat();
    expect((await naming(/\beraseConsentStep\b/)).sort())
      .toEqual(["safety/erase/all-queues.ts", "safety/erase/consent-step.ts"]);
    // T-052 S6a1 asks the step's work inside its own statement, and calls nothing; so does `erase check | dry-run`.
    expect((await naming(/consent-step\.js/)).sort())
      .toEqual(["safety/erase/all-queues.ts", "safety/erase/last-step.ts", "safety/erase/report.ts"]);
  });
});
