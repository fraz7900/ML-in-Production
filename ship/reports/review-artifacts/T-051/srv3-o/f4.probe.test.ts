// F4 at bd2a4761: what must never happen (point 2) and the loop (point 3). Real locks, real HTTP answers.
import { createHash, randomUUID } from "node:crypto";

import { INVITATION_HEADER } from "@yaarian/shared";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "@src/app.js";
import { createInvitation, deleteExpiredInvitations } from "@src/auth/invitations.js";
import { cleanExpiredErasureHashes, runSmallCleanOnce, SMALL_CLEAN_FIRST_DELAY_MS, SMALL_CLEAN_INTERVAL_MS, startSmallClean } from "@src/auth/small-clean.js";
import { RateLimiter } from "@src/limits.js";
import { createLogging } from "@src/logging.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const hashOf = (code: string) => createHash("sha256").update(code).digest("hex");
const say = (...what: unknown[]) => console.log("F4", ...what);
const timed = async <T>(work: Promise<T>) => {
  const from = performance.now();
  const value = await work.catch((error: Error) => `threw ${error.message}` as const);
  return { value, ms: Math.round(performance.now() - from) };
};

describe("F4", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let gated: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let n = 0;
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    gated = buildApp({ config: { ...suite.config, INVITATION_REQUIRED: true }, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, suite.pool);
  });
  afterAll(async () => { await app.close(); await gated.close(); await suite.close(); });

  const remove = (by: Awaited<ReturnType<typeof people.person>>) => people.send("DELETE", "/v1/account", by);
  const register = (code: string) => gated.inject({ method: "POST", url: "/v1/accounts", headers: { [INVITATION_HEADER]: code },
    payload: { installId: randomUUID(), handle: `code_${"abcdefghijklmnopqrstuvwxyz"[n++]}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
  const setKept = (id: string, sql: string) => suite.pool.query(`UPDATE account_erasures SET sign_in_kept_until = clock_timestamp() + interval '${sql}' WHERE account_id = $1`, [id]);
  const setEnd = (code: string, sql: string) => suite.pool.query(`UPDATE invitations SET expires_at = clock_timestamp() + interval '${sql}', created_at = clock_timestamp() - interval '90 days' WHERE code_hash = $1`, [hashOf(code)]);
  const has = async (code: string) => (await suite.pool.query("SELECT 1 FROM invitations WHERE code_hash = $1", [hashOf(code)])).rowCount === 1;
  const held = async (work: (db: PoolClient) => Promise<unknown>) => {
    const client = await suite.pool.connect();
    await client.query("BEGIN");
    await work(client);
    return async (how: "COMMIT" | "ROLLBACK") => { await client.query(how); client.release(); };
  };
  // A pool whose transactions stop before their COMMIT until they are let go: a cleaning in the middle.
  const halting = () => {
    let go!: () => void;
    let there!: () => void;
    const letGo = new Promise<void>((resolve) => { go = resolve; });
    const reached = new Promise<void>((resolve) => { there = resolve; });
    const pool = { connect: async () => {
      const client = await suite.pool.connect();
      const query = client.query.bind(client) as (...a: unknown[]) => Promise<unknown>;
      const wrapped = Object.create(client) as PoolClient;
      wrapped.query = (async (request: string | { text: string }, values?: unknown[]) => {
        if ((typeof request === "string" ? request : request.text) === "COMMIT") { there(); await letGo; }
        return values ? query(request, values) : query(request);
      }) as unknown as typeof wrapped.query;
      wrapped.release = (error?: Error | boolean) => client.release(error);
      return wrapped;
    } } as unknown as Pool;
    return { pool, go, reached };
  };

  it("the promise of the deletion holds to the moment, by the clock of the database, while cleaning without a pause", async () => {
    const d = await people.person();
    const first = await remove(d);
    expect(first.statusCode).toBe(200);
    const { rows: [made] } = await suite.pool.query("SELECT extract(epoch FROM sign_in_kept_until - asked_at)::int AS s FROM account_erasures WHERE account_id = $1", [d.accountId]);
    await setKept(d.accountId, "1500 milliseconds");
    const { rows: [end] } = await suite.pool.query<{ e: number }>("SELECT extract(epoch FROM sign_in_kept_until)::float8 * 1000 AS e FROM account_erasures WHERE account_id = $1", [d.accountId]);
    const now = async () => (await suite.pool.query<{ e: number }>("SELECT extract(epoch FROM clock_timestamp())::float8 * 1000 AS e")).rows[0]!.e;
    let cleaning = true;
    let cleanedAt: number | undefined;
    const cleaner = (async () => { while (cleaning) { if (await cleanExpiredErasureHashes(suite.pool)) cleanedAt ??= await now(); } })();
    let last200 = 0; let first401 = 0; let asked = 0; let wrong = 0;
    for (let at = await now(); at < end!.e + 400; at = await now()) {
      const reply = await remove(d);
      const after = await now();
      asked++;
      if (reply.statusCode === 200) { last200 = after; if (reply.body !== first.body || at > end!.e) wrong++; }
      else { first401 ||= at; if (reply.statusCode !== 401 || after < end!.e) wrong++; }
    }
    cleaning = false;
    await cleaner;
    say("boundary", { keptSeconds: made!.s, asked, wrong, last200: Math.round(last200 - end!.e), first401: Math.round(first401 - end!.e), cleaned: Math.round(cleanedAt! - end!.e) });
    expect([made!.s, wrong, cleanedAt! >= end!.e]).toEqual([86_400, 0, true]);
  });

  it("nothing but the two columns and the rows that are due changes, in the whole database", async () => {
    const [due, notYet] = [await people.person(), await people.person()];
    for (const one of [due, notYet]) expect((await remove(one)).statusCode).toBe(200);
    await setKept(due.accountId, "-1 second");
    await setKept(notYet.accountId, "2 seconds");
    const codes = { good: "5 minutes", ended: "-1 second", almost: "-23 hours -59 minutes -58 seconds", gone: "-24 hours", old: "-40 days", linkedGone: "-25 hours", linkedAlmost: "-23 hours" };
    const made: Record<string, string> = {};
    for (const [name, end] of Object.entries(codes)) {
      made[name] = await createInvitation(suite.pool, 3600, name.startsWith("linked") ? due.accountId : undefined);
      await setEnd(made[name]!, end);
    }
    const { rows: tables } = await suite.pool.query<{ t: string }>("SELECT tablename AS t FROM pg_tables WHERE schemaname = current_schema() ORDER BY 1");
    const picture = async () => {
      const all = new Map<string, Record<string, unknown>>();
      for (const { t } of tables) for (const { r } of (await suite.pool.query<{ r: Record<string, unknown> }>(`SELECT to_jsonb(x) AS r FROM "${t}" x`)).rows) {
        all.set(`${t}:${String(r.code_hash ?? r.account_id ?? r.id ?? JSON.stringify(r))}${t === "account_erasures" || t === "invitations" ? "" : JSON.stringify(r)}`, r);
      }
      return all;
    };
    const before = await picture();
    await runSmallCleanOnce(suite.pool, (code) => { throw new Error(code); });
    const after = await picture();
    const gone = [...before.keys()].filter((key) => !after.has(key)).sort();
    const added = [...after.keys()].filter((key) => !before.has(key));
    const changed = [...after].filter(([key, row]) => JSON.stringify(row) !== JSON.stringify(before.get(key))).map(([key, row]) =>
      [key, Object.keys(row).filter((column) => JSON.stringify(row[column]) !== JSON.stringify(before.get(key)?.[column]))]);
    say("picture", { tables: tables.length, rows: before.size, gone: gone.length, added: added.length, changed });
    expect(gone).toEqual([made.gone, made.old, made.linkedGone].map((code) => `invitations:${hashOf(code!)}`).sort());
    expect(added).toEqual([]);
    expect(changed).toEqual([[`account_erasures:${due.accountId}`, ["sign_in_hash", "sign_in_kept_until"]]]);
  });

  it("an expired code has the same answer before and after; a good one works beside the cleaning; a refused registration keeps it", async () => {
    const [ended, old, good, unknown] = [await createInvitation(suite.pool, 3600), await createInvitation(suite.pool, 3600), await createInvitation(suite.pool, 3600), "0123456789ABCDEF"]; // pragma: allowlist secret
    await setEnd(ended, "-1 hour");
    await setEnd(old, "-25 hours");
    const read = async (code: string) => { const r = await register(code); return [r.statusCode, r.body, Object.keys(r.headers).sort().join()]; };
    const [a, b, c] = [await read(ended), await read(old), await read(unknown)];
    expect(await has(old)).toBe(true); // the refusal gave the row back
    await runSmallCleanOnce(suite.pool, (code) => { throw new Error(code); });
    expect([await has(ended), await has(old), await has(good)]).toEqual([true, false, true]);
    const d = await read(old);
    say("expired", a.slice(0, 2), "all the same:", JSON.stringify(a) === JSON.stringify(b) && JSON.stringify(b) === JSON.stringify(c) && JSON.stringify(c) === JSON.stringify(d));
    expect(d).toEqual(a); expect(d).toEqual(b); expect(d).toEqual(c);
    let cleaning = true;
    const cleaner = (async () => { while (cleaning) await runSmallCleanOnce(suite.pool, (code) => { throw new Error(code); }); })();
    const beside = await register(good);
    cleaning = false; await cleaner;
    expect(beside.statusCode).toBe(201);
  });

  it("locks, both orders: who waits, and for how long", async () => {
    const out: Record<string, unknown> = {};
    // 1. Somebody holds the row, the cleaning comes.
    const d = await people.person();
    const first = await remove(d);
    await setKept(d.accountId, "-1 second");
    const code = await createInvitation(suite.pool, 3600);
    await setEnd(code, "-25 hours");
    for (const lock of ["FOR UPDATE", "FOR KEY SHARE"]) {
      const letGo = await held(async (db) => {
        await db.query(`SELECT 1 FROM account_erasures WHERE account_id = $1 ${lock}`, [d.accountId]);
        await db.query(`SELECT 1 FROM invitations WHERE code_hash = $1 ${lock}`, [hashOf(code)]);
      });
      out[`cleaning, rows held ${lock}`] = [await timed(cleanExpiredErasureHashes(suite.pool)), await timed(deleteExpiredInvitations(suite.pool))];
      await letGo("ROLLBACK");
    }
    // 2. The cleaning holds rows and has not committed, the others come. The code is over, the account's row is due.
    const hashes = halting();
    const cleaningHashes = cleanExpiredErasureHashes(hashes.pool);
    await hashes.reached;
    const e = await people.person();
    out["retry of a deletion past its day, beside"] = await timed(remove(d).then((r) => r.statusCode));
    out["another deletion, beside"] = await timed(remove(e).then((r) => r.statusCode));
    out["a registration, beside"] = await timed(people.person().then((p) => typeof p.accountId));
    hashes.go();
    out["hashes emptied"] = await cleaningHashes;
    const codes = halting();
    const cleaningCodes = deleteExpiredInvitations(codes.pool);
    await codes.reached;
    const good = await createInvitation(suite.pool, 3600);
    out["a good code, beside"] = await timed(register(good).then((r) => r.statusCode));
    const waiting = timed(register(code).then((r) => r.statusCode));
    await pause(600);
    codes.go();
    out["the expired code itself, cleaning lets go after 600 ms"] = await waiting;
    out["codes deleted"] = await cleaningCodes;
    // 3. A registration has taken an expired code and not finished; it gives it back; the next pass takes it.
    const again = await createInvitation(suite.pool, 3600);
    await setEnd(again, "-25 hours");
    const giveBack = await held((db) => db.query("DELETE FROM invitations WHERE code_hash = $1", [hashOf(again)]));
    out["code in use"] = [await timed(deleteExpiredInvitations(suite.pool))];
    await giveBack("ROLLBACK");
    out["code given back"] = [await has(again), await deleteExpiredInvitations(suite.pool), await has(again)];
    // 4. The whole table is locked (a migration, a dump with a lock): each step gives up by itself.
    const table = await held((db) => db.query("LOCK account_erasures IN ACCESS EXCLUSIVE MODE"));
    const other = await createInvitation(suite.pool, 3600);
    await setEnd(other, "-25 hours");
    const words: string[] = [];
    out["table locked"] = [await timed(runSmallCleanOnce(suite.pool, (word) => words.push(word))), words, "other step done:", !await has(other)];
    await table("ROLLBACK");
    say("locks", JSON.stringify(out, null, 1));
    expect(first.statusCode).toBe(200);
  });

  it("two servers at once, thousands of rows, a million that are not due", async () => {
    await suite.pool.query("ALTER TABLE account_erasures DROP CONSTRAINT account_erasures_account_id_fkey");
    const fill = (from: number, to: number, end: string) => Promise.all([
      suite.pool.query(`INSERT INTO invitations (code_hash, created_at, expires_at) SELECT encode(sha256(('c' || i)::bytea), 'hex'), clock_timestamp() - interval '90 days', clock_timestamp() + interval '${end}' FROM generate_series(${from}, ${to}) i`),
      suite.pool.query(`INSERT INTO account_erasures SELECT 'x' || i, clock_timestamp(), clock_timestamp(), 'h' || i, clock_timestamp() + interval '${end}' FROM generate_series(${from}, ${to}) i`)]);
    await fill(1, 3_000, "-25 hours");
    await fill(3_001, 203_000, "1 hour");
    const left = async () => (await suite.pool.query("SELECT (SELECT count(*)::int FROM invitations WHERE expires_at < now() - interval '24 hours') AS codes, (SELECT count(*)::int FROM account_erasures WHERE sign_in_kept_until < now()) AS hashes")).rows[0];
    const words: string[] = [];
    const rounds = [];
    for (let i = 0; i < 4; i++) {
      const { ms } = await timed(Promise.all([1, 2].map(() => runSmallCleanOnce(suite.pool, (word) => words.push(word)))));
      rounds.push({ ms, ...await left() });
    }
    say("two servers, 3,000 due among 203,000", JSON.stringify(rounds), "words", words);
    expect(words).toEqual([]);
    expect(rounds.at(-1)).toMatchObject({ codes: 0, hashes: 0 });
  });

  it("a full pool and a database that is gone", async () => {
    const small = createAppPool(suite.config.DATABASE_URL, 1);
    const holder = await small.connect();
    const words: string[] = [];
    const full = await timed(runSmallCleanOnce(small, (word) => words.push(word)));
    holder.release();
    await small.end();
    const away = new Pool({ host: "127.0.0.1", port: 1, connectionTimeoutMillis: 2_500 });
    const gone = await timed(runSmallCleanOnce(away, (word) => words.push(word)));
    const lines: string[] = [];
    const logging = createLogging((line) => lines.push(line));
    for (let i = 0; i < 5; i++) await runSmallCleanOnce(away, logging.warnNotice);
    await away.end();
    say("pool full", full.ms, "gone", gone.ms, words, "log after five passes", lines);
    expect(lines).toEqual(['{"error":"small_clean_failed"}\n']);
  });

  it("the loop: first pass, the next ones after failures, and the stop", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    try {
      let asked = 0;
      const lines: string[] = [];
      const logging = createLogging((line) => lines.push(line));
      const failing = { connect: async () => { asked++; throw new Error("gone"); } } as unknown as Pool;
      const loop = startSmallClean(failing, logging.warnNotice);
      await vi.advanceTimersByTimeAsync(SMALL_CLEAN_FIRST_DELAY_MS - 1);
      const before = asked;
      await vi.advanceTimersByTimeAsync(1);
      const at = [before, asked];
      for (let i = 0; i < 6; i++) { await vi.advanceTimersByTimeAsync(SMALL_CLEAN_INTERVAL_MS); at.push(asked); }
      await loop.close();
      await vi.advanceTimersByTimeAsync(3 * SMALL_CLEAN_INTERVAL_MS);
      say("loop, always failing: steps asked", at, "after the stop", asked, "log lines", lines.length);
      expect(at).toEqual([0, 2, 4, 6, 8, 10, 12, 14]);
      expect(asked).toBe(14);
      // A pass that hangs: no second beside it. A stop in its first step: is the second one still begun?
      let steps = 0;
      const refuse: ((error: Error) => void)[] = [];
      const hanging = { connect: () => { steps++; return new Promise((_, reject) => refuse.push(reject)); } } as unknown as Pool;
      const second = startSmallClean(hanging, logging.warnNotice);
      await vi.advanceTimersByTimeAsync(SMALL_CLEAN_FIRST_DELAY_MS + 3 * SMALL_CLEAN_INTERVAL_MS);
      const alone = steps;
      let closed = false;
      const closing = second.close().then(() => { closed = true; });
      await vi.advanceTimersByTimeAsync(10);
      const waits = !closed;
      refuse[0]!(new Error("over"));
      await vi.advanceTimersByTimeAsync(10);
      const begunAfterStop = steps - alone;
      refuse[1]?.(new Error("over"));
      await closing;
      say("loop, hanging: steps at once", alone, "stop waits", waits, "steps begun after the stop", begunAfterStop);
      expect([alone, waits]).toEqual([1, true]);
      // A stop before the first pass.
      const third = startSmallClean(failing, logging.warnNotice);
      await third.close();
      await vi.advanceTimersByTimeAsync(2 * SMALL_CLEAN_INTERVAL_MS);
      expect(asked).toBe(14);
    } finally { vi.useRealTimers(); }
  });
});
