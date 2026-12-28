// T-052 S6a: the last step of an account's erasing. Rows are made by the real routes and steps. A row is written by SQL
// only where no real step can leave it there: in the tests of what arrives late, and of each column the count asks.
import { randomUUID } from "node:crypto";
import { newOpaqueId } from "@yaarian/shared";
import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../../app.js";
import { createInvitation, deleteExpiredInvitations } from "../../auth/invitations.js";
import { cleanExpiredErasureHashes } from "../../auth/small-clean.js";
import { lockMembership, lockPairKeys, transact } from "../../db.js";
import { Delivery } from "../../delivery.js";
import { RateLimiter } from "../../limits.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { suspend } from "../../staff/decide.js";
import { readReport } from "../../staff/report.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { eraseCallStep } from "./call-step.js";
import { eraseChatStep } from "./chat-step.js";
import { eraseConsentStep } from "./consent-step.js";
import { accountEraseWorkSql, bareEraseWorkSql, eraseBarePairStep, finishAccountStep } from "./last-step.js";
import { eraseMap, type EraseTable } from "./map.js";
import { eraseProfileStep } from "./profile-step.js";

const toAccounts = (entry: EraseTable) => Object.values(entry.foreignKeys ?? {})
  .filter(([link]) => link.endsWith(" → accounts(id)")).map(([link]) => link.split(" ")[0]!);
const COLUMNS = Object.entries(eraseMap).filter(([, entry]) => entry.disposition === "goes")
  .flatMap(([table, entry]) => toAccounts(entry).map((column) => [table, column] as const));

// The "goes" tables that no question of the count reaches: no key to an account, and no sure parent that is reached.
function unreached(map: Record<string, EraseTable>): string[] {
  const goes = Object.entries(map).filter(([, entry]) => entry.disposition === "goes");
  const reached = new Set(goes.filter(([, entry]) => toAccounts(entry).length).map(([table]) => table));
  for (let pass = 0; pass < goes.length; pass++) {
    for (const [table, entry] of goes) {
      const hangs = Object.values(entry.foreignKeys ?? {}).some(([link, , , action]) =>
        action !== "set null" && action !== "set default" && reached.has(/→ (\w+)\(/.exec(link)![1]!));
      if (hangs) reached.add(table);
    }
  }
  return goes.map(([table]) => table).filter((table) => !reached.has(table));
}

describe.skipIf(skipDbTests)("the last step of an erasing (T-052 S6a)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  const appOn = (pool: Pool) => buildApp({ ...suite, pool, media: idleMedia,
    config: { ...suite.config, FRIEND_CALLS_ENABLED: true } });
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    app = appOn(suite.pool);
    people = callPeople(app, suite.pool);
    // No kind of file is allowed yet (T-056 B2 comes first), so the two checks go here for the rows to be written.
    await sql("ALTER TABLE files DROP CONSTRAINT files_kind; ALTER TABLE file_days DROP CONSTRAINT file_days_kind");
    await sql("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");
  });
  afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); vi.restoreAllMocks(); } });

  const sql = async <T = Record<string, unknown>>(text: string, values: unknown[] = []) =>
    (await suite.pool.query(text, values)).rows as T[];
  const two = async () => [await people.person(), await people.person()] as const;
  const bare = (id: string) => eraseBarePairStep(suite.pool, id);
  const finish = (who: Person) => finishAccountStep(suite.pool, who.accountId);
  const rowThere = async (id: string) => (await sql("SELECT 1 FROM friendships WHERE id = $1", [id])).length === 1;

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
  const STEPS = {
    chat: async (id: string) => { while ((await eraseChatStep(suite.pool, id)).status === "deleted_batch"); },
    consent: async (id: string) => {
      const [{ era }] = await sql<{ era: string }>("SELECT era FROM consent_era") as [{ era: string }];
      while ((await eraseConsentStep(suite.pool, id, Number(era))).status === "deleted_batch");
    },
    call: async (id: string) => { while ((await eraseCallStep(suite.pool, id)).status === "deleted_batch"); },
  };
  const pairSteps = async (id: string) => { for (const step of Object.values(STEPS)) await step(id); };
  // S3 (friend requests end after 16 days) is not built yet: this one DELETE stands in for it.
  const requestsGone = (who: Person) => sql("DELETE FROM friend_requests WHERE sender = $1 OR recipient = $1", [who.accountId]);
  const hashesGone = () => cleanExpiredErasureHashes(suite.pool);
  // Every table in which some row holds the account's id.
  async function holding({ accountId }: Person) {
    const found: string[] = [];
    for (const { name } of await sql<{ name: string }>(
      "SELECT tablename AS name FROM pg_tables WHERE schemaname = current_schema() ORDER BY 1")) {
      if ((await sql(`SELECT 1 FROM ${name} t WHERE strpos(t::text, $1) > 0 LIMIT 1`, [accountId])).length) found.push(name);
    }
    return found;
  }

  // A pool whose connections run `around` for each statement.
  type Around = (text: string, run: () => Promise<unknown>, db: PoolClient) => Promise<unknown>;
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

  it("leaves of a deleted account the shell, the receipt, blocks and reports, and of the others all", async () => {
    const [[d, l], [m, n], [x, y]] = [await two(), await two(), await two()];
    const dl = await friends(d, l), lm = await friends(l, m);
    expect((await people.block(d, x)).statusCode).toBe(204);
    expect((await people.block(y, d)).statusCode).toBe(204);
    const [message] = await sql<{ id: string }>("SELECT id FROM messages WHERE sender = $1", [d.accountId]);
    for (const [by, extra] of [[n, { context: "profile" }], [l, { context: "chat", messageId: message!.id }]] as const) {
      const body = { targetAccountId: d.accountId, category: "other", ...extra };
      expect((await people.send("POST", "/v1/reports", by, body)).statusCode).toBe(204);
    }
    const [report] = await sql<{ id: string }>("SELECT id FROM reports WHERE reporter = $1", [n.accountId]);
    const asked = () => readReport(suite.pool, { staff: "s1", account: l.accountId }, report!.id);
    const others = () => Promise.all(["friendships", "messages", "consents", "consent_owners", "pair_notice", "calls"]
      .map((table) => sql(`SELECT t.xmin::text, t::text AS row FROM ${table} t WHERE strpos(t::text, $1) > 0 ORDER BY 2`, [lm])));
    const before = await others();

    await erased(d);
    await pairSteps(dl);
    expect(await finish(d)).toBe("waits");
    expect(await asked()).toEqual({ answer: "you_know_them" });
    expect(await bare(dl)).toBe("deleted");
    expect(await asked()).toEqual({ answer: "cannot_tell" });
    await requestsGone(d);
    expect(await finish(d)).toBe("waits"); // the receipt's sign-in hash alone (F-T-052-941)
    await hashesGone();
    expect(await finish(d)).toBe("erased");
    expect(await holding(d)).toEqual(["account_erasures", "accounts", "blocks", "reports"]);
    expect(await others()).toEqual(before);
    const [stamp] = await sql("SELECT erased_at, profile_erased_at FROM accounts WHERE id = $1", [d.accountId]);
    expect(await finish(d)).toBe("already_done");
    expect(await bare(dl)).toBe("nothing_left");
    expect(await sql("SELECT erased_at, profile_erased_at FROM accounts WHERE id = $1", [d.accountId])).toEqual([stamp]);
  });

  it("never takes the row of two people whose profiles are both there", async () => {
    const [d, l] = await two();
    const id = await friends(d, l);
    expect((await people.block(l, d)).statusCode).toBe(204);
    await sql("UPDATE friendships SET removed_at = removed_at - interval '49 hours' WHERE id = $1", [id]);
    await pairSteps(id);
    expect(await bare(id)).toBe("waits");
    await remove(d); // closed, asked and due, the profile step not yet run
    expect(await bare(id)).toBe("waits");
    await profile(d);
    expect(await bare(id)).toBe("deleted");
  });

  it.each([["chat", false], ["consent", true], ["call", true]] as const)(
    "waits while the %s step is not done", async (skipped, talked) => {
      const [d, l] = await two();
      let id: string;
      if (talked) id = await friends(d, l);
      else {
        const request = await people.askFriend(d, l);
        await people.send("POST", `/v1/friend-requests/${request.id}/actions`, l, { requestId: request.id, action: "accept" });
        [{ id }] = await sql<{ id: string }>("SELECT id FROM friendships WHERE $1 IN (account_a, account_b)",
          [d.accountId]) as [{ id: string }];
      }
      await erased(d);
      for (const [name, step] of Object.entries(STEPS)) if (name !== skipped) await step(id);
      expect(await bare(id)).toBe("waits");
      expect(await rowThere(id)).toBe(true);
      await STEPS[skipped](id);
      expect(await bare(id)).toBe("deleted");
    });

  it.each([
    ["a message", `INSERT INTO messages SELECT 'msg_late', id, account_a, 'x', now() FROM friendships WHERE id = $1`,
      "DELETE FROM messages WHERE friendship_id = $1"],
    ["a warm-up time", "UPDATE friendships SET warmed_up_at = now() WHERE id = $1",
      "UPDATE friendships SET warmed_up_at = NULL WHERE id = $1"],
  ])("waits for %s that arrives just before the row would go", async (_what, arrive, leave) => {
    const [d, l] = await two();
    const id = await friends(d, l);
    await erased(d);
    await pairSteps(id);
    const late = justBefore(/DELETE FROM friendships/, () => sql(arrive, [id]));
    expect(await eraseBarePairStep(late, id)).toBe("waits");
    await sql(leave, [id]);
    expect(await bare(id)).toBe("deleted");
  });

  // Two more people, their friendship and a call of theirs, for rows that name D in one column only.
  let shared: Promise<{ x: Person; y: Person; xy: string; callId: string }> | undefined;
  const bystanders = () => shared ??= (async () => {
    const [x, y] = await two();
    const xy = await friends(x, y);
    const [{ id }] = await sql<{ id: string }>("SELECT id FROM calls WHERE friendship_id = $1", [xy]) as [{ id: string }];
    return { x, y, xy, callId: id };
  })();
  // One row that names `d` in `column`, and no other row that names them.
  async function write(table: string, column: string, d: string) {
    const { x, xy, callId } = await bystanders();
    const pair = column === "caller" || column === "requester" || column === "sender" ? [d, x.accountId] : [x.accountId, d];
    const rows: Record<string, () => Promise<unknown>> = {
      sessions: () => sql("INSERT INTO sessions VALUES ($1, $2, now())", [randomUUID(), d]),
      messages: () => sql("INSERT INTO messages VALUES ($1, $2, $3, 'x', now())", [newOpaqueId("msg"), xy, d]),
      consents: () => sql("INSERT INTO consents VALUES ($1, $2)", [xy, d]),
      consent_owners: () => sql("INSERT INTO consent_owners (friendship_id, account_id) VALUES ($1, $2)", [xy, d]),
      call_participants: () => sql("INSERT INTO call_participants VALUES ($1, $2, $3)", [callId, d, newOpaqueId("cp")]),
      call_attendance: () => sql(`INSERT INTO call_attendance (call_id, account_id, room_sid, participant_sid, joined_at)
        VALUES ($1, $2, 'RM_x', 'PA_x', now())`, [callId, d]),
      calls: () => sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
        VALUES ($1, $2, $3, $4, 'declined', now(), now() + interval '1 minute')`, [newOpaqueId("call"), xy, ...pair]),
      talk_requests: () => sql(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status,
        idempotency_key, created_at, expires_at, closed_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short',
        'declined', $4, now(), now() + interval '1 minute', now())`, [newOpaqueId("treq"), ...pair, randomUUID()]),
      friend_requests: () => sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status,
        created_at, expires_at) VALUES ($1, $2, $3, 'new_here', 'declined', now(), now())`, [newOpaqueId("freq"), ...pair]),
      // The two ids of a friendship stand in byte order, so the other person is one whose id stands on the right side.
      friendships: async () => {
        let other = x.accountId;
        while ((column === "account_a") !== (d < other)) other = (await people.person()).accountId;
        const id = newOpaqueId("fshp");
        await sql("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, now())",
          [id, ...[d, other].sort()]);
        // Its triggers made rows too: without them the friendship row alone names D, and its test can take it away.
        await sql("DELETE FROM consent_owners WHERE friendship_id = $1", [id]);
        await sql("DELETE FROM pair_notice WHERE friendship_id = $1", [id]);
      },
      invitations: async () => {
        await createInvitation(suite.pool, 3600, d);
        await sql("UPDATE invitations SET expires_at = now() - interval '26 hours' WHERE after_account_id = $1", [d]);
      },
      files: () => sql(`WITH f AS (INSERT INTO files (id, owner_id, kind, upload_key, digest, size)
        VALUES ($1, $2, 'x', 'k', 'h', 1) RETURNING id) INSERT INTO file_bytes SELECT id, '\\x00' FROM f`, [randomUUID(), d]),
      file_days: () => sql("INSERT INTO file_days VALUES ($1, 'x', current_date, 1)", [d]),
    };
    expect(rows[table], `Teach this test to write a row of ${table}, which the map marks "goes"`).toBeDefined();
    await rows[table]!();
  }
  // An account for which only the last stamp is left to set.
  async function ready() {
    const d = await people.person();
    await erased(d);
    await hashesGone();
    return d;
  }

  it.each(COLUMNS)("does not finish while %s.%s names the account", async (table, column) => {
    await bystanders();
    const d = await ready();
    await write(table, column, d.accountId);
    expect(await finish(d)).toBe("waits");
    await sql(`DELETE FROM ${table} WHERE ${column} = $1`, [d.accountId]);
    expect(await finish(d)).toBe("erased");
  });

  it("reaches every table that goes, by a key of its own or through one it cannot outlive", async () => {
    const advice = "give the table a key to accounts(id), or a NOT NULL key to a table that goes and is counted";
    expect(unreached(eraseMap), advice).toEqual([]);
    const lost = { disposition: "goes", reason: "x", emptiedBy: "final", columns: [] } as const;
    expect(unreached({ ...eraseMap, lost })).toEqual(["lost"]);
    // Such a key holds only where its columns cannot be empty.
    for (const [table, entry] of Object.entries(eraseMap).filter(([, e]) => e.disposition === "goes" && !toAccounts(e).length)) {
      const columns = Object.values(entry.foreignKeys!).flatMap(([link]) => link.split(" → ")[0]!.split(", "));
      expect(await sql(`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema()
        AND table_name = $1 AND column_name = ANY($2) AND is_nullable = 'YES'`, [table, columns]), advice).toEqual([]);
    }
  });

  it("finishes only an erased profile, past no writer, and asks inside the statement that stamps", async () => {
    const d = await people.person();
    expect(await finish(d)).toBe("not_due");
    await remove(d);
    expect(await finish(d)).toBe("not_due");
    expect(await finishAccountStep(suite.pool, newOpaqueId("acct"))).toBe("not_due");
    await profile(d);
    await hashesGone();
    await transact(suite.pool, async (db) => {
      await lockPairKeys(db, [d.accountId, (await bystanders()).x.accountId], "shared");
      await expect(finish(d)).rejects.toMatchObject({ code: "55P03" });
    });
    await bystanders();
    const late = justBefore(/SET erased_at/, () => write("sessions", "account_id", d.accountId));
    expect(await finishAccountStep(late, d.accountId)).toBe("waits");
  });

  it.each([["still in its time", "1 day", "erased"], ["just ended", "-1 second", "erased"],
    ["ended 26 hours ago", "-26 hours", "waits"]] as const)("a returning person's code %s: %s", async (_, end, result) => {
    const d = await ready();
    await createInvitation(suite.pool, 3600, d.accountId);
    await sql("UPDATE invitations SET expires_at = now() + $2::interval WHERE after_account_id = $1", [d.accountId, end]);
    expect(await finish(d)).toBe(result);
    if (result === "erased") return;
    await deleteExpiredInvitations(suite.pool);
    expect(await finish(d)).toBe("erased");
  });

  it("names the work that is left for the two steps", async () => {
    const [d, l] = await two();
    const id = await friends(d, l);
    const bareWork = async () => (await sql(`SELECT 1 FROM friendships f WHERE id = $1 AND ${bareEraseWorkSql("f")}`, [id])).length;
    const accountWork = async () =>
      (await sql(`SELECT 1 FROM accounts a WHERE id = $1 AND ${accountEraseWorkSql("a")}`, [d.accountId])).length;
    await remove(d);
    expect([await bareWork(), await accountWork()]).toEqual([0, 0]);
    await profile(d);
    expect([await bareWork(), await accountWork()]).toEqual([1, 1]); // also while earlier steps are still to do
    await pairSteps(id);
    await bare(id);
    await requestsGone(d);
    await hashesGone();
    await finish(d);
    expect([await bareWork(), await accountWork()]).toEqual([0, 0]);
  });

  it.each(["closed", "deleted while suspended"])("ends an account that was %s", async (how) => {
    const [d, l] = await two();
    const id = await friends(d, l);
    if (how === "closed") {
      const close = await people.closing(d);
      expect((await close()).statusCode).toBe(201);
      await age(d);
    } else {
      expect((await suspend({ pool: suite.pool, delivery: new Delivery(undefined) }, "s1", d.accountId,
        { reason: "rules", until: new Date(Date.now() + 86_400_000) })).answer).toBe("done");
      await remove(d);
    }
    await profile(d);
    await pairSteps(id);
    expect(await bare(id)).toBe("deleted");
    await requestsGone(d);
    await hashesGone();
    expect(await finish(d)).toBe("erased");
  });

  function later<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => { resolve = done; });
    return { promise, resolve };
  }
  // Holds the first statement that matches `at` until `go`; `held` gives the holding connection's pid.
  function gate(at: RegExp) {
    const [open, held] = [later<void>(), later<number>()];
    let used = false;
    const pool = tapped(async (text, run, db) => {
      const result = await run();
      if (used || !at.test(text)) return result;
      used = true;
      held.resolve((await db.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);
      await open.promise;
      return result;
    });
    return { pool, held: held.promise, go: () => open.resolve() };
  }
  const waitsFor = (pid: number) => expect.poll(async () => (await sql(
    "SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).length, { interval: 5 }).toBe(1);

  // What L can do to the pair meanwhile. Each gives 204, or for the unfriending the number of rows it ended.
  async function act(kind: string, pool: Pool, l: Person, d: Person, id: string): Promise<number | null> {
    // T-027 has a contract for unfriending and no route: this is the block's statement under the block's keys.
    if (kind === "unfriending") {
      return transact(pool, async (db) => {
        await lockMembership(db, l.accountId, d.accountId);
        return (await db.query("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1 AND removed_at IS NULL",
          [id])).rowCount;
      });
    }
    const on = appOn(pool);
    try {
      const [url, payload] = kind === "block" ? ["/v1/blocks", { accountId: d.accountId }]
        : ["/v1/reports", { targetAccountId: d.accountId, context: "profile", category: "other" }];
      return (await on.inject({ method: "POST", url, payload, headers: { authorization: `Bearer ${l.sessionToken}` } }))
        .statusCode;
    } finally {
      await on.close();
    }
  }

  it.each(["block", "report", "unfriending"].flatMap((kind) => [[kind, "action"], [kind, "step"]] as const))(
    "a %s of the other person and the step, the %s holding first", async (kind, first) => {
      const [d, l] = await two();
      const id = await friends(d, l);
      await erased(d);
      await pairSteps(id);
      const holder = gate(first === "step" ? /DELETE FROM friendships/ : /pg_advisory_xact_lock(_shared)?\(\$1, \$2\)/);
      const running = first === "step" ? eraseBarePairStep(holder.pool, id) : act(kind, holder.pool, l, d, id);
      const pid = await holder.held;
      const waiting = first === "step" ? act(kind, suite.pool, l, d, id) : bare(id);
      await waitsFor(pid);
      holder.go();
      const [step, done] = first === "step" ? await Promise.all([running, waiting]) : await Promise.all([waiting, running]);
      expect(step).toBe("deleted");
      // An unfriending that comes after the row is gone finds nothing to end.
      expect(done).toBe(kind !== "unfriending" ? 204 : Number(first === "action"));
      expect(await rowThere(id)).toBe(false);
    });

  it("ends both of a pair, in either order and at once", async () => {
    for (const order of ["first", "second", "at once"]) {
      const [d, e] = await two();
      const id = await friends(d, e);
      for (const who of [d, e]) await erased(who);
      await pairSteps(id);
      await requestsGone(d);
      await hashesGone();
      const both = order === "second" ? [e, d] : [d, e];
      if (order === "at once") {
        expect((await Promise.all([bare(id), bare(id)])).sort()).toEqual(["deleted", "nothing_left"]);
        expect(await Promise.all([finish(d), finish(e)])).toEqual(["erased", "erased"]);
        expect(await finish(d)).toBe("already_done");
      } else {
        for (const who of both) expect(await finish(who)).toBe("waits");
        expect(await bare(id)).toBe("deleted");
        for (const who of both) expect(await finish(who)).toBe("erased");
      }
    }
  });

  it("twice at once: one stamps, the other finds it done", async () => {
    const d = await ready();
    expect((await Promise.all([finish(d), finish(d)])).sort()).toEqual(["already_done", "erased"]);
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

  it("ends right after a stop behind every statement of each step", async () => {
    const [d, l] = await two();
    const id = await friends(d, l);
    await erased(d);
    await pairSteps(id);
    await requestsGone(d);
    await hashesGone();
    const row = await stopped((pool) => eraseBarePairStep(pool, id));
    // The last stop is behind the COMMIT: the run after it finds the work done.
    expect(row.result).toBe("nothing_left");
    const stamp = await stopped((pool) => finishAccountStep(pool, d.accountId));
    expect(stamp.result).toBe("already_done");
    expect(Math.min(row.stops, stamp.stops)).toBeGreaterThan(3);
    expect(await rowThere(id)).toBe(false);
  });
});
