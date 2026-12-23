// T-036 acceptance tests 1-4 and 6: a chat report keeps a copy of the reported message (its text and sent time), taken by
// the read that proves the message belongs to the pair and was sent by the reported person. The copy is sensitive: it
// reaches no reply and no log line, also when the INSERT fails and Postgres puts values into its error.
import { randomUUID } from "node:crypto";

import { CHAT_MESSAGE_MAX_LENGTH, ChatMessage, newOpaqueId, RegisterResponse } from "@yaarian/shared";
import { Client, type QueryConfig } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { orderedPair } from "./friends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

type User = RegisterResponse;

describe.skipIf(skipDbTests)("a report keeps the reported message", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  const logLines: string[] = [];
  let counter = 0;

  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildApp({ ...db, log: (line) => logLines.push(line) });
    await app.ready();
  }, 40_000);

  afterAll(async () => {
    await app?.close();
    await db?.close();
  });

  function send(method: "GET" | "POST", url: string, user: User, payload?: object) {
    return app.inject({ method, url, headers: { authorization: `Bearer ${user.sessionToken}` }, ...(payload ? { payload } : {}) });
  }

  async function user(): Promise<User> {
    const response = await app.inject({ method: "POST", url: "/v1/accounts", remoteAddress: `10.0.${Math.floor(++counter / 250)}.${counter % 250}`,
      payload: { installId: randomUUID(), handle: `proof_${counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    expect(response.statusCode).toBe(201);
    return RegisterResponse.parse(response.json());
  }

  async function friends(a: User, b: User): Promise<string> {
    const request = await send("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "new_here" });
    expect(request.statusCode).toBe(201);
    const requestId = request.json<{ id: string }>().id;
    expect((await send("POST", `/v1/friend-requests/${requestId}/actions`, b, { requestId, action: "accept" })).statusCode).toBe(200);
    const { rows } = await db.pool.query<{ id: string }>(
      "SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2 AND removed_at IS NULL", orderedPair(a.accountId, b.accountId));
    return rows[0]!.id;
  }

  async function chat(from: User, friendshipId: string, text: string): Promise<ChatMessage> {
    const response = await send("POST", `/v1/friendships/${friendshipId}/messages`, from, { friendshipId, text });
    expect(response.statusCode).toBe(201);
    return ChatMessage.parse(response.json());
  }

  async function pair() {
    const [reporter, target] = [await user(), await user()];
    return { reporter, target, friendshipId: await friends(reporter, target) };
  }

  const report = (reporter: User, target: User, data: object) =>
    send("POST", "/v1/reports", reporter, { targetAccountId: target.accountId, category: "harassment", ...data });

  const evidence = async (reporter: User) => (await db.pool.query<{ context: string; evidence_text: string | null; evidence_sent_at: Date | null }>(
    "SELECT context, evidence_text, evidence_sent_at FROM reports WHERE reporter = $1 ORDER BY context", [reporter.accountId])).rows;

  // Test 1: the sent time is compared inside Postgres, so a copy that lost the microseconds fails.
  it.each([
    ["a short message", "stop messaging me"],
    ["the longest allowed message", "x".repeat(CHAT_MESSAGE_MAX_LENGTH)],
    ["the longest message in Urdu", "ع".repeat(CHAT_MESSAGE_MAX_LENGTH)],
    ["the longest message in emoji", "🔪".repeat(CHAT_MESSAGE_MAX_LENGTH / 2)],
    ["Urdu and emoji with quotes and line breaks", "مجھے معلوم ہے تم کہاں رہتے ہو 😡 👨‍👩‍👧‍👦\n\"'\\ دوسری سطر"],
  ])("stores the exact text and sent time of %s", async (_name, text) => {
    const { reporter, target, friendshipId } = await pair();
    const message = await chat(target, friendshipId, text);
    expect(message.text).toBe(text);
    await db.pool.query("UPDATE messages SET sent_at = '2026-12-01T10:00:00.123456Z' WHERE id = $1", [message.id]);
    expect((await report(reporter, target, { context: "chat", messageId: message.id })).statusCode).toBe(204);
    const { rows } = await db.pool.query(`
      SELECT r.evidence_text AS text, r.evidence_sent_at = m.sent_at AS same_time
      FROM reports r JOIN messages m ON m.id = r.message_id WHERE r.reporter = $1`, [reporter.accountId]);
    expect(rows).toEqual([{ text, same_time: true }]);
  });

  // Test 2, and "only the reported message is copied".
  it("keeps the original text after the message changes, and copies nothing around it", async () => {
    const { reporter, target, friendshipId } = await pair();
    await chat(target, friendshipId, "neighbour-before");
    const reported = await chat(target, friendshipId, "the reported words");
    await chat(reporter, friendshipId, "neighbour-from-reporter");
    await chat(target, friendshipId, "neighbour-after");
    expect((await report(reporter, target, { context: "chat", messageId: reported.id, text: "my own note" })).statusCode).toBe(204);
    await db.pool.query("UPDATE messages SET text = 'edited away', sent_at = sent_at + interval '1 hour' WHERE id = $1", [reported.id]);
    expect(await evidence(reporter)).toEqual([
      { context: "chat", evidence_text: "the reported words", evidence_sent_at: new Date(reported.sentAt) },
    ]);
    const { rows } = await db.pool.query<{ row: string }>("SELECT r::text AS row FROM reports r WHERE reporter = $1", [reporter.accountId]);
    expect(rows[0]!.row).not.toMatch(/neighbour|edited away/);
  });

  // F-T-036-1: the copy is what the checking read returned. The message changes as soon as that read's rows arrive, so a
  // copy taken by any later read (a second query, or a subquery of the INSERT) holds the edited text.
  it("keeps what the check saw when the message changes before the INSERT", async () => {
    const { reporter, target, friendshipId } = await pair();
    const message = await chat(target, friendshipId, "seen by the check");
    const query = Client.prototype.query as unknown as (this: Client, ...args: unknown[]) => Promise<unknown>;
    let changed = false;
    const spy = vi.spyOn(Client.prototype, "query").mockImplementation(function (this: Client, ...args: unknown[]) {
      const result = query.apply(this, args);
      const sql = typeof args[0] === "string" ? args[0] : (args[0] as QueryConfig).text;
      if (changed || !/\bFROM\s+messages\b/i.test(sql)) return result;
      changed = true;
      return result.then(async (rows) => {
        await db.pool.query("UPDATE messages SET text = 'edited', sent_at = sent_at + interval '1 hour' WHERE id = $1", [message.id]);
        return rows;
      });
    } as never);
    try {
      expect((await report(reporter, target, { context: "chat", messageId: message.id })).statusCode).toBe(204);
    } finally {
      spy.mockRestore();
    }
    expect(changed, "the checking read was reached").toBe(true);
    expect((await db.pool.query("SELECT text FROM messages WHERE id = $1", [message.id])).rows).toEqual([{ text: "edited" }]);
    expect(await evidence(reporter)).toEqual([
      { context: "chat", evidence_text: "seen by the check", evidence_sent_at: new Date(message.sentAt) },
    ]);
  });

  // F-T-036-2: the message read takes no row lock. Another connection holds the strongest one. Only the INSERT, whose
  // foreign-key check needs the row, may wait for it; a read with any row lock would wait first.
  it("takes no row lock on the reported message", async () => {
    const { reporter, target, friendshipId } = await pair();
    const message = await chat(target, friendshipId, "held words");
    const holder = await db.pool.connect();
    try {
      await holder.query("BEGIN");
      const { rows } = await holder.query<{ pid: number }>(
        "SELECT pg_backend_pid() AS pid FROM messages WHERE id = $1 FOR UPDATE", [message.id]);
      const reply = report(reporter, target, { context: "chat", messageId: message.id }).then((response) => response);
      const waiting = await vi.waitFor(async () => {
        const blocked = await db.pool.query<{ query: string }>(
          "SELECT query FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [rows[0]!.pid]);
        expect(blocked.rows).toHaveLength(1);
        return blocked.rows[0]!.query;
      }, 5_000);
      expect(waiting.trim()).toMatch(/^INSERT INTO reports/);
      await holder.query("COMMIT");
      expect((await reply).statusCode).toBe(204);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  });

  it("copies the message also when the reporter blocked the sender first", async () => {
    const { reporter, target, friendshipId } = await pair();
    const message = await chat(target, friendshipId, "said before the block");
    expect((await send("POST", "/v1/blocks", reporter, { accountId: target.accountId })).statusCode).toBe(204);
    expect((await report(reporter, target, { context: "chat", messageId: message.id })).statusCode).toBe(204);
    expect((await evidence(reporter)).map((row) => row.evidence_text)).toEqual(["said before the block"]);
  });

  // Test 3.
  it("has no evidence on a profile report, a call report or a chat report without a message", async () => {
    const { reporter, target, friendshipId } = await pair();
    await chat(target, friendshipId, "never reported");
    const callId = newOpaqueId("call");
    await db.pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
      VALUES ($1,$2,$3,$4,'ended',now(),now())`, [callId, friendshipId, target.accountId, reporter.accountId]);
    for (const data of [{ context: "profile" }, { context: "call", callId }, { context: "chat" }]) {
      expect((await report(reporter, target, data)).statusCode).toBe(204);
    }
    const none = { evidence_text: null, evidence_sent_at: null };
    expect(await evidence(reporter)).toEqual([
      { context: "call", ...none }, { context: "chat", ...none }, { context: "profile", ...none },
    ]);
  });

  it("refuses a half-filled row, and evidence without a message", async () => {
    const { reporter, target, friendshipId } = await pair();
    const message = await chat(target, friendshipId, "proof");
    const insert = (messageId: string | null, text: string | null, sentAt: string | null) => db.pool.query(`
      INSERT INTO reports (id, reporter, target, context, category, message_id, evidence_text, evidence_sent_at, created_at, retain_until)
      VALUES ($1,$2,$3,'chat','other',$4,$5,$6,now(),now() + interval '30 days')`,
    [newOpaqueId("rpt"), reporter.accountId, target.accountId, messageId, text, sentAt]);
    const refused = { code: "23514", constraint: "reports_evidence_check" };
    await expect(insert(message.id, "proof", null)).rejects.toMatchObject(refused);
    await expect(insert(message.id, null, message.sentAt)).rejects.toMatchObject(refused);
    await expect(insert(null, "proof", message.sentAt)).rejects.toMatchObject(refused);
    await expect(insert(message.id, "proof", message.sentAt)).resolves.toMatchObject({ rowCount: 1 });
    await expect(insert(message.id, null, null)).resolves.toMatchObject({ rowCount: 1 });
  });

  // Test 4: each refused message really exists (except the unknown id), so only the route's checks keep it out.
  it("answers 404 for a message of another pair, from the reporter or unknown, and stores nothing", async () => {
    const { reporter, target, friendshipId } = await pair();
    const third = await user();
    const otherPair = await friends(target, third);
    const toThird = await chat(target, otherPair, "said to somebody else");
    const own = await chat(reporter, friendshipId, "my own message");
    for (const messageId of [toThird.id, own.id, newOpaqueId("msg")]) {
      const response = await report(reporter, target, { context: "chat", messageId });
      expect({ status: response.statusCode, body: response.json() }).toEqual({ status: 404, body: { error: "not_found" } });
    }
    expect(await evidence(reporter)).toEqual([]);
  });

  // Test 6. Every way out of the process that the backend has or could grow is collected while `run` runs.
  async function captured(run: () => Promise<void>): Promise<string> {
    const output: string[] = [];
    const collect = (...args: unknown[]) => { output.push(args.map(String).join(" ")); };
    const spies = (["log", "info", "warn", "error", "debug"] as const)
      .map((method) => vi.spyOn(console, method).mockImplementation(collect));
    for (const stream of [process.stdout, process.stderr]) {
      const write = stream.write.bind(stream);
      spies.push(vi.spyOn(stream, "write").mockImplementation(((...args: Parameters<typeof write>) => {
        output.push(String(args[0]));
        return write(...args);
      }) as typeof write) as never);
    }
    const first = logLines.length;
    try {
      await run();
      // onResponse, which writes the request line, runs after inject resolves.
      await vi.waitFor(() => expect(logLines.slice(first).join("")).toContain('"route":"/v1/reports"'));
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
    return [...logLines, ...output].join("\n");
  }

  it("puts the message text in no reply and no log line when the report succeeds", async () => {
    const { reporter, target, friendshipId } = await pair();
    const message = await chat(target, friendshipId, "secret-words-ok");
    const output = await captured(async () => {
      const response = await report(reporter, target, { context: "chat", messageId: message.id });
      expect({ status: response.statusCode, body: response.body }).toEqual({ status: 204, body: "" });
      expect(JSON.stringify(response.headers)).not.toContain("secret-words");
    });
    expect(output).not.toContain("secret-words");
    expect((await evidence(reporter)).map((row) => row.evidence_text)).toEqual(["secret-words-ok"]);
  });

  it.each([
    ["a CHECK violation, whose detail prints the failing row",
      "ALTER TABLE reports ADD CONSTRAINT zz_fail CHECK (evidence_text IS NULL) NOT VALID",
      "ALTER TABLE reports DROP CONSTRAINT zz_fail"],
    ["an error whose message and detail are the text",
      `CREATE FUNCTION zz_leak() RETURNS trigger LANGUAGE plpgsql AS $$
       BEGIN RAISE EXCEPTION USING MESSAGE = NEW.evidence_text, DETAIL = NEW.evidence_text; END; $$;
       CREATE TRIGGER zz_leak BEFORE INSERT ON reports FOR EACH ROW EXECUTE FUNCTION zz_leak()`,
      "DROP TRIGGER zz_leak ON reports; DROP FUNCTION zz_leak()"],
  ])("puts the message text in no reply and no log line when the INSERT fails with %s", async (_name, broken, repair) => {
    const { reporter, target, friendshipId } = await pair();
    const message = await chat(target, friendshipId, "secret-words-fail");
    await db.pool.query(broken);
    try {
      // Positive control: this failure really carries the text in the database error.
      const failure = await db.pool.query(`
        INSERT INTO reports (id, reporter, target, context, category, message_id, evidence_text, evidence_sent_at, created_at, retain_until)
        SELECT $1,$2,$3,'chat','other',id,text,sent_at,now(),now() + interval '30 days' FROM messages WHERE id = $4`,
      [newOpaqueId("rpt"), reporter.accountId, target.accountId, message.id])
        .then(() => undefined, (error: unknown) => error as { detail?: string });
      expect(failure?.detail).toContain("secret-words-fail");
      const output = await captured(async () => {
        const response = await report(reporter, target, { context: "chat", messageId: message.id });
        expect({ status: response.statusCode, body: response.body }).toEqual({ status: 500, body: '{"error":"internal"}' });
        expect(JSON.stringify(response.headers)).not.toContain("secret-words");
      });
      expect(output).not.toContain("secret-words");
    } finally {
      await db.pool.query(repair);
    }
    expect(await evidence(reporter)).toEqual([]);
  });
});
