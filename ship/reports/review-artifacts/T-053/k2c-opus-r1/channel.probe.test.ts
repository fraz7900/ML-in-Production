// The channel: times beside a block's; a maintenance pool without a free connection, with a sign-out, a second decision and a
// call meanwhile; a pool that stays busy; a flood of decisions; a failing pass; a stored request the contract does not know.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ban, suspend } from "@src/staff/decide.js";
import { ENDED_CHANNEL } from "@src/staff/tell.js";

import { delay, kit, RULES, say, type Kit } from "./kit.js";

describe("the channel", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit({ poolMax: 8 }); });
  afterAll(async () => { await k?.close(); });
  const state = async (id: string) => (await k.sql("SELECT state FROM calls WHERE id = $1", [id]))[0].state as string;
  const sorted = (all: number[]) => [...all].sort((a, b) => a - b).join();

  it("takes about as long as after a block (20 each)", async () => {
    const took: { block: number[]; decision: number[] } = { block: [], decision: [] };
    for (let n = 0; n < 20; n++) {
      for (const way of ["block", "decision"] as const) {
        const [gone, other] = await k.two();
        await k.people.askFriend(gone, other);
        const ear = await k.listen(other, gone);
        await delay(20);
        ear.told.length = 0;
        const began = performance.now();
        await (way === "block" ? k.people.block(gone, other) : suspend(k.services, "s1", gone.accountId, RULES));
        await k.until(() => ear.told.length > 0);
        took[way].push(Math.round(performance.now() - began));
        ear.socket.terminate();
      }
    }
    say("TIMES", { block: sorted(took.block), decision: sorted(took.decision) });
  });

  it("tells the other after a busy pool, and says what waits meanwhile", async () => {
    const [gone, other] = await k.two();
    await k.people.askFriend(gone, other);
    const [second, asked] = await k.two();
    await k.people.askFriend(second, asked);
    const call = await k.people.friendCall("accepted");
    const [leaver, any] = await k.two();
    const ears = { other: await k.listen(other, gone), asked: await k.listen(asked, second), caller: await k.listen(call.caller, call.callee), leaver: await k.listen(leaver, any) };
    await delay(200);
    ears.other.told.length = 0; ears.asked.told.length = 0; ears.caller.told.length = 0;
    const from = k.logs.length;
    const held = await Promise.all([0, 1, 2].map(() => k.pools.maintenance.connect()));
    const began = Date.now();
    await suspend(k.services, "s1", gone.accountId, RULES);
    await suspend(k.services, "s1", second.accountId, RULES);
    await suspend(k.services, "s1", call.callee.accountId, RULES);
    const out = Date.now();
    await k.people.send("DELETE", "/v1/session", leaver);
    const signedOut = await k.until(() => ears.leaver.state.closed !== 0) < 0 ? -1 : Date.now() - out;
    await delay(Math.max(0, 4_000 - (Date.now() - began)));
    const freed = Date.now();
    for (const one of held) one.release();
    await k.until(() => ears.other.told.length > 0 && ears.asked.told.length > 0 && ears.caller.told.length > 0, 9_000);
    say("BUSY 4 s", { signedOut, first: (ears.other.told[0]?.at ?? 0) - freed, second: (ears.asked.told[0]?.at ?? 0) - freed, call: (ears.caller.told[0]?.at ?? 0) - freed,
      logs: [...new Set(k.logs.slice(from))].slice(0, 8) });
    expect([ears.other.told.length, ears.asked.told.length]).toEqual([1, 1]);
    for (const ear of Object.values(ears)) ear.socket.terminate();
  });

  it("gives up after three tries, says so, and goes on with the next", async () => {
    const [gone, other] = await k.two();
    await k.people.askFriend(gone, other);
    const ear = await k.listen(other, gone);
    await delay(100);
    ear.told.length = 0;
    const from = k.logs.length;
    const held = await Promise.all([0, 1, 2].map(() => k.pools.maintenance.connect()));
    const began = Date.now();
    await suspend(k.services, "s1", gone.accountId, RULES);
    const warned = await k.until(() => k.logs.slice(from).some((line) => line.includes("delivery_dropped")), 15_000);
    for (const one of held) one.release();
    const [late, waits] = await k.two();
    await k.people.askFriend(late, waits);
    const next = await k.listen(waits, late);
    await delay(50);
    next.told.length = 0;
    const since = Date.now();
    await suspend(k.services, "s1", late.accountId, RULES);
    await k.until(() => next.told.length > 0);
    say("GIVES UP", { warned, all: Date.now() - began, lost: ear.told.length, next: Date.now() - since, resync: (await k.get(other, gone, "/v1/friend-requests")).slice(0, 80) });
    expect(warned).toBeGreaterThan(0);
    ear.socket.terminate(); next.socket.terminate();
  });

  it("ends the calls of sixty people decided at once, with a flood of the word beside it", async () => {
    const calls = [];
    for (let n = 0; n < 60; n++) calls.push(await k.people.friendCall("accepted"));
    const [leaver, any] = await k.two();
    const ear = await k.listen(leaver, any);
    const began = Date.now();
    const decisions = Promise.all(calls.map(({ callee }) => suspend(k.services, "s1", callee.accountId, RULES).then((x) => x.answer)));
    await k.sql("SELECT pg_notify($1, 'decided' || CASE WHEN n % 2 = 0 THEN '' ELSE repeat(' ', n) END) FROM generate_series(1, 2000) n", [ENDED_CHANNEL]);
    const answers = await decisions;
    const decided = Date.now() - began;
    await k.people.send("DELETE", "/v1/session", leaver);
    const signedOut = await k.until(() => ear.state.closed !== 0);
    const ended = await k.until(async () => (await Promise.all(calls.map(({ id }) => state(id)))).every((x) => x === "ended"), 15_000);
    say("SIXTY", { answers: answers.reduce<Record<string, number>>((all, x) => ({ ...all, [x]: (all[x] ?? 0) + 1 }), {}), decided, signedOut, endedAfter: ended, all: Date.now() - began });
    expect(ended).toBeGreaterThanOrEqual(0);
  });

  it("goes on after a pass that failed: the ordinary turn and the next decision", async () => {
    const [first, second] = [await k.people.friendCall("accepted"), await k.people.friendCall("accepted")];
    const from = k.logs.length;
    // The end of the first call fails in the database, whoever tries it.
    await k.sql(`CREATE FUNCTION k2c_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${first.id}' AND NEW.state = 'ended' THEN RAISE 'planted'; END IF; RETURN NEW; END $$`);
    await k.sql("CREATE TRIGGER k2c_fail BEFORE UPDATE ON calls FOR EACH ROW EXECUTE FUNCTION k2c_fail()");
    try {
      await suspend(k.services, "s1", first.callee.accountId, RULES);
      await delay(400);
      expect(await state(first.id)).toBe("accepted");
      const began = Date.now();
      await suspend(k.services, "s1", second.callee.accountId, RULES);
      const next = await k.until(async () => await state(second.id) === "ended");
      say("FAILING", { next, took: Date.now() - began, logs: [...new Set(k.logs.slice(from))].slice(0, 6) });
      expect(next).toBeLessThan(1_000);
    } finally {
      await k.sql("DROP TRIGGER k2c_fail ON calls");
      await k.sql("DROP FUNCTION k2c_fail");
    }
    const ordinary = await k.until(async () => await state(first.id) === "ended", 8_000);
    say("ORDINARY TURN", ordinary);
    expect(ordinary).toBeGreaterThanOrEqual(0);
  });

  it("logs nothing of a person when a stored request is unknown to the contract, after a block, a closing and a decision", async () => {
    const got: Record<string, unknown> = {};
    for (const way of ["block", "ban", "closing"] as const) {
      const [gone, odd] = await k.two();
      const [other] = await k.two();
      await k.people.askFriend(odd, gone);
      if (way !== "block") await k.people.askFriend(other, gone);
      await k.sql("UPDATE friend_requests SET intro_prompt_id = 'retired_prompt' WHERE sender = $1", [odd.accountId]);
      const ear = await k.listen(other, gone);
      const oddEar = await k.listen(odd, gone);
      await delay(100);
      ear.told.length = 0; oddEar.told.length = 0;
      const from = k.logs.length;
      const answer = way === "block" ? (await k.people.block(gone, odd)).statusCode
        : way === "ban" ? (await ban(k.services, "s1", gone.accountId, { reason: "rules" })).answer
          : (await (await k.people.closing(gone))()).statusCode;
      await delay(700);
      const lines = k.logs.slice(from);
      const ids = [gone, odd, other].flatMap((x) => [x.accountId, x.sessionToken]);
      got[way] = { answer, statuses: await k.sql("SELECT status FROM friend_requests WHERE recipient = $1", [gone.accountId]), other: ear.told.length, odd: oddEar.told.length,
        lines: [...new Set(lines.map((line) => line.replace(/"time":[^,}]+,?/, "").replace(/"reqId":[^,}]+,?/, "")))].slice(0, 6), names: lines.some((line) => ids.some((id) => line.includes(id)) || /retired_prompt|freq_|end_\d/.test(line)) };
      ear.socket.terminate(); oddEar.socket.terminate();
    }
    say("REFUSED ROW", got);
    for (const one of Object.values(got)) expect((one as { names: boolean }).names).toBe(false);
  });
});
