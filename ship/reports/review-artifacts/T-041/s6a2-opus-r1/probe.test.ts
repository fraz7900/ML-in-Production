// Opus review of T-041 S6a2 (5234068e): own probes. Nothing here is part of the product.
import { randomUUID } from "node:crypto";

import { newOpaqueId, TalkRequest } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { ownBarSql } from "@src/talk/facts.ts";
import { PairLockScenario, type User } from "@src/pair-lock-harness.ts";
import { isolatedDatabase } from "@src/test-db.ts";
import { seedPracticeCall } from "@src/test-practice-call.ts";

describe("S6a2 probes", { timeout: 120_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
  beforeAll(async () => { suite = await isolatedDatabase(); }, 30_000);
  afterAll(async () => { await suite?.close(); }, 30_000);
  beforeEach(async () => { await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'"); s = new PairLockScenario(suite); });
  afterEach(async () => { await s.finish(); });

  async function people(count: number): Promise<User[]> {
    const made = await s.users(count);
    await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
      made.map((user) => user.accountId));
    return made;
  }
  async function stored(from: User, to: User, status = "pending", held = false) {
    const id = newOpaqueId("treq");
    await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, held, idempotency_key,
      created_at, expires_at, closed_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4::text, $5, $6,
      now(), now() + interval '1 minute', CASE WHEN $4::text <> 'pending' THEN now() END)`,
    id, from.accountId, to.accountId, status, held, randomUUID());
    return id;
  }
  const get = (url: string, user?: User, role = "read") => s.send(s.role(role), "GET", url, user);
  const ask = (from: User, to: User, role = "ask") => s.send(s.role(role), "POST", "/v1/talk-requests", from, { kind: "practice",
    language: "en", promptId: "practice_short", to: to.accountId, idempotencyKey: randomUUID() });
  const list = async (user: User) => (await get("/v1/talk-requests", user)).json<{ items: TalkRequest[] }>().items;

  it("P1 every read works in a read-only transaction: no write, no row lock", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    await seedPracticeCall(suite.pool, (await people(1))[0]!.accountId, b!.accountId);
    const role = s.role("readonly");
    role.pool.on("connect", (client) => { void client.query("SET default_transaction_read_only = on"); });
    for (const url of ["/v1/talk-requests", `/v1/talk-requests/${id}`, "/v1/me/practice"]) {
      for (const user of [a!, b!]) expect([url, (await get(url, user, "readonly")).statusCode]).toEqual([url, 200]);
    }
    // The control: the same connection refuses a row lock and a write.
    await expect(role.pool.query("SELECT 1 FROM talk_requests FOR SHARE")).rejects.toThrow(/read-only/);
  });

  it("P2 the reads answer while a create and an accept hold every row", async () => {
    const [a, b] = await people(2);
    const id = await stored(a!, b!);
    // Its time is over and no sweep has run, so the create comes past the first look and waits for the row.
    await run("ALTER TABLE talk_requests DISABLE TRIGGER USER");
    await run("UPDATE talk_requests SET created_at = now() - interval '2 minutes', expires_at = now() - interval '1 minute' WHERE id = $1", id);
    await run("ALTER TABLE talk_requests ENABLE TRIGGER USER");
    await s.hold(s.role("holder"), [
      ["SELECT 1 FROM accounts WHERE id = ANY($1) FOR UPDATE", [[a!.accountId, b!.accountId]]],
      ["SELECT 1 FROM sessions FOR UPDATE", []],
      ["UPDATE talk_requests SET status = 'expired', closed_at = now() WHERE id = $1", [id]],
      ["SELECT 1 FROM call_kind_switches FOR UPDATE", []],
    ]);
    const parked = await s.park(s.role("ask"), () => ask(a!, b!), s.role("holder"));
    const took: Record<string, number> = {};
    for (const url of ["/v1/talk-requests", `/v1/talk-requests/${id}`, "/v1/me/practice"]) {
      for (const user of [a!, b!]) {
        const from = performance.now();
        const reply = await get(url, user);
        took[`${url.slice(0, 20)} ${user === a ? "a" : "b"}`] = Math.round(performance.now() - from);
        expect(reply.statusCode).toBe(200);
        if (url.endsWith(id)) expect(reply.json()).toMatchObject({ status: "pending" });
      }
    }
    expect(parked.done).toBe(false);
    console.log("P2 ms", JSON.stringify(took));
    expect(Math.max(...Object.values(took))).toBeLessThan(1000);
  });

  it("P3 both ask each other, through the routes: B sees only the own one, in every read", async () => {
    const [a, b] = await people(2);
    await run("UPDATE accounts SET receive_calls = false WHERE id = $1", b!.accountId);
    const held = TalkRequest.parse((await ask(a!, b!)).json());
    expect((await run("SELECT held FROM talk_requests WHERE id = $1", held.id)).rows[0]).toEqual({ held: true });
    expect(await list(b!)).toEqual([]);
    const own = await ask(b!, a!);
    expect(own.statusCode).toBe(201);
    expect((await list(b!)).map((r) => r.id)).toEqual([own.json().id]);
    expect((await get(`/v1/talk-requests/${held.id}`, b!)).statusCode).toBe(404);
    // Accepted by the design (section 3): A may guess from the pair of them, by B's own act only.
    expect((await list(a!)).map((r) => r.id)).toEqual([held.id, own.json().id]);
  });

  it("P4 a badly formed id: the same answer for everybody, 401 first", async () => {
    const [a, b, c] = await people(3);
    const held = await stored(a!, b!, "pending", true);
    const forms = [held.slice(0, -1).slice(0, 10), `${held}%20`, `${held}/`, held.toUpperCase(), `%00${held}`, "x", "%E0%A4%A",
      `${held}?x=1`, held.replace("treq_", "acct_")];
    const table: string[] = [];
    for (const form of forms) {
      const replies = await Promise.all([a!, b!, c!, undefined].map((user) => get(`/v1/talk-requests/${form}`, user)));
      const said = replies.map((r) => `${r.statusCode} ${r.body}`);
      table.push(said.map((x) => x.slice(0, 40)).join(" | "));
      expect(said[1]).toBe(said[2]);
    }
    console.log(`P4\n${table.join("\n")}`);
  });

  it("P5 closed, suspended, blocked: what each reads", async () => {
    const table: string[] = [];
    const seen = async (user: User, id: string) => {
      const [one, all, own] = [await get(`/v1/talk-requests/${id}`, user), await get("/v1/talk-requests", user), await get("/v1/me/practice", user)];
      return `${one.statusCode}:${one.json().status ?? one.json().error} list=${all.json().items?.length ?? all.statusCode} own=${own.json().state ?? own.statusCode}`;
    };
    for (const held of [false, true]) {
      for (const who of ["asker", "asked"] as const) {
        for (const what of ["suspended", "banned", "closed", "blocks"] as const) {
          const [a, b] = await people(2);
          const id = await stored(a!, b!, "pending", held);
          const [actor, other] = who === "asker" ? [a!, b!] : [b!, a!];
          if (what === "blocks") {
            const reply = await s.send(s.role("block"), "POST", "/v1/blocks", actor, { accountId: other.accountId });
            expect(reply.statusCode).toBeLessThan(300);
            table.push(`block route ${reply.statusCode}`);
          } else if (what === "closed") {
            await run("UPDATE accounts SET status = 'closed', closed_at = now(), line_id = gen_random_uuid(), install_hash = NULL, install_id = NULL WHERE id = $1", actor.accountId);
          } else await run("UPDATE accounts SET status = $2 WHERE id = $1", actor.accountId, what);
          table.push(`held=${held} ${who} ${what}: A ${await seen(a!, id)} | B ${await seen(b!, id)}`);
        }
      }
    }
    console.log(`P5\n${table.join("\n")}`);
  });

  it("P6 a lot of old rows: plan and time", async () => {
    const [a, b, c] = await people(3);
    // 80 000 ended requests, a third of them A's and a third to A, and 16 000 ended calls.
    const bulk = await suite.pool.connect();
    await bulk.query("SET statement_timeout = 0");
    await bulk.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key, created_at, expires_at, closed_at)
      SELECT 'treq_' || lpad(n::text, 22, '0'), 'practice', CASE n % 3 WHEN 0 THEN $1 WHEN 1 THEN $2 ELSE $3 END,
        CASE n % 3 WHEN 0 THEN $2 WHEN 1 THEN $1 ELSE $2 END, 'en', 'practice_short', CASE WHEN n % 5 = 0 THEN 'accepted' ELSE 'expired' END,
        gen_random_uuid()::text, now() - n * interval '1 second' - interval '1 hour', now() - n * interval '1 second' - interval '59 minutes',
        now() - n * interval '1 second' - interval '3595 seconds' FROM generate_series(1, 80000) n`, [a!.accountId, b!.accountId, c!.accountId]);
    await bulk.query(`INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at, accepted_at, planned_end_at, ended_at, end_kind)
      SELECT 'call_' || substr(id, 6), 'practice', id, requester, recipient, 'ended', created_at, closed_at, created_at + interval '30 minutes',
        created_at + interval '20 minutes', 'hangup' FROM talk_requests WHERE status = 'accepted' AND id LIKE 'treq_000000%'`);
    await bulk.query("ANALYZE talk_requests"); await bulk.query("ANALYZE calls");
    bulk.release(true);
    const live = await seedPracticeCall(suite.pool, a!.accountId, b!.accountId);
    const open = await stored(a!, c!);
    const MINE = "(r.requester = $1 OR (r.recipient = $1 AND NOT r.held))";
    const LIST = `SELECT r.*, NULL::text AS call_id FROM talk_requests r WHERE r.status = 'pending' AND ${MINE}
      UNION ALL SELECT r.*, c.id FROM calls c JOIN talk_requests r ON r.id = c.talk_request_id
      WHERE c.state = 'accepted' AND $1 IN (c.caller, c.callee) AND r.status = 'accepted' AND ${MINE} ORDER BY created_at, id`;
    const plan = async (sql: string, ...args: unknown[]) => (await run(`EXPLAIN (ANALYZE, BUFFERS) ${sql}`, ...args)).rows.map((r) => r["QUERY PLAN"]).join("\n");
    console.log(`P6 list\n${await plan(LIST, a!.accountId)}`);
    console.log(`P6 one\n${await plan(`SELECT r.*, c.id AS call_id FROM talk_requests r LEFT JOIN calls c ON c.talk_request_id = r.id
      WHERE r.id = $2 AND ${MINE}`, a!.accountId, live.requestId)}`);
    console.log(`P6 own\n${await plan(ownBarSql("$1"), a!.accountId)}`);
    expect((await list(a!)).map((r) => r.id)).toEqual([live.requestId, open]);
  });

  it("P7 how long the list can get: requests that nothing has ended", async () => {
    const [b] = await people(1);
    await run(`INSERT INTO accounts (id, handle, declared_adult, terms_version, status)
      SELECT 'acct_' || lpad(n::text, 22, '0'), 'many' || n, true, '2026-12-16', 'active' FROM generate_series(1, 1000) n`)
      .catch((error: Error) => { console.log(`P7 accounts: ${error.message}`); throw error; });
    await run(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, idempotency_key, created_at, expires_at)
      SELECT 'treq_x' || lpad(n::text, 21, '0'), 'practice', 'acct_' || lpad(n::text, 22, '0'), $1, 'en', 'practice_short',
        gen_random_uuid()::text, now() - interval '1 hour', now() - interval '59 minutes' FROM generate_series(1, 1000) n`, b!.accountId);
    const reply = await get("/v1/talk-requests", b);
    console.log(`P7 ${reply.statusCode}, ${reply.json().items?.length} items, ${reply.body.length} bytes`);
  });

  it("P8 time of the 404: held against unknown", async () => {
    const [a, b] = await people(2);
    const held = await stored(a!, b!, "pending", true);
    const unknown = newOpaqueId("treq");
    const took: Record<string, number[]> = { held: [], unknown: [] };
    for (let n = 0; n < 800; n++) {
      for (const [name, id] of n % 2 ? [["held", held], ["unknown", unknown]] : [["unknown", unknown], ["held", held]]) {
        const from = performance.now();
        await get(`/v1/talk-requests/${id}`, b);
        if (n > 50) took[name!]!.push(performance.now() - from);
      }
    }
    const at = (list: number[], q: number) => list.sort((x, y) => x - y)[Math.floor(list.length * q)]!.toFixed(3);
    console.log("P8 ms", Object.entries(took).map(([k, v]) => `${k} p25=${at(v, 0.25)} p50=${at(v, 0.5)} p75=${at(v, 0.75)}`).join("; "));
  });
});
