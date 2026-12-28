// T-052 E2: the one closing, alone, for each caller of its table, and beside a friend request, a block and a ring.
import { randomBytes, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";

import { buildApp } from "../app.js";
import { transactWithin } from "../budget.js";
import { keyHolds, lockAccountForStatus, whileRunning, type AccountKey } from "../db.js";
import { change, Delivery, type Deliver } from "../delivery.js";
import { HttpError } from "../http.js";
import { keyCastViolations, s0Violations } from "../lock-sites.js";
import { idleMedia, tableLock, type ParkTable } from "../pair-lock-harness.js";
import type { Services } from "../services.js";
import { callPeople, type Person } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { closeAccount, endForBarred, type Closing } from "./close-account.js";

const today: Closing = { onlyIf: "not-closed", between: "nothing", heldCall: "skip", mark: "none", erase: "nothing" };
const waiting: Closing = { ...today, heldCall: "wait" };
const limits = "SELECT current_setting('lock_timeout') AS lock, current_setting('statement_timeout') AS statement";

// The one way round the proof is a cast, so the scan sees it, in tests too. The words are put together here.
describe("T-052 E2b: no account key but from db.ts", () => {
  const cast = `as ${"AccountKey"}`;

  // F-T-052-226: only the two owners of transactions say that one is running. Tests may.
  it("keeps the mark of a running transaction to db.ts and budget.ts", () => {
    const use = 'import { whileRunning } from "./db.js";';
    const found = s0Violations(new Map([["db.ts", use], ["budget.ts", use], ["x.test.ts", use], ["auth/x.ts", use]]));
    expect(found.filter((one) => one.rule.startsWith("T-052 the mark")).map((one) => one.file)).toEqual(["auth/x.ts"]);
  });

  it("finds no such cast in any source or test", () => {
    const src = fileURLToPath(new URL("..", import.meta.url));
    const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts"));
    expect(files).toContain("auth/close-account.test.ts");
    expect(keyCastViolations(new Map(files.map((file) => [file, readFileSync(`${src}${file}`, "utf8")])))).toEqual([]);
  });

  it("names each file that has one, but for db.ts", () => {
    const sources = new Map([
      ["auth/x.ts", `const key = {} ${cast};`], ["x.test.ts", `take(made as unknown ${cast});`],
      ["auth/z.ts", `const key = made as import("../db.js").${"AccountKey"};`],
      ["db.ts", `made ${cast}`], ["auth/y.ts", `// never ${cast}`],
      // F-T-052-82: the other ordinary ways to write it.
      ["auth/angle.ts", `const key = <${"AccountKey"}>made;`], ["auth/broken.ts", `const key = made as\n  ${"AccountKey"};`],
      ["auth/renamed.ts", `import type { ${"AccountKey"} as Proof } from "../db.js";`],
      ["auth/named.ts", `type Proof = ${"AccountKey"};`], ["auth/generic.ts", "let kept: Promise<AccountKey>;"],
    ]);
    expect(keyCastViolations(sources).map((found) => found.file))
      .toEqual(["auth/x.ts", "x.test.ts", "auth/z.ts", "auth/angle.ts", "auth/broken.ts", "auth/renamed.ts", "auth/named.ts"]);
    expect(s0Violations(sources).filter((found) => found.rule.startsWith("T-052"))).toHaveLength(7);
  });
});

describe.skipIf(skipDbTests)("T-052 E2: one function closes an account (requires compose)", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let sent: string[] = [];
  let services: Services;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, suite.pool);
    services = { pool: suite.pool, config: suite.config, delivery: {
      event: async (accounts: string[], body: { type: string }) => { sent.push(`${body.type} ${accounts.join()}`); },
      standard: () => undefined, warnEventRefused: () => undefined,
    } } as unknown as Services;
  }, 20_000);
  afterAll(async () => { await app?.close(); await suite?.close(); }, 20_000);

  const close = (db: PoolClient, deliver: Deliver, key: AccountKey, closing: Closing) =>
    closeAccount({ db, deliver, services }, key, closing);
  const keyOf = async (db: PoolClient, id: string) => (await lockAccountForStatus(db, id))!;
  const unsent: Deliver = Object.assign(() => undefined, { required: () => undefined });
  // As a caller does it: the account key, then the closing. `before` runs in the same transaction.
  const closed = (id: string, closing: Closing = today, before: (db: PoolClient) => Promise<unknown> = async () => undefined) =>
    change(suite.pool, async (db, deliver) => {
      const key = await keyOf(db, id);
      await before(db);
      return close(db, deliver, key, closing);
    });
  const account = async (id: string) => (await suite.pool.query(`SELECT status, closed_at, install_hash, line_id,
    suspended_until, status_reason, (SELECT count(*)::int FROM sessions WHERE account_id = $1) AS sessions
    FROM accounts WHERE id = $1`, [id])).rows[0]!;
  // A ringing call of the person, a friend request they received and a talk request they made.
  const busy = async () => {
    const call = await people.friendCall("ringing");
    const [asker, asked] = [await people.person(), await people.person()];
    const request = await people.askFriend(asker, call.caller);
    const talk = `treq_${randomBytes(16).toString("base64url")}`;
    await suite.pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id,
      idempotency_key, created_at, expires_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4, now(),
      now() + interval '4 minutes')`, [talk, call.caller.accountId, asked.accountId, randomUUID()]);
    sent = [];
    return { id: call.caller.accountId, other: call.callee, asker, asked, call: call.id, request: request.id, talk };
  };
  const states = async (of: Awaited<ReturnType<typeof busy>>) => (await suite.pool.query(`SELECT
    (SELECT state FROM calls WHERE id = $1) AS call, (SELECT status FROM friend_requests WHERE id = $2) AS request,
    (SELECT status FROM talk_requests WHERE id = $3) AS talk`, [of.call, of.request, of.talk])).rows[0]!;
  const untouched = { call: "ringing", request: "pending", talk: "pending" };
  const ended = { call: "cancelled", request: "declined", talk: "withdrawn_closed" };
  const holdCall = async (id: string) => {
    const client = await suite.pool.connect();
    await client.query("BEGIN");
    await client.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [id]);
    let held = true;
    const release = async () => { if (held) { held = false; await client.query("COMMIT"); client.release(); } };
    onTestFinished(release);
    return release;
  };
  // The account and its sign-ins, held by another: a check that comes after a statement on them would wait (F-T-052-85).
  const holdRows = async (id: string) => {
    const client = await suite.pool.connect();
    await client.query("BEGIN");
    await client.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [id]);
    await client.query("SELECT 1 FROM sessions WHERE account_id = $1 FOR UPDATE", [id]);
    onTestFinished(async () => { await client.query("ROLLBACK"); client.release(); });
  };
  // A closing that has done all and not committed, while `request` runs into it.
  const whileClosing = async <T>(id: string, request: () => PromiseLike<T>, check: () => Promise<unknown>) => {
    let commit!: () => void;
    let reached!: () => void;
    const gate = new Promise<void>((resolve) => { commit = resolve; });
    const done = new Promise<void>((resolve) => { reached = resolve; });
    const first = change(suite.pool, async (db) => {
      await close(db, unsent, await keyOf(db, id), today);
      reached();
      await gate;
    });
    await Promise.race([done, first]);
    const running = Promise.resolve(request());
    try { await check(); } finally { commit(); }
    await first;
    return running;
  };
  // Somebody waits for the key A(x) of `id` in this mode, as pg_locks shows it.
  const keyWaited = (id: string, mode: "ShareLock" | "ExclusiveLock") => vi.waitFor(async () => expect(
    (await suite.pool.query(`SELECT 1 FROM pg_locks l JOIN accounts a ON a.lock_seq = l.objid::bigint WHERE a.id = $1
      AND l.locktype = 'advisory' AND l.classid = 0 AND l.objsubid = 2
      AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database()) AND l.mode = $2 AND NOT l.granted`,
    [id, mode])).rowCount).toBe(1), { timeout: 4_000 });

  it.each([
    ["registration that replaces", { heldCall: "skip", onlyIf: { activeWithProfileSet: false } }],
    ["recovery by email", { heldCall: "skip", onlyIf: { activeWithProfileSet: false } }],
    // The deletion by the person waits within a budget: delete-account.test.ts.
    ["staff command", { heldCall: "wait", onlyIf: "not-closed" }],
    ["end of a suspension", { heldCall: "skip", onlyIf: "suspension-over" }],
  ] as const)("%s: one act, the account and everything open ends", async (_, row) => {
    const of = await busy();
    // F-T-052-221: that caller closes a suspended account, under its own condition.
    if (row.onlyIf === "suspension-over") await set(of.id, "suspended", "-1 second");
    expect((await account(of.id)).line_id).toBeNull();
    const result = await closed(of.id, { ...today, ...row });
    const stored = await account(of.id);
    expect(stored).toMatchObject({ status: "closed", install_hash: null, line_id: result!.lineId, sessions: 0 });
    expect(stored.closed_at).toBeInstanceOf(Date);
    expect(await states(of)).toEqual(ended);
    // The closed account is told nothing of its requests; a cancelled call is told to both, as a hang-up is.
    expect([...sent].sort()).toEqual([`call.cancelled ${of.id}`, `call.cancelled ${of.other.accountId}`,
      `friend.request.updated ${of.asker.accountId}`, `talk.request.updated ${of.asked.accountId}`].sort());
  });

  it("closes a suspended account with an end and a reason, and only once, also for two at the same time", async () => {
    const { accountId } = await people.person();
    await suite.pool.query(`UPDATE accounts SET status = 'suspended', status_reason = 'spam',
      suspended_until = now() + interval '1 day' WHERE id = $1`, [accountId]);
    expect(await closed(accountId, { ...today, onlyIf: { activeWithProfileSet: false } })).toBeUndefined();
    expect(await account(accountId)).toMatchObject({ status: "suspended", status_reason: "spam" });
    const second = await whileClosing(accountId, () => closed(accountId), async () => {
      await keyWaited(accountId, "ExclusiveLock");
      expect((await account(accountId)).status).toBe("suspended");
    });
    expect(second).toBeUndefined();
    const stored = await account(accountId);
    expect(stored).toMatchObject({ status: "closed", suspended_until: null, status_reason: null });
    expect(await closed(accountId)).toBeUndefined();
    expect((await account(accountId)).closed_at).toEqual(stored.closed_at);
  });

  it("runs `between` with the row closed and nothing ended, and its error goes up and undoes all", async () => {
    const of = await busy();
    const failure = new Error("between");
    let seen: unknown;
    await expect(change(suite.pool, async (db, deliver) => {
      await close(db, deliver, await keyOf(db, of.id), { ...today, between: async (lineId) => {
        seen = (await db.query(`SELECT status, line_id = $2 AS line, (SELECT state FROM calls WHERE id = $3) AS call,
          (SELECT status FROM friend_requests WHERE id = $4) AS request FROM accounts WHERE id = $1`,
        [of.id, lineId, of.call, of.request])).rows[0];
        throw failure;
      } });
    })).rejects.toBe(failure);
    expect(seen).toEqual({ status: "closed", line: true, call: "ringing", request: "pending" });
    expect([(await account(of.id)).status, (await account(of.id)).sessions, await states(of), sent])
      .toEqual(["active", 1, untouched, []]);
  });

  // F-T-052-211: an error marked to commit would leave the row closed and everything else open.
  // F-T-051-346, 347, 402: also one thrown before a promise is returned, and in the closing of a barred account too.
  const marked = () => new HttpError(409, "conflict", true, "talk_insert_met_row");
  const failing = [
    ["its promise fails", async (): Promise<void> => { throw marked(); }],
    ["it throws at once", (): Promise<void> => { throw marked(); }],
  ] as const;
  const closings = [
    ["a closing", (db: PoolClient, deliver: Deliver, key: AccountKey, between: () => Promise<void>) =>
      close(db, deliver, key, { ...today, between })],
    ["a barred account's end", (db: PoolClient, deliver: Deliver, key: AccountKey, between: () => Promise<void>) =>
      endForBarred({ db, deliver, services }, key, { between, heldCall: "skip" })],
  ] as const;
  it("commits nothing when `between` marks its error to commit, however it fails, in either closing", async () => {
    // One account for every case: nothing is stored, so each finds it as the first did.
    const of = await busy();
    for (const [what, run] of closings) {
      // Each with the status its caller meets: `endForBarred` is for a suspended or banned account.
      const status = run === closings[1][1] ? "suspended" : "active";
      await suite.pool.query("UPDATE accounts SET status = $2 WHERE id = $1", [of.id, status]);
      for (const [how, between] of failing) {
        for (const budget of [undefined, 5_000]) {
          const which = `${what}, ${how}, budget ${budget}`;
          await expect(change(suite.pool, async (db, deliver) => { await run(db, deliver, await keyOf(db, of.id), between); }, budget),
            which).rejects.toMatchObject({ status: 409, code: "conflict", commit: false, logCode: "talk_insert_met_row" });
          expect([(await account(of.id)).status, (await account(of.id)).sessions, await states(of), sent], which)
            .toEqual([status, 1, untouched, []]);
        }
      }
    }
  });

  // F-T-052-226: the proof holds under the mark of its own transaction, not under a later one on the same client.
  it("does not revive a key when the client of an ended transaction is marked as running again", async () => {
    const { accountId } = await people.person();
    let kept!: { db: PoolClient; key: AccountKey };
    await change(suite.pool, async (db) => { kept = { db, key: await keyOf(db, accountId) }; });
    expect(await whileRunning(kept.db, async (db) => keyHolds(kept.key, db))).toBe(false);
  });

  it("leaves the old account as it was, and sends nothing, when a replacement meets a taken handle",async () => {
    const of = await busy();
    const taken = await people.person();
    const { handle } = (await suite.pool.query("SELECT handle FROM accounts WHERE id = $1", [taken.accountId])).rows[0]!;
    const replace = await people.closing({ accountId: of.id } as Person, handle);
    const event = vi.spyOn(Delivery.prototype, "event");
    const push = vi.spyOn(Delivery.prototype, "standard");
    onTestFinished(() => { event.mockRestore(); push.mockRestore(); });
    expect((await replace()).statusCode).toBe(409);
    expect(await account(of.id)).toMatchObject({ status: "active", sessions: 1 });
    expect([await states(of), event.mock.calls, push.mock.calls]).toEqual([untouched, [], []]);
  });

  it("skips a call whose row is held, and ends the rest", async () => {
    const of = await busy();
    await holdCall(of.call);
    expect(await closed(of.id)).toBeDefined();
    expect(await states(of)).toEqual({ ...ended, call: "ringing" });
  });

  it("waits for a held call, ends it, and puts the limits back as they were", async () => {
    const of = await busy();
    const release = await holdCall(of.call);
    let after: unknown;
    const closing = change(suite.pool, async (db, deliver) => {
      const key = await keyOf(db, of.id);
      await db.query("SET LOCAL lock_timeout = '7s'; SET LOCAL statement_timeout = '9s'");
      await close(db, deliver, key, waiting);
      after = (await db.query(limits)).rows[0];
    });
    await vi.waitFor(async () => expect((await suite.pool.query(
      // Only this suite's own connections (F-T-052-66): the view covers every suite of the shared database.
      `SELECT 1 FROM pg_stat_activity WHERE application_name = current_setting('application_name')
        AND wait_event_type = 'Lock' AND query LIKE '%FROM calls%FOR UPDATE'`)).rowCount).toBe(1));
    expect((await account(of.id)).status).toBe("active");
    await release();
    await closing;
    expect([await states(of), after]).toEqual([ended, { lock: "7s", statement: "9s" }]);
  });

  it.each([
    ["5 s of a longer limit", "SELECT 1", 4_500, 8_000],
    ["no longer than a shorter lock_timeout", "SET LOCAL lock_timeout = '300ms'", 250, 2_000],
    ["no longer than a shorter statement_timeout", "SET LOCAL statement_timeout = '600ms'", 250, 2_000],
    ["5 s where no limit is set", "SET LOCAL lock_timeout = 0; SET LOCAL statement_timeout = 0", 4_500, 8_000],
  ])("waits %s, then answers 503 with nothing stored", async (_, set, least, most) => {
    const of = await busy();
    await holdCall(of.call);
    const started = Date.now();
    await expect(closed(of.id, waiting, (db) => db.query(set))).rejects.toMatchObject({ status: 503 });
    const took = Date.now() - started;
    expect(took).toBeGreaterThan(least);
    expect(took).toBeLessThan(most);
    expect([(await account(of.id)).status, (await account(of.id)).sessions, await states(of), sent])
      .toEqual(["active", 1, untouched, []]);
  });

  // F-T-052-64: whatever is left of the budget, and whether or not there is a call to wait for.
  it.each([20_000, 5_400, 4_000, 600])("refuses at once to wait under a lock budget of %s ms", async (budget) => {
    const { accountId } = await people.person();
    await holdRows(accountId);
    await expect(transactWithin(suite.pool, budget, async (db) => close(db, unsent, await keyOf(db, accountId), waiting)))
      .rejects.toThrow("without a lock budget");
    expect(await account(accountId)).toMatchObject({ status: "active", sessions: 1 });
  });

  // T-052 E4: "within-budget" is the other way round.
  it("refuses at once to close within a budget that is not there", async () => {
    const { accountId } = await people.person();
    await expect(closed(accountId, { ...today, heldCall: "within-budget" })).rejects.toThrow("needs a lock budget");
    expect(await account(accountId)).toMatchObject({ status: "active", sessions: 1 });
  });

  // F-T-052-62. A banned or lifted account, one with no end or a later one, and one closed meanwhile are left alone.
  const over: Closing = { ...today, onlyIf: "suspension-over" };
  const set = (id: string, status: string, until: string | null) => suite.pool.query(
    "UPDATE accounts SET status = $2, suspended_until = now() + $3::interval WHERE id = $1", [id, status, until]);

  it.each([
    ["suspended, its end passed", "suspended", "-1 second", true],
    ["suspended, its end to come", "suspended", "1 day", false],
    ["suspended with no end", "suspended", null, false],
    ["banned", "banned", null, false],
    ["lifted", "active", null, false],
  ])("at the end of a suspension, an account %s", async (_, status, until, closes) => {
    const { accountId } = await people.person();
    await set(accountId, status, until);
    expect(await closed(accountId, over) !== undefined).toBe(closes);
    expect((await account(accountId)).status).toBe(closes ? "closed" : status);
    if (closes) expect(await closed(accountId, over)).toBeUndefined();
  });

  it("judges the end of a suspension by the clock in the closing statement", async () => {
    const { accountId } = await people.person();
    await set(accountId, "suspended", "0.3 seconds");
    expect(await closed(accountId, over, (db) => db.query("SELECT pg_sleep(0.5)"))).toBeDefined();
  });

  it.each([["banned", "banned", null], ["prolonged", "suspended", "1 day"], ["closed", "active", null]])(
    "leaves alone an account that is %s while the closing waits for its row", async (name, status, until) => {
      const { accountId } = await people.person();
      await set(accountId, "suspended", "-1 second");
      const result = await people.whileHeld((db) => db.query(name === "closed"
        ? `UPDATE accounts SET status = 'closed', closed_at = now(), install_hash = NULL, line_id = gen_random_uuid(),
          suspended_until = NULL WHERE id = '${accountId}'`
        : `UPDATE accounts SET status = '${status}', suspended_until = ${until ? "now() + interval '1 day'" : "NULL"}
          WHERE id = '${accountId}'`), () => closed(accountId, over));
      expect(result).toBeUndefined();
    });

  // F-T-052-63: a row type may claim a column that its SELECT lacks.
  it.each([undefined, null])("closes nothing for a profile_set of %s", async (missing) => {
    for (const status of ["active", "suspended", "banned"]) {
      const { accountId } = await people.person();
      await set(accountId, status, null);
      const onlyIf = { activeWithProfileSet: missing as unknown as boolean };
      expect(await closed(accountId, { ...today, onlyIf })).toBeUndefined();
      expect((await account(accountId)).status).toBe(status);
    }
  });

  // F-T-052-65: five promises.
  // A practice call, whose planned end passes during the wait. (A ring is checked against the clock a second time.)
  it("judges a call by the time after its row is held: its planned end ran out, so this is no hang-up", async () => {
    const { callId, caller } = await people.practiceCall().then((made) => ({ callId: made.id, caller: made.caller }));
    await suite.pool.query("UPDATE calls SET planned_end_at = clock_timestamp() + interval '1 second' WHERE id = $1", [callId]);
    const release = await holdCall(callId);
    const closing = closed(caller.accountId, waiting);
    await vi.waitFor(async () => expect((await suite.pool.query(
      "SELECT 1 FROM calls WHERE id = $1 AND planned_end_at < clock_timestamp()", [callId])).rowCount).toBe(1),
    { timeout: 3_000 });
    await release();
    await closing;
    expect((await suite.pool.query("SELECT state, end_kind FROM calls WHERE id = $1", [callId])).rows[0])
      .toEqual({ state: "ended", end_kind: "time_up" });
  });

  it("ends no request or call when no row matches", async () => {
    const of = await busy();
    expect(await closed(of.id, { ...today, onlyIf: { activeWithProfileSet: true } })).toBeUndefined();
    expect([await states(of), sent]).toEqual([untouched, []]);
  });

  it("closes a banned account where any that is not closed is wanted", async () => {
    const { accountId } = await people.person();
    await set(accountId, "banned", null);
    expect(await closed(accountId)).toBeDefined();
    expect((await account(accountId)).status).toBe("closed");
  });

  it("passes on unchanged an error of the wait that is no timeout", async () => {
    const { accountId } = await people.person();
    const failure = Object.assign(new Error("serialization"), { code: "40001" });
    await expect(change(suite.pool, async (db, deliver) => {
      const failing = Object.create(db, { query: { value: (sql: string, args?: unknown[]) =>
        sql.startsWith("SELECT * FROM calls") ? Promise.reject(failure) : db.query(sql, args) } }) as PoolClient;
      return close(failing, deliver, await keyOf(failing, accountId), waiting);
    })).rejects.toBe(failure);
  });

  // F-T-052-61: the proof is for one account and one transaction.
  it("refuses a key that another transaction took, before anything is done", async () => {
    const { accountId } = await people.person();
    const kept = await change(suite.pool, (db) => keyOf(db, accountId));
    await holdRows(accountId);
    await expect(change(suite.pool, (db, deliver) => close(db, deliver, kept, today)))
      .rejects.toThrow("the transaction that took it");
    await expect(change(suite.pool, async (db, deliver) => {
      await keyOf(db, accountId);
      return close(db, deliver, kept, today);
    })).rejects.toThrow("the transaction that took it");
    expect(await account(accountId)).toMatchObject({ status: "active", sessions: 1 });
  });

  // F-T-052-81: the client object lives on after its transaction, and the account key does not.
  const transactions = [
    ["transact", (run: (db: PoolClient) => Promise<void>) => change(suite.pool, run)],
    ["transactWithin", (run: (db: PoolClient) => Promise<void>) => transactWithin(suite.pool, 5_000, run)],
  ] as const;
  // F-T-052-96: an end by an error ends it just as much.
  it.each(transactions.flatMap(([name, under]) => [[name, "commit", under], [name, "error", under]] as const))(
    "refuses a key and client kept past the end of %s by %s, also in a new transaction", async (_, end, under) => {
    const { accountId } = await people.person();
    let kept!: { db: PoolClient; key: AccountKey };
    const ran = under(async (db) => {
      kept = { db, key: await keyOf(db, accountId) };
      if (end === "error") throw new Error("ends it");
    });
    if (end === "error") await expect(ran).rejects.toThrow("ends it"); else await ran;
    for (const begin of ["SELECT 1", "BEGIN"]) {
      await kept.db.query(begin);
      await expect(close(kept.db, unsent, kept.key, today)).rejects.toThrow("the transaction that took it");
      await kept.db.query("ROLLBACK");
    }
  });

  // F-T-052-99: a copy of a client's properties must not keep "a transaction runs" for ever.
  it("does not hold a key on a copy of the client's properties", async () => {
    const { accountId } = await people.person();
    let kept!: { copy: PoolClient; key: AccountKey };
    await change(suite.pool, async (db) => {
      const copy = Object.assign(Object.create(Object.getPrototypeOf(db) as object), db) as PoolClient;
      kept = { copy, key: await keyOf(copy, accountId) };
    });
    expect(keyHolds(kept.key, kept.copy)).toBe(false);
  });

  it("refuses a key of a client that no transaction of the server runs on", async () => {
    const { accountId } = await people.person();
    const client = await suite.pool.connect();
    onTestFinished(() => client.release());
    await expect(close(client, unsent, await keyOf(client, accountId), today)).rejects.toThrow("the transaction that took it");
    expect(await account(accountId)).toMatchObject({ status: "active", sessions: 1 });
  });

  // F-T-052-82: a cast gets past the compiler, however it is written, and not past the running server.
  it("refuses an object made by hand", async () => {
    const { accountId } = await people.person();
    await expect(change(suite.pool, (db, deliver) => close(db, deliver, { accountId, db } as never, today)))
      .rejects.toThrow("the transaction that took it");
    expect(await account(accountId)).toMatchObject({ status: "active", sessions: 1 });
  });

  // F-T-052-84.
  it("refuses to wait on a wrapper round a budgeted client", async () => {
    const { accountId } = await people.person();
    await expect(transactWithin(suite.pool, 5_000, async (db) => {
      const wrapped = Object.create(db) as PoolClient;
      return close(wrapped, unsent, await keyOf(wrapped, accountId), waiting);
    })).rejects.toThrow("without a lock budget");
  });

  it("closes the account of the key and no other", async () => {
    const [a, b] = [await people.person(), await people.person()];
    await change(suite.pool, async (db, deliver) => {
      const key = await keyOf(db, a.accountId);
      expect(key.accountId).toBe(a.accountId);
      // A key cannot be turned toward another account: typecheck is the test of these two lines.
      // @ts-expect-error read only
      const turn = () => { key.accountId = b.accountId; };
      // @ts-expect-error a copy with another id is no key
      const copy: AccountKey = { ...key, accountId: b.accountId };
      expect([turn, copy.accountId]).toHaveLength(2);
      return close(db, deliver, key, today);
    });
    expect((await account(a.accountId)).status).toBe("closed");
    expect(await account(b.accountId)).toMatchObject({ status: "active", sessions: 1 });
  });

  it("gives no key for an account that is not there", async () => {
    expect(await change(suite.pool, (db) => lockAccountForStatus(db, "acct_none"))).toBeUndefined();
  });

  it("asks the compiler for a key: an id is none", () => {
    // Never run: typecheck is the test.
    // @ts-expect-error an id is no proof
    const byId = (db: PoolClient) => close(db, unsent, "acct_some", today);
    expect(byId).toBeTypeOf("function");
  });

  // The act of the other person toward the account that is being closed, and the table its write is parked on.
  const acts = {
    "a friend request": async () => {
      const [target, other] = [await people.person(), await people.person()];
      return { target, table: "friend_requests" as ParkTable, late: 404,
        act: () => people.send("POST", "/v1/friend-requests", other, { to: target.accountId, introPromptId: "new_here" }) };
    },
    "a block": async () => {
      const [target, other] = [await people.person(), await people.person()];
      return { target, table: "blocks" as ParkTable, late: 204, act: () => people.block(other, target) };
    },
    "a ring": async () => {
      const [other, target] = [await people.person(), await people.person()];
      const friendshipId = await people.enabled(other, target);
      return { target, table: "calls" as ParkTable, late: 404,
        act: () => people.send("POST", "/v1/calls", other, { friendshipId }) };
    },
  };
  const open = async (id: string) => (await suite.pool.query(`SELECT
    (SELECT count(*) FROM calls WHERE state IN ('ringing', 'accepted') AND $1 IN (caller, callee))::int AS calls,
    (SELECT count(*) FROM friend_requests WHERE status = 'pending' AND $1 IN (sender, recipient))::int AS requests`,
  [id])).rows[0]!;

  it.each(["a friend request", "a block", "a ring"] as const)("the closing first: %s waits and finds it closed", async (name) => {
    const { target, act, late } = await acts[name]();
    const reply = await whileClosing(target.accountId, act, () => keyWaited(target.accountId, "ShareLock"));
    expect(reply.statusCode, reply.body).toBe(late);
    expect(await open(target.accountId)).toEqual({ calls: 0, requests: 0 });
  });

  it.each(["a friend request", "a block", "a ring"] as const)("%s first: the closing waits and ends what it made", async (name) => {
    const { target, table, act } = await acts[name]();
    let closing: Promise<unknown> = Promise.resolve();
    const reply = await people.whileHeld((db) => db.query(tableLock(table)), act, async () => {
      closing = closed(target.accountId);
      await keyWaited(target.accountId, "ExclusiveLock");
    });
    await closing;
    expect(reply.statusCode, reply.body).toBeLessThan(300);
    expect([(await account(target.accountId)).status, await open(target.accountId)]).toEqual(["closed", { calls: 0, requests: 0 }]);
  });
});
