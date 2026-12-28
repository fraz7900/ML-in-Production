import { createHash, randomUUID } from "node:crypto";
import { EXISTING_ACCOUNT_HEADER, newOpaqueId } from "@yaarian/shared";
import type { PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { accountUsage } from "./auth/replace.js";
import * as database from "./db.js";
import { lockPairKeys, shown, transact } from "./db.js";
import { Delivery } from "./delivery.js";
import { expireRequests } from "./friends.js";
import { idleMedia } from "./pair-lock-harness.js";
import { eraseProfileStep } from "./safety/erase/profile-step.js";
import { eraseRequestStep, requestEraseLateSql, requestEraseWorkSql } from "./safety/erase/request-step.js";
import { callPeople, type Person } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const states = ["pending", "accepted", "declined", "cancelled", "expired"];
const cases = states.flatMap((status) => [false, true].map((held) => [status, held] as const));
const wire = ({ statusCode, body }: { statusCode: number; body: string }) => [statusCode, body];

describe.skipIf(skipDbTests)("friend requests end by the stored line", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, media: idleMedia });
    people = callPeople(app, suite.pool);
  });
  afterAll(async () => {
    try { await app?.close(); } finally { await suite?.close(); }
  });
  const sql = (query: string, args: unknown[] = []) => suite.pool.query(query, args);
  afterEach(async () => { await sql("DELETE FROM friend_requests"); });
  const step = () => eraseRequestStep(suite.pool);
  const line = (hours = 48) => sql("UPDATE erase_line SET line = now() - $1 * interval '1 hour'", [hours]);
  const action = (id: string, who: Person, name = "accept") =>
    people.send("POST", `/v1/friend-requests/${id}/actions`, who, { requestId: id, action: name });
  async function seed(status: string, held: boolean, hours: number, pair?: readonly [Person, Person]) {
    const [sender, recipient] = pair ?? [await people.person(), await people.person()];
    const ids = [sender.accountId, recipient.accountId];
    const id = newOpaqueId("freq");
    await sql(`INSERT INTO friend_requests (id, sender, recipient, status, held, intro_prompt_id, created_at, expires_at)
      SELECT $1,$2,$3,$4,$5,'new_here', expiry - interval '14 days', expiry
      FROM (SELECT now() - $6 * interval '1 hour' AS expiry) t`, [id, ...ids, status, held, hours]);
    return { id, ids, sender, recipient };
  }
  it.each(cases)("lists and acts on %s, held %s, only up to the line", async (status, held) => {
    await line();
    for (const hours of [47, 49]) {
      const { id, sender, recipient } = await seed(status, held, hours);
      const missing = newOpaqueId("freq");
      for (const who of [sender, recipient]) {
        const visible = hours === 47 && (who === sender || !held);
        const list = await people.send("GET", "/v1/friend-requests", who);
        expect(list.json<{ items: Array<{ id: string }> }>().items.some((item) => item.id === id)).toBe(visible);
        for (const name of ["accept", "decline", "cancel"]) {
          const absent = wire(await action(missing, who, name));
          expect(absent[0]).toBe(404);
          const reply = wire(await action(id, who, name));
          if (visible) expect(reply[0]).toBe(409);
          else expect(reply).toEqual(absent);
        }
      }
    }
  });

  it.each([false, true])("answers 404 after the pair wait, row removed %s", async (removed) => {
    await line(50);
    const { id, ids, recipient } = await seed("pending", false, 49);
    const reply = await people.whileHeld(
      (db) => lockPairKeys(db as PoolClient, ids, "exclusive"), () => action(id, recipient), async () => {
        await line();
        if (removed) expect(await step()).toBe("erased");
      },
    );
    expect(wire(reply)).toEqual(wire(await action(newOpaqueId("freq"), recipient)));
  });

  it("expires unknown rows silently and still tells for known rows", async () => {
    await line();
    const old = await seed("pending", false, 49);
    const known = await seed("pending", false, 47);
    await sql("DELETE FROM sessions WHERE account_id = $1", [old.ids[1]]);
    expect(await shown(suite.pool, old.ids[0]!, old.ids[1]!)).toBe(false);
    const deliver = Object.assign(vi.fn(), { required: vi.fn() });
    await transact(suite.pool, (db) => expireRequests(db, deliver, new Delivery(undefined)));
    expect(deliver.mock.calls.map(([audience]) => audience)).toEqual([known.ids]);
    expect((await sql("SELECT status FROM friend_requests WHERE id = $1", [old.id])).rows).toEqual([{ status: "expired" }]);
  });

  const usage = (ids: string[]) => Promise.all(ids.map((id) => accountUsage(suite.pool, id)));
  const state = (ids: string[], status: string) => sql(`UPDATE accounts SET status = $2,
    closed_at = CASE WHEN $2 = 'closed' THEN now() - interval '30 days' END,
    line_id = CASE WHEN $2 = 'closed' THEN COALESCE(line_id, gen_random_uuid()) ELSE line_id END,
    install_hash = CASE WHEN $2 = 'closed' THEN NULL ELSE install_hash END WHERE id = ANY($1)`, [ids, status]);
  const marks = async (ids: string[]) => (await sql("SELECT used FROM accounts WHERE id = ANY($1) ORDER BY id <> $2",
    [ids, ids[0]])).rows.map(({ used }) => used);
  it.each(cases)("preserves both usage answers for %s, held %s, through closing", async (status, held) => {
    await line();
    const pair = [await people.person(), await people.person()] as const;
    for (const accountStatus of ["active", "suspended", "closed"]) {
      const { ids } = await seed(status, held, 49, pair);
      await sql("UPDATE accounts SET used = 'no' WHERE id = ANY($1)", [ids]);
      await state(ids, accountStatus);
      const incoming = held ? "no" : status === "accepted" ? "reached" :
        status === "declined" && accountStatus !== "closed" ? "answered" : "no";
      const before = await usage(ids);
      expect(await step()).toBe("erased");
      expect(await usage(ids)).toEqual(before);
      expect(await marks(ids)).toEqual(["reached", incoming]);
      await state(ids, "closed");
      expect(await usage(ids)).toEqual([before[0], { used: incoming === "reached", recent: Number(incoming === "reached") }]);
    }
  });
  it.each([[47, 46], [49, 50], [49, 48], [61, 62]])("checks both clocks at %i with line age %i", async (hours, cutoff) => {
    await line(cutoff);
    const { id, ids } = await seed("pending", false, hours);
    await sql("UPDATE accounts SET used = 'reached' WHERE id = $1", [ids[1]]);
    const due = hours >= 48 && hours > cutoff;
    expect((await sql(`SELECT ${requestEraseWorkSql} AS due, ${requestEraseLateSql} AS late`)).rows)
      .toEqual([{ due, late: hours >= 60 }]);
    expect(await step()).toBe(due ? "erased" : "nothing_due");
    expect(await marks(ids)).toEqual([due ? "reached" : "no", "reached"]);
    expect((await sql("SELECT 1 FROM friend_requests WHERE id = $1", [id])).rowCount).toBe(due ? 0 : 1);
  });
  it("keeps the replacement question and all three used accounts after erasure", async () => {
    const installId = randomUUID();
    const register = () => people.send("POST", "/v1/accounts", undefined, {
      installId, handle: "request_replacement", clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true,
    });
    await line();
    const living = await seed("expired", true, 49);
    await sql("UPDATE accounts SET install_hash = $2, line_id = gen_random_uuid() WHERE id = $1",
      [living.ids[0], createHash("sha256").update(installId).digest("hex")]);
    expect(await step()).toBe("erased");
    expect((await register()).headers[EXISTING_ACCOUNT_HEADER.toLowerCase()]).toEqual(expect.any(String));
    for (let at = 0; at < 2; at++) {
      const { ids } = await seed("declined", false, 49);
      await state([ids[0]!], "closed");
      await sql("UPDATE accounts SET line_id = (SELECT line_id FROM accounts WHERE id = $2) WHERE id = $1", [ids[0], living.ids[0]]);
      expect(await step()).toBe("erased");
    }
    expect(wire(await register())).toEqual([429, '{"error":"rate_limited"}']);
  });
  it.each([false, true])("preserves usage across profile erasure in both orders, profile first %s", async (first) => {
    await line();
    const { ids } = await seed("accepted", false, 49);
    const profile = ids[1]!;
    await state([profile], "closed");
    await sql("UPDATE accounts SET profile_set = true WHERE id = $1", [profile]);
    if (first) expect(await eraseProfileStep(suite.pool, profile)).toBe(true);
    expect(await step()).toBe("erased");
    if (!first) expect(await eraseProfileStep(suite.pool, profile)).toBe(true);
    expect(await marks(ids)).toEqual(["reached", "reached"]);
  });

  it("skips already raised account rows and replays safely beside a second step", async () => {
    await line();
    const { ids } = await seed("declined", true, 49);
    await sql("UPDATE accounts SET used = 'reached' WHERE id = ANY($1)", [ids]);
    await transact(suite.pool, async (db) => {
      await db.query("SELECT id FROM accounts WHERE id = ANY($1) FOR NO KEY UPDATE", [ids]);
      expect(await Promise.all([step(), step()])).toContain("erased");
    });
    expect(await step()).toBe("nothing_due");
    expect(await marks(ids)).toEqual(["reached", "reached"]);
  });

  it("retries a concurrent deletion of a different due request sharing an unmarked account", async () => {
    await line();
    const first = await seed("accepted", false, 50);
    const second = await seed("accepted", false, 49, [first.sender, await people.person()]);
    const younger = (await sql("SELECT * FROM friend_requests WHERE id = $1", [(await seed("pending", false, 1)).id])).rows;
    let resume = false;
    const read = database.one;
    const spy = vi.spyOn(database, "one").mockImplementation(async (db, statement, args) => {
      if (args?.[0] === first.id && statement.endsWith("FOR UPDATE NOWAIT")) await vi.waitUntil(() => resume, { interval: 5 });
      return read(db, statement, args);
    });
    const running = step();
    try {
      await vi.waitUntil(() => spy.mock.calls.some(([, , args]) => args?.[0] === first.id), { interval: 5 });
      expect(await marks([...first.ids, second.ids[1]!])).toEqual(["no", "no", "no"]);
      await sql("UPDATE friend_requests SET expires_at = now() - interval '51 hours' WHERE id = $1", [second.id]);
      expect(await step()).toBe("try_again");
    } finally { resume = true; spy.mockRestore(); }
    expect(await running).toBe("erased");
    expect(await step()).toBe("erased");
    expect((await sql("SELECT * FROM friend_requests")).rows).toEqual(younger);
  });

  it("rolls back the usage mark when the final delete loses eligibility", async () => {
    await line();
    const { id, ids } = await seed("pending", false, 49);
    await sql(`CREATE FUNCTION recede_line() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN UPDATE erase_line SET line = now() - interval '50 hours'; RETURN NEW; END $$;
      CREATE TRIGGER recede_line BEFORE UPDATE OF used ON accounts FOR EACH ROW EXECUTE FUNCTION recede_line()`);
    try {
      expect(await step()).toBe("nothing_due");
      expect(await marks(ids)).toEqual(["no", "no"]);
      expect((await sql("SELECT 1 FROM friend_requests WHERE id = $1", [id])).rowCount).toBe(1);
    } finally { await sql("DROP TRIGGER recede_line ON accounts"); }
  });

  it("erases an accepted request without touching an opening question, chat, or a younger request", async () => {
    await line();
    const [a, b, c] = [await people.person(), await people.person(), await people.person()];
    const created = await people.send("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "ask_tea" });
    const { id } = created.json<{ id: string }>();
    const { friendship } = (await action(id, b)).json<{ friendship: { id: string; opener: object } }>();
    expect(friendship.opener).toBeDefined();
    expect((await people.send("POST", `/v1/friendships/${friendship.id}/messages`, a,
      { friendshipId: friendship.id, text: "hello" })).statusCode).toBe(201);
    const younger = await people.askFriend(c, a);
    const snapshot = () => sql(`SELECT (SELECT row_to_json(f) FROM friendships f WHERE id = $1) AS friendship,
      (SELECT json_agg(m ORDER BY id) FROM messages m WHERE friendship_id = $1) AS messages,
      (SELECT row_to_json(r) FROM friend_requests r WHERE id = $2) AS younger`, [friendship.id, younger.id]);
    const before = (await snapshot()).rows;
    await sql("UPDATE friend_requests SET expires_at = now() - interval '49 hours' WHERE id = $1", [id]);
    expect(await step()).toBe("erased");
    expect((await snapshot()).rows).toEqual(before);
    await sql("UPDATE friend_requests SET expires_at = now() - interval '49 hours' WHERE id = $1", [younger.id]);
    expect(await step()).toBe("erased");
    expect((await people.askFriend(c, a)).id).not.toBe(younger.id);
  });
});
