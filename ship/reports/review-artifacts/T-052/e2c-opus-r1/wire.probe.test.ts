// Fresh Opus, round 1 of T-052 E2 (4ff6e61c..fa3b50b8). Runs POST /v1/accounts in the same situations with the old
// replace.ts (project "wire-old") and the new one (project "wire-new"), and writes every statement of its connections in
// order, with row counts, SQLSTATEs, bound values, the locks held at the COMMIT, events, pushes, the answer and the rows.
import { randomBytes, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

import { Client, type Pool } from "pg";
import { afterAll, beforeAll, describe, expect, inject, it, vi } from "vitest";

import { buildApp, createAppPool } from "@src/app.js";
import { Delivery } from "@src/delivery.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { callPeople, type Person } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const VERSION = (inject as (key: string) => string)("version");
const OUT = new URL(`wire-${VERSION}.txt`, import.meta.url);
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe(`wire of a replacement, ${VERSION}`, { timeout: 90_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let setup: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let watched: Pool;
  let app: ReturnType<typeof buildApp>;
  let acting: ReturnType<typeof callPeople>;
  const appName = `e2wire_${randomBytes(6).toString("hex")}`;
  const report: string[] = [];
  let lines: string[] | undefined;
  let names = new Map<string, string>();
  const run = (sql: string, ...values: unknown[]) => suite.pool.query(sql, values);

  // The same thing gets the same name in both versions: numbered as it appears in a scenario.
  const plain = (text: string) => text
    .replace(/\s+/g, " ").trim()
    .replace(/\b(?:acct|freq|treq|call|evt|room|fr|RM)_[\w-]+/g, (id) => named(id, id.split("_")[0]!))
    .replace(/\b[0-9a-f]{64}\b/g, (id) => named(id, "hash"))
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27}\b/g, (id) => named(id, "uuid"))
    .replace(/yr1_[\w-]+/g, "TOKEN")
    .replace(/\bend_\d+\b/g, (id) => named(id, "handle"))
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME")
    .replace(/"\d+ms"/g, '"MS"');
  const named = (id: string, kind: string) => {
    if (!names.has(id)) names.set(id, `${kind}#${[...names.values()].filter((name) => name.startsWith(`${kind}#`)).length + 1}`);
    return names.get(id)!;
  };
  // One statement tells its requests in the order of their random ids: events of one type that follow each other are sorted.
  const typeOf = (line: string) => /^  EVENT .*?"type":"([a-z.]+)"/.exec(line)?.[1];
  const inIdOrder = (all: string[]) => {
    const out: string[] = [];
    for (let at = 0; at < all.length;) {
      let end = at + 1;
      const type = typeOf(all[at]!);
      while (type && end < all.length && typeOf(all[end]!) === type) end++;
      out.push(...all.slice(at, end).sort());
      at = end;
    }
    return out;
  };
  const say = (line: string) => { lines?.push(line); };

  beforeAll(async () => {
    suite = await isolatedDatabase();
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 };
    setup = buildApp({ config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(setup, suite.pool);
    watched = createAppPool(suite.config.DATABASE_URL, 6, appName);
    app = buildApp({ config, pool: watched, redisPrefix: suite.redisPrefix, media: idleMedia });
    acting = callPeople(app, suite.pool);
    vi.spyOn(Delivery.prototype, "event").mockImplementation(async (accounts, body) => { say(`  EVENT ${plain(JSON.stringify([accounts, body]))}`); });
    vi.spyOn(Delivery.prototype, "standard").mockImplementation((...args: unknown[]) => { say(`  PUSH ${plain(JSON.stringify(args.slice(0, 2)))}`); return undefined as never; });
    const query = Client.prototype.query as (...args: unknown[]) => unknown;
    let connections = 0;
    const numbers = new WeakMap<object, number>();
    vi.spyOn(Client.prototype, "query").mockImplementation(function (this: Client, ...args: unknown[]) {
      const mine = (this as unknown as { connectionParameters: { application_name?: string } }).connectionParameters.application_name === appName;
      if (!mine || !lines) return query.apply(this, args) as never;
      const text = typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text;
      const values = Array.isArray(args[1]) ? args[1] : (args[0] as { values?: unknown[] }).values;
      if (!numbers.has(this)) numbers.set(this, ++connections);
      const log = lines;
      const at = log.push("") - 1;
      const closing = text.includes("SET status = 'closed'");
      // The one statement that is meant to differ is shown by its row count only.
      const shown = closing ? `UPDATE accounts ... closed (text differs) ${plain(JSON.stringify(values))}` :`${plain(text)}${values?.length ? ` ${plain(JSON.stringify(values))}` : ""}`;
      log[at] = `  ${shown}`;
      if (args.some((arg) => typeof arg === "function")) return query.apply(this, args) as never;
      return (async () => {
        if (text === "COMMIT") {
          const { rows } = await suite.pool.query(`SELECT COALESCE(c.relname, l.locktype) AS what, l.mode, l.classid, l.objid
            FROM pg_locks l LEFT JOIN pg_class c ON c.oid = l.relation WHERE l.pid = $1 AND l.granted
            AND l.locktype IN ('relation', 'tuple', 'advisory') ORDER BY 1, 2, 3, 4`, [(this as unknown as { processID: number }).processID]);
          log.push(`  LOCKS ${rows.map((row) => `${row.what}:${row.mode}${row.what === "advisory" ? `(${row.objid === "0" || row.objid === 0 ? "0,0" : "0,x"})` : ""}`).join(" ")}`);
        }
        try {
          const result = await (query.apply(this, args) as Promise<{ rowCount: number | null }>);
          log[at] += ` -> ${result.rowCount}`;
          return result;
        } catch (error) {
          log[at] += ` -> ${String((error as { code?: string }).code)}`;
          throw error;
        }
      })() as never;
    } as never);
  }, 60_000);
  afterAll(async () => {
    writeFileSync(OUT, `${report.join("\n")}\n`);
    vi.restoreAllMocks();
    await app?.close();
    await watched?.end();
    await setup?.close();
    await suite?.close();
  }, 60_000);

  // Runs the replacement, and `during` once it waits on a lock (if given).
  async function record(title: string, act: () => PromiseLike<{ statusCode: number; body: string }>, of: Person[], during?: () => Promise<unknown>) {
    names = new Map();
    // Ids are random: people are named in the order given, requests in the order made.
    for (const one of of) named(one.accountId, "acct");
    const open = await run(`SELECT id FROM (SELECT id, created_at FROM friend_requests WHERE sender = ANY($1) OR recipient = ANY($1)
      UNION ALL SELECT id, created_at FROM talk_requests WHERE requester = ANY($1) OR recipient = ANY($1)) x ORDER BY created_at, id`, of.map((one) => one.accountId));
    for (const { id } of open.rows as Array<{ id: string }>) named(id, id.split("_")[0]!);
    lines = [];
    const reply = Promise.resolve(act());
    if (during) {
      await vi.waitFor(async () => expect((await run("SELECT 1 FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'", appName)).rowCount).toBeGreaterThan(0), { timeout: 8_000 });
      await during();
    }
    const { statusCode, body } = await reply;
    await delay(150);
    const mine = inIdOrder(lines);
    lines = undefined;
    const ids = of.map((one) => one.accountId);
    const made = (JSON.parse(body) as { accountId?: string }).accountId;
    const all = made ? [...ids, made] : ids;
    const rows = await run(`SELECT
      (SELECT json_agg(x) FROM (SELECT id, status, closed_at IS NOT NULL AS closed, install_hash IS NOT NULL AS phone, line_id, handle, suspended_until, status_reason,
        (SELECT count(*) FROM sessions s WHERE s.account_id = a.id) AS signins FROM accounts a WHERE id = ANY($1) ORDER BY array_position($1, id)) x) AS accounts,
      (SELECT json_agg(x) FROM (SELECT status, sender, recipient, held FROM friend_requests WHERE sender = ANY($1) OR recipient = ANY($1) ORDER BY created_at, id) x) AS requests,
      (SELECT json_agg(x) FROM (SELECT status, requester, recipient, closed_at IS NOT NULL AS closed FROM talk_requests WHERE requester = ANY($1) OR recipient = ANY($1) ORDER BY created_at, id) x) AS talks,
      (SELECT json_agg(x) FROM (SELECT c.state, c.end_kind, c.caller, c.callee, (SELECT count(*) FROM room_cleanup r WHERE r.call_id = c.id) AS rooms FROM calls c WHERE caller = ANY($1) OR callee = ANY($1) ORDER BY created_at, id) x) AS calls,
      (SELECT json_agg(x) FROM (SELECT blocker, target FROM blocks WHERE blocker = ANY($1) OR target = ANY($1) ORDER BY array_position($1, blocker), array_position($1, target)) x) AS blocks,
      (SELECT json_agg(x) FROM (SELECT account_id, kind, restricted_until FROM call_kind_restrictions WHERE account_id = ANY($1) ORDER BY array_position($1, account_id), kind) x) AS restrictions`, all);
    report.push(`## ${title}`, ...mine, `  ANSWER ${statusCode} ${plain(body)}`, `  ROWS ${plain(JSON.stringify(rows.rows[0]))}`, "");
    return statusCode;
  }

  // The person has one open thing of every kind.
  async function busy(kind: "ringing" | "accepted" | "practice" = "ringing", side: "caller" | "callee" = "caller") {
    const call = kind === "practice" ? await people.practiceCall() : await people.friendCall(kind);
    const who = call[side];
    const [asker, asked, late, talker, talked, blocker, victim] = await Promise.all(Array.from({ length: 7 }, () => people.person()));
    await people.askFriend(asker!, who);
    await people.askFriend(who, asked!);
    const overdue = await people.askFriend(who, late!);
    await run("UPDATE friend_requests SET created_at = created_at - interval '20 days', expires_at = now() - interval '1 second' WHERE id = $1", overdue.id);
    const talk = (from: Person, to: Person, lasts: string) => run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id,
      idempotency_key, created_at, expires_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4, now() - interval '1 minute', now() + $5::interval)`,
    `treq_${randomBytes(16).toString("base64url")}`, from.accountId, to.accountId, randomUUID(), lasts);
    await talk(who, talked!, "3 minutes");
    await delay(5);
    await talk(talker!, who, "3 minutes");
    await people.block(blocker!, who);
    await people.block(who, victim!);
    await run("INSERT INTO call_kind_restrictions VALUES ($1, 'practice', '2027-01-31T00:00:00Z'), ($1, 'open', NULL)", who.accountId);
    return { who, call, of: [who, call.caller, call.callee, asker!, asked!, late!, talker!, talked!, blocker!, victim!] };
  }
  const holding = async (sql: string, ...values: unknown[]) => {
    const client = await suite.pool.connect();
    await client.query("BEGIN");
    await client.query(sql, values);
    let open = true;
    return { client, done: async () => { if (open) { open = false; await client.query("COMMIT"); client.release(); } } };
  };
  const nameOf = async (who: Person) => (await run("SELECT handle FROM accounts WHERE id = $1", who.accountId)).rows[0].handle as string;

  it("unused, same handle, new handle", async () => {
    const one = await people.person();
    expect(await record("unused, new handle", await acting.closing(one), [one])).toBe(201);
    const two = await people.person();
    expect(await record("unused, the same handle", await acting.closing(two, await nameOf(two)), [two])).toBe(201);
  });
  it.each([["ringing", "caller"], ["ringing", "callee"], ["accepted", "caller"], ["practice", "callee"]] as const)("used and busy, %s, %s", async (kind, side) => {
    const { who, of } = await busy(kind, side);
    expect(await record(`used, ${kind}, ${side}`, await acting.closing(who, await nameOf(who)), of)).toBe(201);
  });
  it("a ring that ran out", async () => {
    for (const side of ["caller", "callee"] as const) {
      const { who, call, of } = await busy("ringing", side);
      await people.ringOut(suite.pool, call.id);
      expect(await record(`ring ran out, ${side}`, await acting.closing(who), of)).toBe(201);
    }
  });
  it("a taken handle", async () => {
    const { who, of } = await busy();
    expect(await record("taken handle", await acting.closing(who, await nameOf(of[3]!)), of)).toBe(409);
  });
  it("a held call", async () => {
    const { who, call, of } = await busy("accepted");
    const hold = await holding("SELECT 1 FROM calls WHERE id = $1 FOR NO KEY UPDATE", call.id);
    expect(await record("held call", await acting.closing(who), of)).toBe(201);
    await hold.done();
  });
  it.each([
    ["banned by plain SQL", "UPDATE accounts SET status = 'banned' WHERE id = $1", 403],
    ["suspended with detail", "UPDATE accounts SET status = 'suspended', suspended_until = now() + interval '1 day', status_reason = 'spam' WHERE id = $1", 403],
    ["profile saved", "UPDATE accounts SET profile_set = NOT profile_set WHERE id = $1", 409],
  ])("in between: %s", async (name, sql, status) => {
    const who = await people.person();
    const hold = await holding("SELECT 1 FROM sessions WHERE account_id = $1 FOR SHARE", who.accountId);
    expect(await record(`in between: ${name}`, async () => (await acting.closing(who))(), [who], async () => {
      await run(sql, who.accountId);
      await hold.done();
    }).catch((error: unknown) => error)).toBe(name === "profile saved" ? 201 : status);
  });
  it("the row itself is waited for and changes", async () => {
    const who = await people.person();
    const act = await acting.closing(who);
    const hold = await holding("UPDATE accounts SET status = 'banned' WHERE id = $1", who.accountId);
    expect(await record("banned while the closing statement waits for the row", act, [who], hold.done)).toBe(403);
  });
  it("suspended, banned, too many", async () => {
    for (const status of ["suspended", "banned"]) {
      const who = await people.person();
      const act = await acting.closing(who);
      await run("UPDATE accounts SET status = $2 WHERE id = $1", who.accountId, status);
      expect(await record(status, act, [who])).toBe(403);
    }
  });
  it("the budget runs out inside the closing", async () => {
    const { who, of } = await busy();
    const hold = await holding("SELECT 1 FROM friend_requests WHERE sender = $1 OR recipient = $1 FOR UPDATE", who.accountId);
    const started = Date.now();
    expect(await record("a friend request is held for longer than the budget", await acting.closing(who), of)).toBe(503);
    expect(Date.now() - started).toBeLessThan(6_500);
    await hold.done();
    const { who: other, of: them } = await busy();
    const busyRow = await holding("SELECT 1 FROM talk_requests WHERE requester = $1 OR recipient = $1 FOR UPDATE", other.accountId);
    expect(await record("a talk request is held for longer than the budget", await acting.closing(other), them)).toBe(503);
    await busyRow.done();
  });
  it("two replacements at once: two who are in a call with each other", async () => {
    const { call, of } = await busy("accepted");
    await people.askFriend(of[3]!, call.callee);
    const [first, second] = [await acting.closing(call.caller), await acting.closing(call.callee)];
    const replies = await Promise.all([first(), second()]);
    expect(replies.map((reply) => reply.statusCode)).toEqual([201, 201]);
    const after = await run("SELECT state FROM calls WHERE id = $1", call.id);
    report.push("## two at once (their statements interleave, so only the end is written)", `  ${JSON.stringify(after.rows)}`, "");
  });
});
