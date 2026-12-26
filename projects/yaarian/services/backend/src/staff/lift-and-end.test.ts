// T-053 K2f: a lift never saves a live call, and no suspension starts after its own end (F-T-053-401, 402).
import { setTimeout as delay } from "node:timers/promises";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../app.js";
import { mustEndPasses } from "../calls/must-end.js";
import { Delivery } from "../delivery.js";
import { RateLimiter } from "../limits.js";
import { idleMedia } from "../pair-lock-harness.js";
import type { Services } from "../services.js";
import { callPeople } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { ban, lift, suspend, type DecisionServices } from "./decide.js";

describe.skipIf(skipDbTests)("T-053 K2f: a lift and a live call, a suspension and its end", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let services: DecisionServices;
  let pass: () => Promise<void>;
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
  const RULES = { reason: "rules", until: "until_lifted" } as const;
  const account = async (id: string) => (await sql("SELECT status FROM accounts WHERE id = $1", [id]))[0].status as string;
  const lines = async (id: string) =>
    (await sql("SELECT action FROM staff_log WHERE account_id = $1 ORDER BY n", [id])).map((line) => line.action);
  const state = async (id: string) => (await sql("SELECT state FROM calls WHERE id = $1", [id]))[0].state as string;

  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia,
      log: () => undefined });
    await app.ready();
    people = callPeople(app, suite.pool);
    services = { pool: suite.pool, delivery: new Delivery(undefined) };
    pass = mustEndPasses({ ...services, config: suite.config, media: idleMedia } as unknown as Services,
      new AbortController().signal);
    await sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  }, 60_000);
  afterAll(async () => {
    await app?.close();
    await suite?.close();
    vi.restoreAllMocks();
  }, 20_000);

  // Somebody else holds the call's row, so that the pass cannot end the call yet.
  async function whileCallHeld(callId: string, work: () => Promise<void>): Promise<void> {
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [callId]);
      await work();
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  }

  it.each(["suspend", "ban"] as const)("lifts no %s while a call of the person is live, and after it is ended", async (word) => {
    const call = await people.practiceCall();
    const id = call.caller.accountId;
    await whileCallHeld(call.id, async () => {
      const barred = word === "ban" ? await ban(services, "s1", id, { reason: "rules" })
        : await suspend(services, "s1", id, RULES);
      expect(barred).toEqual({ answer: "done" });
      await pass();
      expect(await lift(services, "s2", id)).toEqual({ answer: "call_ending" });
    });
    expect([await account(id), await lines(id)]).toEqual([word === "ban" ? "banned" : "suspended", [word]]);
    await pass();
    expect(await state(call.id)).toBe("ended");
    expect(await lift(services, "s2", id)).toEqual({ answer: "done" });
  });

  it("refuses for a ringing call of the person, called or calling", async () => {
    const call = await people.friendCall("ringing");
    const id = call.callee.accountId;
    expect(await suspend(services, "s1", id, RULES)).toEqual({ answer: "done" });
    expect(await state(call.id)).toBe("ringing");
    expect(await lift(services, "s1", id)).toEqual({ answer: "call_ending" });
    await pass();
    expect(await lift(services, "s1", id)).toEqual({ answer: "done" });
  });

  it("answers bad_end, and stores nothing, when the end passes while the suspension waits", async () => {
    const id = (await people.person()).accountId;
    const [{ until }] = await sql("SELECT clock_timestamp() + interval '600 milliseconds' AS until");
    const answer = await people.whileHeld(
      (db) => db.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [id]),
      () => suspend(services, "s1", id, { reason: "rules", until: until as Date }),
      () => delay(900));
    expect([answer, await account(id), await lines(id)]).toEqual([{ answer: "bad_end" }, "active", []]);
  });
});
