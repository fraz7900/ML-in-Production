// T-053 K2d: what the staff command needs from a decision (F-T-053-238, 240, 242, 256).
import { execFile } from "node:child_process";
import { connect, createServer, type AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../app.js";
import { Delivery } from "../delivery.js";
import { RateLimiter } from "../limits.js";
import { idleMedia } from "../pair-lock-harness.js";
import { callPeople } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { ban, lift, preserve, suspend, type DecisionServices } from "./decide.js";

describe.skipIf(skipDbTests)("decisions for the command (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let outside: Pool;
  let services: DecisionServices;
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
  const RULES = { reason: "rules", until: "until_lifted" } as const;
  const status = async (id: string) => (await sql("SELECT status FROM accounts WHERE id = $1", [id]))[0].status as string;
  const lines = async (id: string) => sql("SELECT action, reason, suspended_until FROM staff_log WHERE account_id = $1 ORDER BY n", [id]);

  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia,
      log: () => undefined });
    await app.ready();
    people = callPeople(app, suite.pool);
    outside = createAppPool(suite.config.DATABASE_URL, 2);
    services = { pool: outside, delivery: new Delivery(undefined) };
  }, 60_000);
  afterAll(async () => {
    await app?.close();
    await outside?.end();
    await suite?.close();
    vi.restoreAllMocks();
  }, 20_000);

  it("answers already for the same suspension again, with nothing stored and no line", async () => {
    const gone = await people.person();
    const until = new Date("2030-01-01T00:00:00Z");
    const give = (reason: "spam" | "rules", end: Date | "until_lifted") =>
      suspend(services, "s1", gone.accountId, { reason, until: end });
    expect([await give("spam", until), await give("spam", until)]).toEqual([{ answer: "done" }, { answer: "already" }]);
    expect(await lines(gone.accountId)).toEqual([{ action: "suspend", reason: "spam", suspended_until: until }]);
    // Another reason or another end is another suspension.
    expect([await give("rules", until), await give("rules", "until_lifted"), await give("rules", "until_lifted")])
      .toEqual([{ answer: "done" }, { answer: "done" }, { answer: "already" }]);
    expect(await ban(services, "s1", gone.accountId, { reason: "harassment" })).toEqual({ answer: "done" });
    expect((await lines(gone.accountId)).at(-1)).toEqual({ action: "ban", reason: "harassment", suspended_until: null });
    expect((await people.send("GET", "/v1/account/status", gone)).json()).toMatchObject({ status: "banned" });
  });

  // F-T-053-301 (1): nothing was written, so a lost COMMIT leaves nothing to be unsure of.
  it("says not_stored, not unsure, when the COMMIT of an answer that wrote nothing fails", async () => {
    const gone = await people.person();
    expect(await ban(services, "s1", gone.accountId, { reason: "rules" })).toEqual({ answer: "done" });
    const own = createAppPool(suite.config.DATABASE_URL, 1);
    let lost = 0;
    const losing = { connect: async () => {
      const client = await own.connect();
      const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
      Object.assign(client, { query: (...args: unknown[]) => {
        if (args[0] !== "COMMIT") return query(...args);
        lost++;
        return query("ROLLBACK").then(() => { throw new Error("lost"); });
      } });
      return client;
    } } as unknown as Pool;
    try {
      expect(await ban({ ...services, pool: losing }, "s1", gone.accountId, { reason: "rules" }))
        .toEqual({ answer: "not_stored" });
      expect(lost).toBe(1);
    } finally {
      await own.end();
    }
  });

  // F-T-053-301 (2): an old suspension has an empty reason, which reads as `rules`.
  it("answers already for a suspension that was stored without a reason", async () => {
    const gone = await people.person();
    const until = new Date("2030-01-01T00:00:00Z");
    await sql("UPDATE accounts SET status = 'suspended', suspended_until = $2, status_reason = NULL WHERE id = $1",
      [gone.accountId, until]);
    expect(await suspend(services, "s1", gone.accountId, { reason: "rules", until })).toEqual({ answer: "already" });
  });

  // F-T-053-301 (3): a command keeps a connection idle while it waits for its user. When that one breaks, only a listener
  // on the pool keeps the process alive.
  it("lives through the loss of an idle connection", async () => {
    const own = createAppPool(suite.config.DATABASE_URL, 1);
    const lost: unknown[] = [];
    const note = (error: unknown) => { lost.push(error); };
    process.on("uncaughtException", note);
    try {
      const pid = (await own.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      await sql("SELECT pg_terminate_backend($1)", [pid]);
      await expect.poll(() => own.totalCount).toBe(0);
      expect(lost).toEqual([]);
    } finally {
      process.off("uncaughtException", note);
      await own.end();
    }
  });

  // A decision has 2 s for all its work. On a busy machine they can be over before the COMMIT is sent: only a try that
  // reached the COMMIT shows what is under test, and the others are tried again. Such a try still has to answer `busy`
  // (the work was not done in time) or `unsure` (the COMMIT was due), never `done`, and to have stored nothing.
  const TRIES = 5;
  async function nothingDone(answer: unknown, accountId: string) {
    expect(["busy", "unsure"]).toContain((answer as { answer: string }).answer);
    expect([await status(accountId), await lines(accountId)]).toEqual(["active", []]);
  }

  it("says unsure when the COMMIT got no answer in time, and not_stored when the work itself failed", async () => {
    // A sequence keeps its step when the transaction is rolled back, so it says whether the COMMIT was reached.
    await sql("CREATE SEQUENCE k2d_reached");
    await sql(`CREATE FUNCTION k2d_slow() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM nextval('k2d_reached'); PERFORM pg_sleep(5); RETURN NULL; END $$`);
    // Deferred: it runs at the COMMIT, after all the work.
    await sql(`CREATE CONSTRAINT TRIGGER k2d_slow AFTER INSERT ON staff_log DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION k2d_slow()`);
    const reached = async () => (await sql("SELECT is_called FROM k2d_reached"))[0].is_called as boolean;
    try {
      let answer;
      for (let tries = 0; tries < TRIES && !(await reached()); tries++) {
        const { accountId } = await people.person();
        answer = await ban(services, "s1", accountId, { reason: "rules" });
        if (!(await reached())) await nothingDone(answer, accountId);
      }
      expect([await reached(), answer]).toEqual([true, { answer: "unsure" }]);
    } finally {
      await sql("DROP TRIGGER k2d_slow ON staff_log");
      await sql("DROP FUNCTION k2d_slow");
      await sql("DROP SEQUENCE k2d_reached");
    }
    // Another person: the first ban may be stored all the same, which is why the word is `unsure`.
    const other = await people.person();
    expect(await ban(services, "SECRET", other.accountId, { reason: "rules" })).toEqual({ answer: "not_stored" });
    expect(await status(other.accountId)).toBe("active");
  });

  it("answers busy while the log is held, and not_found for what cannot be an id", async () => {
    const gone = await people.person();
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE staff_log IN ACCESS EXCLUSIVE MODE");
      expect(await ban(services, "s1", gone.accountId, { reason: "rules" })).toEqual({ answer: "busy" });
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    expect([await status(gone.accountId), await lines(gone.accountId)]).toEqual(["active", []]);
    for (const id of ["acct_\0", "", newOpaqueId("rpt")]) {
      expect([await ban(services, "s1", id, { reason: "rules" }), await lift(services, "s1", id), await preserve(services, "s1", `${id}\0`)])
        .toEqual(Array(3).fill({ answer: "not_found" }));
    }
  });

  it("judges the end by the database's clock, not by the command's", async () => {
    const gone = await people.person();
    const until = new Date(Date.now() - 1_000);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() - 86_400_000 });
    try {
      expect(await suspend(services, "s1", gone.accountId, { reason: "rules", until })).toEqual({ answer: "bad_end" });
    } finally {
      vi.useRealTimers();
    }
  });

  // Each successor's key is held before its replacement is committed, so the decision waits and is overtaken again.
  it("moves along the line three times while the account is replaced under it", async () => {
    const first = (await people.person()).accountId;
    const holder = await suite.pool.connect();
    const key = (how: string, id: string) => holder.query(`SELECT ${how}(0, lock_seq) FROM accounts WHERE id = $1`, [id]);
    const waits = async (id: string) => (await sql(`SELECT 1 FROM pg_locks l JOIN accounts a ON a.lock_seq = l.objid::int
      WHERE a.id = $1 AND l.locktype = 'advisory' AND l.classid = 0 AND NOT l.granted`, [id])).length;
    try {
      await key("pg_advisory_lock", first);
      const decided = suspend(services, "s1", first, RULES);
      let last = first;
      for (let n = 0; n < 3; n++) {
        await expect.poll(() => waits(last), { interval: 5 }).toBe(1);
        const next = newOpaqueId("acct");
        await holder.query("BEGIN");
        await holder.query(`UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(),
          line_id = COALESCE(line_id, gen_random_uuid()), install_hash = NULL, install_id = NULL WHERE id = $1`, [last]);
        const { rows } = await holder.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, line_id)
          SELECT $1, $2, terms_version, true, line_id FROM accounts WHERE id = $3 RETURNING lock_seq`, [next, `moved_${n}_${last.slice(-6)}`, last]);
        await holder.query("SELECT pg_advisory_lock(0, $1)", [rows[0].lock_seq]);
        await holder.query("COMMIT");
        await key("pg_advisory_unlock", last);
        last = next;
      }
      await expect.poll(() => waits(last), { interval: 5 }).toBe(1);
      await key("pg_advisory_unlock", last);
      expect(await decided).toEqual({ answer: "done", successor: last });
    } finally {
      await holder.query("ROLLBACK");
      await holder.query("SELECT pg_advisory_unlock_all()");
      holder.release();
    }
  });

  // The command's connection goes through a proxy that breaks it at the COMMIT, before or after PostgreSQL has it.
  it.each(["before", "after"])("ends a command of its own with a fixed answer when the connection breaks %s the COMMIT", async (when) => {
    const target = new URL(suite.config.DATABASE_URL);
    let commits = 0;
    let finished = Promise.resolve();
    const proxy = createServer((client) => {
      const upstream = connect(Number(target.port || 5432), target.hostname);
      let mute = false;
      let answered = () => {};
      const end = () => { client.destroy(); upstream.destroy(); answered(); };
      // A command that gives up first leaves PostgreSQL to finish the COMMIT that it has.
      const gone = () => { if (!mute) end(); };
      client.on("error", gone).on("close", gone);
      upstream.on("error", end).on("close", end).on("data", (data) => {
        // PostgreSQL's reply to the COMMIT says that it is done: the command does not hear it.
        if (mute) end(); else client.write(data);
      });
      client.on("data", (data) => {
        if (!data.includes("COMMIT")) { upstream.write(data); return; }
        commits++;
        if (when === "before") { end(); return; }
        mute = true;
        finished = new Promise((resolve) => { answered = resolve; });
        upstream.write(data);
      });
    });
    await new Promise<void>((resolve) => { proxy.listen(0, "127.0.0.1", resolve); });
    const url = new URL(target);
    url.hostname = "127.0.0.1";
    url.port = String((proxy.address() as AddressInfo).port);
    let accountId = "";
    try {
      let output;
      for (let tries = 0; tries < TRIES && commits === 0; tries++) {
        accountId = (await people.person()).accountId;
        // A crash rejects here: exit 1 and a stack.
        output = await promisify(execFile)(process.execPath, ["--import", "tsx", "src/staff/test-decide-command.ts", accountId],
          { cwd: fileURLToPath(new URL("../..", import.meta.url)), env: { ...process.env, DECIDE_DATABASE_URL: url.href } });
        expect(output.stderr).toBe("");
        if (commits === 0) await nothingDone(JSON.parse(output.stdout), accountId);
      }
      expect([commits, JSON.parse(output!.stdout).answer]).toEqual([1, "unsure"]);
      await finished;
    } finally {
      proxy.close();
    }
    expect(await status(accountId)).toBe(when === "after" ? "suspended" : "active");
  });
});
