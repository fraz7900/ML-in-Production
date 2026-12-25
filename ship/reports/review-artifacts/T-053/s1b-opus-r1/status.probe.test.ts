// Fresh Opus, round 1 of T-053 S0 and S1b: probes on the unchanged code at 30dc09c6. They write what happens to
// probe-results.txt and assert only what the brief or the contract promises.
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";

import { AccountStatusView, CallConsentConfirmError } from "@yaarian/shared";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import * as sessionLookup from "@src/auth/session-lookup.js";
import { migrate } from "@src/db.js";
import { RateLimiter } from "@src/limits.js";
import { PairLockScenario, type Role, type User } from "@src/pair-lock-harness.js";
import { isolatedDatabase } from "@src/test-db.js";

const say = (...parts: unknown[]) => appendFileSync(new URL("probe-results.txt", import.meta.url), `${parts.join(" ")}\n`);
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const MIGRATIONS = new URL("../../projects/yaarian/services/backend/migrations/", import.meta.url);

describe("T-053 S1b probes", { timeout: 90_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let api: Role;
  const run = (sql: string, ...values: unknown[]) => suite.pool.query(sql, values);
  const code = (work: Promise<unknown>) => work.then(() => "ok", (error: { code?: string; message: string }) => error.code ?? error.message);
  const set = (who: User, status: string, until: string | null = null, reason: string | null = null) =>
    run("UPDATE accounts SET status = $2, suspended_until = $3, status_reason = $4 WHERE id = $1", who.accountId, status, until, reason);
  const answered = async (reply: ReturnType<PairLockScenario["send"]>) => {
    const got = await reply;
    return [got.statusCode, got.body === "" ? "" : got.json() as unknown] as const;
  };
  const read = (who: User) => answered(s.send(api, "GET", "/v1/account/status", who));

  beforeAll(async () => {
    suite = await isolatedDatabase();
    s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true });
    api = s.role("api");
    await api.app.ready();
  });
  afterEach(() => { vi.restoreAllMocks(); });
  afterAll(async () => { await s.finish(); await suite.close(); });

  it("Q1: a wrong, a run-out and an ended key, and no other person's status by any parameter", async () => {
    const [me, other] = await s.users(2);
    await set(other!, "suspended", null, "harassment");
    say("Q1 wrong key", JSON.stringify(await read({ ...me!, sessionToken: me!.sessionToken.replace(/.{8}$/, "AAAAAAAA") })));
    const asked = await answered(s.send(api, "GET", `/v1/account/status?accountId=${other!.accountId}&id=${other!.accountId}`, me!));
    say("Q1 asking for another", JSON.stringify(asked));
    expect(asked).toEqual([200, { status: "active" }]);
    await set(me!, "suspended", null, "spam");
    await run("UPDATE sessions SET expires_at = now() WHERE account_id = $1", me!.accountId);
    const over = await read(me!);
    say("Q1 suspended, key run out", JSON.stringify(over));
    expect(over[0]).toBe(401);
  });

  it("Q2: times that the database takes and the contract may not", async () => {
    const [me] = await s.users(1);
    for (const until of ["2027-01-01T00:00:00.123456Z", "2020-01-01T00:00:00Z", "9999-12-31T23:59:59Z", "9999-12-31T23:59:59-05:00",
      "12026-01-01T00:00:00Z", "0044-03-15 00:00:00 BC"]) {
      const stored = await code(set(me!, "suspended", until, "rules"));
      say("Q2", until, "stored", stored, "answer", JSON.stringify(stored === "ok" ? await read(me!) : ""));
    }
  });

  it("Q3: every change of status that somebody may write, from every state, without naming the two columns", async () => {
    const until = "2027-01-01T00:00:00Z";
    const closing = "status = 'closed', closed_at = clock_timestamp(), install_hash = NULL, line_id = COALESCE(line_id, gen_random_uuid())";
    for (const [name, from] of [["active", ["active", null, null]], ["suspended bare", ["suspended", null, null]],
      ["suspended with a reason", ["suspended", null, "spam"]], ["suspended with a time", ["suspended", until, "spam"]],
      ["banned with a reason", ["banned", null, "spam"]]] as const) {
      const results: string[] = [];
      for (const to of ["active", "suspended", "banned", "closed"]) {
        const [me] = await s.users(1);
        await set(me!, ...(from as [string, string | null, string | null]));
        results.push(`${to}: ${await code(run(`UPDATE accounts SET ${to === "closed" ? closing : `status = '${to}'`} WHERE id = $1`, me!.accountId))}`);
      }
      say("Q3 from", name, "->", results.join(", "));
    }
  });

  it("Q4: a phone's registration again: over an active account it works, over a suspended one with details 403", async () => {
    const register = (installId: string, handle: string, headers = {}) => s.send(api, "POST", "/v1/accounts", undefined,
      { installId, handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true }, headers);
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined);
    const phone = randomUUID();
    const first = (await register(phone, "probeone")).json() as User;
    const second = await register(phone, "probetwo");
    expect(second.statusCode).toBe(201);
    const row = (await run("SELECT status, suspended_until, status_reason FROM accounts WHERE id = $1", first.accountId)).rows[0];
    say("Q4 replaced", JSON.stringify(row));
    await set(second.json() as User, "suspended", "2027-01-01T00:00:00Z", "spam");
    const third = await answered(register(phone, "probethree"));
    say("Q4 over a suspended one", JSON.stringify(third));
    expect(third).toEqual([403, { error: "suspended" }]);
  });

  it("Q5: what a friend and a stranger with an open request see: suspended, banned, blocked, signed out, closed", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined);
    for (const what of ["nothing", "suspended", "banned", "signed out", "blocks both"]) {
      const [gone, friend, sender, receiver] = await s.users(4);
      await run("UPDATE accounts SET profile_set = true, languages = '{en}' WHERE id = ANY($1)", [gone, friend, sender, receiver].map((u) => u!.accountId));
      const id = await s.callEnabled(gone!, friend!);
      const ask = (from: User, to: User) => s.send(api, "POST", "/v1/friend-requests", from, { to: to.accountId, introPromptId: "new_here" });
      const toGone = (await ask(sender!, gone!)).json() as { id: string };
      const fromGone = (await ask(gone!, receiver!)).json() as { id: string };
      if (what === "suspended") await set(gone!, "suspended", "2027-01-01T00:00:00Z", "harassment");
      if (what === "banned") await set(gone!, "banned", null, "harassment");
      if (what === "signed out") await run("DELETE FROM sessions WHERE account_id = $1", gone!.accountId);
      if (what === "blocks both") for (const target of [friend!, sender!, receiver!]) await s.send(api, "POST", "/v1/blocks", gone!, { accountId: target.accountId });
      const list = async (who: User, url: string) => ((await s.send(api, "GET", url, who)).json() as { items: Array<{ status?: string }> }).items;
      const word = async (...args: Parameters<PairLockScenario["send"]>) => {
        const [status, body] = await answered(s.send(...args));
        return `${status} ${(body as { error?: string }).error ?? ""}`.trim();
      };
      say("Q5", what, JSON.stringify({
        friendships: (await list(friend!, "/v1/friendships")).length,
        messages: await word(api, "GET", `/v1/friendships/${id}/messages`, friend!),
        call: await word(api, "POST", "/v1/calls", friend!, { friendshipId: id }),
        senderSees: (await list(sender!, "/v1/friend-requests"))[0]?.status,
        profileForSender: await word(api, "GET", `/v1/profiles/${gone!.accountId}`, sender!),
        receiverSees: (await list(receiver!, "/v1/friend-requests"))[0]?.status,
        profileForReceiver: await word(api, "GET", `/v1/profiles/${gone!.accountId}`, receiver!),
        receiverAccepts: await word(api, "POST", `/v1/friend-requests/${fromGone.id}/actions`, receiver!, { requestId: fromGone.id, action: "accept" }),
        senderCancels: await word(api, "POST", `/v1/friend-requests/${toGone.id}/actions`, sender!, { requestId: toGone.id, action: "cancel" }),
      }));
    }
  });

  it("Q6: many second looks at once while `sessions` is locked: how long, what answer, what is left in the pool", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined);
    const people = await s.users(40);
    const lookup = sessionLookup.lookupSession;
    const seen = new Set<string>();
    let signedIn = 0;
    let open: () => void = () => undefined;
    const allIn = new Promise<void>((resolve) => { open = resolve; });
    const holder = await suite.pool.connect();
    vi.spyOn(sessionLookup, "lookupSession").mockImplementation(async (...args) => {
      const found = await lookup(...args);
      if (!seen.has(args[1])) {
        seen.add(args[1]);
        if (++signedIn === people.length) {
          await run("UPDATE accounts SET status = 'suspended' WHERE id = ANY($1)", people.map((p) => p.accountId));
          await holder.query("BEGIN; LOCK TABLE sessions IN ACCESS EXCLUSIVE MODE");
          open();
        }
        await allIn;
      }
      return found;
    });
    const started = performance.now();
    const replies = await Promise.all(people.map(async (who) => {
      const [status] = await answered(s.send(api, "GET", "/v1/me/profile", who));
      return { status, ms: Math.round(performance.now() - started) };
    }));
    const counts = Object.entries(Object.groupBy(replies, ({ status }) => String(status))).map(([k, v]) => `${k}: ${v!.length}`);
    say("Q6 40 at once, locked", counts.join(", "), "slowest", Math.max(...replies.map(({ ms }) => ms)), "ms; pool total", api.pool.totalCount,
      "idle", api.pool.idleCount, "waiting", api.pool.waitingCount);
    await holder.query("ROLLBACK");
    holder.release();
    await delay(1_500);
    say("Q6 1.5 s after the lock: pool total", api.pool.totalCount, "idle", api.pool.idleCount, "waiting", api.pool.waitingCount);
    vi.restoreAllMocks();
    expect(replies.every(({ status }) => status === 503)).toBe(true);
    expect((await read(people[0]!))[0]).toBe(200);
    expect(api.pool.waitingCount).toBe(0);
  });

  it("Q7: the consent routes, changed right after the sign-in: the answer and its time, and the contract's error body", async () => {
    for (const version of ["v2", "v3"]) for (const then of ["suspended", "banned", "closed", "signed out", "friend suspended"]) {
      const [me, friend] = await s.users(2);
      const id = await s.callEnabled(me!, friend!);
      const lookup = sessionLookup.lookupSession;
      let looks = 0;
      vi.spyOn(sessionLookup, "lookupSession").mockImplementation(async (...args) => {
        const found = await lookup(...args);
        if (++looks === 1) {
          if (then === "closed") await run(`UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(), install_hash = NULL,
            line_id = COALESCE(line_id, gen_random_uuid()) WHERE id = $1`, me!.accountId);
          else if (then === "friend suspended") await set(friend!, "suspended", null, "spam");
          else await set(me!, then === "banned" ? "banned" : "suspended", null, "spam");
          if (then === "signed out") await run("DELETE FROM sessions WHERE account_id = $1", me!.accountId);
        }
        return found;
      });
      const started = performance.now();
      const got = await answered(s.send(api, "GET", `/${version}/friendships/${id}/call-consent`, me!, undefined, { "consent-writer": randomUUID() }));
      say("Q7", version, then, JSON.stringify(got), "looks", looks, Math.round(performance.now() - started), "ms");
      vi.restoreAllMocks();
    }
    const [me] = await s.users(1);
    await set(me!, "banned");
    for (const version of ["v2", "v3"]) {
      const [status, body] = await answered(s.send(api, "POST", `/${version}/friendships/frnd_${"A".repeat(22)}/call-consent/confirm`, me!, {}));
      say("Q7 confirm", version, status, JSON.stringify(body));
      expect([status, CallConsentConfirmError.parse(body)]).toEqual([403, { error: "suspended" }]);
    }
  });

  it("Q8: migration 035 beside readers: its wait, its hold, 60 000 rows, an older snapshot", async () => {
    const schema = `${suite.redisPrefix}_old`;
    const url = new URL(suite.config.DATABASE_URL);
    url.searchParams.set("options", `-c search_path=${schema}`);
    const pool = new Pool({ connectionString: url.href });
    await run(`CREATE SCHEMA ${schema}`);
    const [reader, older] = [await pool.connect(), await pool.connect()];
    try {
      await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
      for (const file of (await readdir(MIGRATIONS)).sort().filter((name) => /^\d{3}_.*\.sql$/.test(name) && name < "035")) {
        await pool.query(await readFile(new URL(file, MIGRATIONS), "utf8"));
        await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
      }
      await pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, closed_at, line_id)
        SELECT 'acct_' || n, 'h' || n, '2026-12-16', true, CASE n % 4 WHEN 0 THEN 'suspended' WHEN 1 THEN 'banned' WHEN 2 THEN 'closed' ELSE 'active' END,
          CASE WHEN n % 4 = 2 THEN now() END, CASE WHEN n % 4 = 2 THEN gen_random_uuid() END FROM generate_series(1, 60000) n`);
      const filenode = async () => (await pool.query("SELECT pg_relation_filenode('accounts') AS n")).rows[0].n as number;
      const before = await filenode();
      await older.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await older.query("SELECT count(*) FROM schema_migrations");
      await reader.query("BEGIN");
      await reader.query("SELECT 1 FROM accounts LIMIT 1");
      let started = performance.now();
      const migrating = migrate(pool).then(() => Math.round(performance.now() - started));
      await expect.poll(async () => (await suite.pool.query(`SELECT 1 FROM pg_locks WHERE mode = 'AccessExclusiveLock' AND NOT granted
        AND relation = '${schema}.accounts'::regclass`)).rowCount, { timeout: 10_000 }).toBe(1);
      const queued = performance.now();
      const other = pool.query("SELECT 1 FROM accounts LIMIT 1").then(() => Math.round(performance.now() - queued));
      await delay(1_000);
      started = performance.now();
      await reader.query("COMMIT");
      say("Q8 after the open reader ended the migration took", await migrating, "ms; a read that came behind it waited", await other, "ms (reader held 1000)");
      const inOld = (await older.query("SELECT count(*)::int AS n FROM accounts")).rows[0].n as number;
      say("Q8 an older snapshot still reads", inOld, "accounts; table rewritten:", before !== await filenode());
      expect(inOld).toBe(60_000);
      for (const [id, to] of [["acct_4", "active"], ["acct_5", "active"], ["acct_4", "banned"], ["acct_8", "banned"]] as const) {
        say("Q8 row from before", id, "->", to, await code(pool.query("UPDATE accounts SET status = $2 WHERE id = $1", [id, to])));
      }
      say("Q8 validating the check afterwards:", await code(pool.query("ALTER TABLE accounts VALIDATE CONSTRAINT accounts_status_detail_check")));
    } finally {
      await older.query("ROLLBACK");
      reader.release();
      older.release();
      await pool.end();
      await run(`DROP SCHEMA ${schema} CASCADE`);
    }
  });

  it("Q9: a later word in the contract as an older app has it; and which spellings of a 401 the scan finds", () => {
    say("Q9 unknown reason parses:", AccountStatusView.safeParse({ status: "suspended", until: null, reason: "later_word" }).success);
    // Copied from auth/suspended.test.ts:26.
    const scan = (line: string) => /\b401\b/.test(line.replace(/^\s*(\*|\/\*).*|\/\/.*/, "")) && !line.includes("status !== 401");
    for (const source of [`throw new HttpError(401, "unauthorized");`, `throw new HttpError(\n  401, "unauthorized");`,
      `return reply.code(401).send({ error: "unauthorized" });`, `const SIGNED_OUT = 401;`, `throw new HttpError(gone ? 401 : 409, code);`,
      `const STATUS = { signed_out: 401 };`, `reply.raw.statusCode = 401;`,
      `reply.header("link", "https://example.org").code(401);`, `if (error.status !== 401) return reply.code(401).send(body);`,
      `throw new HttpError(HTTP_STATUS_UNAUTHORIZED, "unauthorized");`, `throw new HttpError(SIGNED_OUT, "unauthorized"); // constant of another file`]) {
      say("Q9", source.split("\n").some(scan) ? "found " : "MISSED", JSON.stringify(source));
    }
  });
});
