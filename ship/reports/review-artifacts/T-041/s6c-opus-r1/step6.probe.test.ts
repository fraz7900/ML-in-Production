// Step 6: each fact that changes while the INSERT waits, on unchanged code; and that nobody hears of an uncommitted yes.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { Delivery } from "@src/delivery.js";
import { RateLimiter } from "@src/limits.js";
import { isolatedDatabase } from "@src/test-db.js";
import { seedPracticeCall } from "@src/test-practice-call.js";

import { act, callsOf, persons, server, sleep, statusOf, stored, transaction, waits, type Server, type Suite } from "./kit.js";

describe("step 6", () => {
  let suite: Suite;
  let on: Server;
  const events: string[] = [];
  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const send = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
      if (body.type === "talk.request.updated") events.push(body.request.id);
      return send.call(this, accounts, body, ...rest);
    });
    suite = await isolatedDatabase();
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    on = server(suite, "step6");
  });
  afterAll(async () => { await on?.close(); await suite?.close(); vi.restoreAllMocks(); });

  const set = (what: string) => (id: string) => suite.pool.query(`UPDATE accounts SET ${what} WHERE id = $1`, [id]);
  const bar = (id: string) => suite.pool.query("INSERT INTO call_kind_restrictions (account_id, kind) VALUES ($1, 'practice')", [id]);
  it.each<[string, "a" | "b", (id: string, other: string) => Promise<unknown>, string]>([
    ["A blocks", "a", (id, other) => suite.pool.query("INSERT INTO blocks VALUES ($1, $2)", [id, other]), "not_available"],
    ["A barred", "a", bar, "not_available"], ["B barred", "b", bar, "practice_off"],
    ["A email", "a", set("email_confirmed_at = NULL"), "not_available"], ["B email", "b", set("email_confirmed_at = NULL"), "email_not_confirmed"],
    ["A language", "a", set("languages = '{fr}'"), "not_available"], ["B language", "b", set("languages = '{fr}'"), "not_available"],
    ["A signs out", "a", (id) => suite.pool.query("DELETE FROM sessions WHERE account_id = $1", [id]), "not_available"],
    ["A not adult", "a", set("declared_adult = false"), "not_available"],
  ])("%s", async (_, who, change, word) => {
    const [a, b, x] = await persons(suite, on, 3);
    const id = await stored(suite, a!, b!);
    const end = await transaction(suite.pool, (db) => seedPracticeCall(db as never, b!.accountId, x!.accountId));
    const saying = act(on, b!, id, "accept").then((r) => [r.statusCode, r.json().error]);
    await waits(suite, on);
    const [one, two] = who === "a" ? [a!, b!] : [b!, a!];
    await change(one.accountId, two.accountId);
    await end("ROLLBACK");
    expect(await saying).toEqual([409, word]);
    await sleep(30);
    expect([await statusOf(suite, id), await callsOf(suite, id), events.includes(id)]).toEqual(["pending", [], false]);
  });

  it("a yes whose COMMIT fails tells nobody", async () => {
    const [a, b] = await persons(suite, on, 2);
    const id = await stored(suite, a!, b!);
    await suite.pool.query(`CREATE FUNCTION no_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE 'no_commit'; END $$;
      CREATE CONSTRAINT TRIGGER no_commit AFTER UPDATE ON talk_requests DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION no_commit()`);
    const reply = await act(on, b!, id, "accept");
    await suite.pool.query("DROP TRIGGER no_commit ON talk_requests; DROP FUNCTION no_commit()");
    await sleep(50);
    expect([reply.statusCode, await statusOf(suite, id), await callsOf(suite, id), events.includes(id)]).toEqual([500, "pending", [], false]);
  });
});
