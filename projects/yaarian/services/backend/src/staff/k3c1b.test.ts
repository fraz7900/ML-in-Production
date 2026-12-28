// T-053 K3c1b (F-T-053-531 to 535): a linked code follows the newest account of its line, and a call of an account that
// staff close ends for the other person as after a block. A running app beside a command that has its own pool.
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import type { Pool, PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../app.js";
import { registrar } from "../auth/replace.js";
import { MUST_END_INTERVAL_MS } from "../calls/must-end.js";
import { lockAccountForStatus } from "../db.js";
import { Delivery } from "../delivery.js";
import { RateLimiter } from "../limits.js";
import { idleMedia } from "../pair-lock-harness.js";
import type { Services } from "../services.js";
import { callPeople, type Person } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { closeForPerson, makeInvitation } from "./codes.js";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");

describe.skipIf(skipDbTests)("T-053 K3c1b: linked codes and closing during a call", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let pools: Pool[];
  let services: Services;
  let register: ReturnType<typeof registrar>;
  let joined = 0;
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;

  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    const pool = (max: number) => createAppPool(suite.config.DATABASE_URL, max);
    const [foreground, maintenance, deliveries, preAuth, command] = [pool(10), pool(3), pool(6), pool(3), pool(8)];
    pools = [foreground, maintenance, deliveries, preAuth, command];
    app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, redisPrefix: suite.redisPrefix,
      pools: { foreground, maintenance, delivery: deliveries, preAuth }, media: idleMedia, maintenance: true,
      log: () => undefined });
    await app.ready();
    people = callPeople(app, suite.pool);
    // As the command has it: its own pool, and a delivery that nobody listens to.
    services = { pool: command, delivery: new Delivery(undefined), rooms: { deleteRoom: async () => undefined },
      config: { ...suite.config, INVITATION_REQUIRED: true, CALL_RING_TIMEOUT_SECONDS: 60 } } as unknown as Services;
    register = registrar(services);
  }, 60_000);
  afterAll(async () => {
    await app?.close();
    for (const pool of pools ?? []) if (!pool.ended) await pool.end();
    await suite?.close();
    vi.restoreAllMocks();
  }, 30_000);

  const code = async (after: string) => {
    const made = await makeInvitation(services, "s1", { days: 14, after });
    if (made.answer !== "done") throw new Error(made.answer);
    return made.code;
  };
  const use = (invitation: string, phone: string = randomUUID(), handle = `joined_${++joined}`) =>
    register({ installHash: sha(phone), handle, clientVersion: "1.0.0", termsVersion: "2026-12-16",
      closeAccount: undefined, invitation }, new AbortController().signal);
  const join = async (invitation: string): Promise<Person> => {
    const out = await use(invitation);
    if (out.kind !== "created") throw new Error(out.kind);
    return out.response;
  };
  const closed = async (who: Person) =>
    expect(await closeForPerson(services, "s1", who.accountId)).toEqual({ answer: "done" });
  const blocksOf = async (who: Person) =>
    (await sql("SELECT count(*)::int AS n FROM blocks WHERE blocker = $1 OR target = $1", [who.accountId]))[0].n as number;
  const codes = async () => (await sql("SELECT count(*)::int AS n FROM invitations"))[0].n as number;
  // An account closed, with two codes for it made before anything else happens to its line.
  async function twoCodes() {
    const first = await people.person();
    await closed(first);
    return { first, one: await code(first.accountId), two: await code(first.accountId) };
  }
  // What protects people from the account, and the account from them.
  async function protect(who: Person) {
    const [mine, theirs] = [await people.person(), await people.person()];
    expect((await people.block(who, mine)).statusCode).toBe(204);
    expect((await people.block(theirs, who)).statusCode).toBe(204);
    await sql(`INSERT INTO call_kind_restrictions (account_id, kind, restricted_until)
      VALUES ($1, 'practice', now() + interval '20 days')`, [who.accountId]);
    return mine;
  }

  it("carries the blocks and restrictions of the newest closed account to an older code's account (531)", async () => {
    const { one, two } = await twoCodes();
    const second = await join(one);
    const mine = await protect(second);
    expect((await people.send("DELETE", "/v1/account", second)).statusCode).toBe(200);
    const third = await join(two);
    expect(await blocksOf(third)).toBe(2);
    expect(await sql("SELECT kind FROM call_kind_restrictions WHERE account_id = $1", [third.accountId]))
      .toEqual([{ kind: "practice" }]);
    const asked = await people.send("POST", "/v1/friend-requests", mine, { to: third.accountId, introPromptId: "new_here" });
    expect(asked.statusCode).toBe(404);
  });

  // The key of `holding` is held by another while the code is used; `work` is done under it and committed.
  async function whileHeld(holding: string, invitation: string, work: (db: PoolClient) => Promise<void>) {
    const db = await suite.pool.connect();
    try {
      await db.query("BEGIN");
      await lockAccountForStatus(db, holding);
      const used = use(invitation).then((out) => ({ out }), (error: unknown) => ({ error }));
      await expect.poll(async () => (await sql(`SELECT count(*)::int AS n FROM pg_locks l
        WHERE l.locktype = 'advisory' AND NOT l.granted
          AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
          AND l.classid = 0 AND l.objid = (SELECT lock_seq FROM accounts WHERE id = $1)`, [holding]))[0].n,
      { timeout: 4_000 }).toBeGreaterThan(0);
      await work(db);
      await db.query("COMMIT");
      return await used;
    } finally {
      await db.query("ROLLBACK");
      db.release();
    }
  }
  const close = (db: PoolClient, id: string) => db.query(`UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(),
    install_hash = NULL WHERE id = $1`, [id]);
  const created = (result: object): Person => {
    expect(result).toMatchObject({ out: { kind: "created" } });
    return (result as { out: { response: Person } }).out.response;
  };

  it("waits for the newest account's key, and carries what happened under it (531)", async () => {
    const { one, two } = await twoCodes();
    const second = await join(one);
    const other = await people.person();
    const result = await whileHeld(second.accountId, two, async (db) => {
      await db.query("INSERT INTO blocks VALUES ($1, $2)", [second.accountId, other.accountId]);
      await close(db, second.accountId);
    });
    expect(await blocksOf(created(result))).toBe(1);
  });

  it("begins again when a newer account has come and gone meanwhile (531)", async () => {
    const { one, two } = await twoCodes();
    const second = await join(one);
    const other = await people.person();
    const third = await people.person();
    const result = await whileHeld(second.accountId, two, async (db) => {
      await close(db, second.accountId);
      await db.query(`UPDATE accounts SET line_id = (SELECT line_id FROM accounts WHERE id = $2) WHERE id = $1`,
        [third.accountId, second.accountId]);
      await db.query("INSERT INTO blocks VALUES ($1, $2)", [other.accountId, third.accountId]);
      await close(db, third.accountId);
    });
    expect(await blocksOf(created(result))).toBe(1);
  });

  it.each(["suspended", "banned"])("refuses the code, and keeps it, while the newest account is %s (531)", async (status) => {
    const { one, two } = await twoCodes();
    const second = await join(one);
    await sql("UPDATE accounts SET status = $2 WHERE id = $1", [second.accountId, status]);
    const before = await codes();
    await expect(use(two)).rejects.toMatchObject({ status: 403, code: "invitation_required" });
    expect(await codes()).toBe(before);
  });

  it("says barred when the newest account of the line is, whichever account is named (534)", async () => {
    const { first, one } = await twoCodes();
    const second = await join(one);
    for (const status of ["suspended", "banned"]) {
      await sql("UPDATE accounts SET status = $2 WHERE id = $1", [second.accountId, status]);
      for (const after of [first.accountId, second.accountId]) {
        expect(await makeInvitation(services, "s1", { days: 14, after })).toEqual({ answer: "barred" });
      }
    }
    await sql("UPDATE accounts SET status = 'active' WHERE id = $1", [second.accountId]);
    expect(await makeInvitation(services, "s1", { days: 14, after: first.accountId })).toEqual({ answer: "still_living" });
  });

  it("lets one phone join with two codes at the same moment (535 a)", async () => {
    const { first, one, two } = await twoCodes();
    const phone = randomUUID();
    const db = await suite.pool.connect();
    let results: PromiseSettledResult<unknown>[];
    try {
      await db.query("BEGIN");
      await lockAccountForStatus(db, first.accountId);
      const both = Promise.allSettled([use(one, phone), use(two, phone)]);
      await expect.poll(async () => (await sql(`SELECT count(*)::int AS n FROM pg_locks l
        WHERE l.locktype = 'advisory' AND NOT l.granted
          AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
          AND l.classid = 0 AND l.objid = (SELECT lock_seq FROM accounts WHERE id = $1)`, [first.accountId]))[0].n,
      { timeout: 4_000 }).toBe(2);
      await db.query("COMMIT");
      results = await both;
    } finally {
      await db.query("ROLLBACK");
      db.release();
    }
    expect(results).toMatchObject([{ value: { kind: "created" } }, { value: { kind: "created" } }]);
  });

  // An account of the line appears between the look and the insert, as no path of the server lets it.
  it("answers 403, not a taken handle, when the line already has its living account (535 b)", async () => {
    const { one } = await twoCodes();
    await sql(`CREATE FUNCTION intrude() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF NEW.handle = 'the_late_one' THEN INSERT INTO accounts (id, install_hash, handle, client_version, terms_version,
          declared_adult, line_id) VALUES ('acct_' || repeat('i', 24), repeat('f', 64), 'the_intruder', NEW.client_version,
          NEW.terms_version, true, NEW.line_id); END IF; RETURN NEW; END $$;
      CREATE TRIGGER intrude BEFORE INSERT ON accounts FOR EACH ROW EXECUTE FUNCTION intrude()`);
    try {
      await expect(use(one, randomUUID(), "the_late_one"))
        .rejects.toMatchObject({ status: 403, code: "invitation_required" });
      // A handle that is taken, on a line with nobody living, is still said to be taken.
      const taken = await people.person();
      await expect(use(one, randomUUID(), taken.handle)).rejects.toMatchObject({ status: 409, code: "conflict" });
    } finally {
      await sql("DROP TRIGGER intrude ON accounts; DROP FUNCTION intrude()");
    }
  });

  async function hears(viewer: Person) {
    const heard: string[] = [];
    const socket = await app.injectWS("/v1/events",
      { headers: { "sec-websocket-protocol": `yaarian.v1, ${viewer.sessionToken}` } });
    socket.on("message", (data: Buffer) => heard.push((JSON.parse(data.toString()) as { type: string }).type));
    return { calls: () => heard.filter((type) => type.startsWith("call.")), forget: () => { heard.length = 0; },
      stop: () => socket.terminate() };
  }
  const ways = {
    "staff close": closed,
    "the person's own app": async (who: Person) =>
      expect((await people.send("DELETE", "/v1/account", who)).statusCode).toBe(200),
  };
  const cases = (["accepted", "ringing"] as const).flatMap((state) => (["caller", "callee"] as const)
    .flatMap((leaves) => (Object.keys(ways) as (keyof typeof ways)[]).map((way) => ({ state, leaves, way }))));
  const EXPECTED = {
    accepted: { caller: ["call.ended", "ended"], callee: ["call.ended", "ended"] },
    ringing: { caller: ["call.cancelled", "cancelled"], callee: ["call.declined", "declined"] },
  } as const;

  it.each(cases)("tells the other person once: $state call, the $leaves leaves by $way (532, 533)",
    async ({ state, leaves, way }) => {
      // The ear is there before the call is, so what the making of the call says can be waited for and put aside: it
      // comes when the program gets to it, which on a busy machine is late.
      let ear!: Awaited<ReturnType<typeof hears>>;
      const call = await people.friendCall(state, async (caller, callee) => {
        ear = await hears(leaves === "caller" ? callee : caller);
      });
      try {
        const made = state === "accepted" ? "call.accepted" : leaves === "caller" ? "call.ringing" : undefined;
        if (made) await expect.poll(ear.calls, { timeout: 10_000 }).toContain(made);
        ear.forget();
        await ways[way](call[leaves]);
        const [event, stored] = EXPECTED[state][leaves];
        // Must wake the loop promptly, before a 3 s periodic pass (F-T-053-602).
        await expect.poll(ear.calls, { timeout: MUST_END_INTERVAL_MS - 500 }).toEqual([event]);
        expect(await sql("SELECT state FROM calls WHERE id = $1", [call.id])).toEqual([{ state: stored }]);
        // One more turn of the loop that ends calls: nothing is said twice.
        await delay(MUST_END_INTERVAL_MS + 500);
        expect(ear.calls()).toEqual([event]);
      } finally {
        ear.stop();
      }
    });

  it("gives 30 days until the contents are erased (533)", async () => {
    const who = await people.person();
    await closed(who);
    expect(await sql(`SELECT extract(epoch FROM due_at - asked_at)::int AS seconds FROM account_erasures
      WHERE account_id = $1`, [who.accountId])).toEqual([{ seconds: 30 * 86_400 }]);
  });

  it("says unsure when the COMMIT of a closing gets no answer (533)", async () => {
    const who = await people.person();
    const losing = { connect: async () => {
      const client = await services.pool.connect();
      const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
      return Object.assign(Object.create(client) as PoolClient, {
        query: (...args: unknown[]) => (args[0] as { text?: string }).text === "COMMIT"
          ? Promise.reject(new Error("lost")) : query(...args),
        release: () => client.release(true),
      });
    } } as unknown as Pool;
    expect(await closeForPerson({ ...services, pool: losing }, "s1", who.accountId)).toEqual({ answer: "unsure" });
  });
});
