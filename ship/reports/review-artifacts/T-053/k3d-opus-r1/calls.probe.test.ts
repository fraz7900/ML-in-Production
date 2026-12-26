// F-T-053-401 and 402 again (the scenes of the second reviewer's review.mts and deadline.mts), and what is left of them.
import { afterAll, beforeAll, expect, it } from "vitest";

import { mustEndPasses } from "@src/calls/must-end.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { ban, lift, suspend } from "@src/staff/decide.js";

import { delay, kit, RULES, say, type Kit } from "./kit.js";

let k: Kit;
let pass: () => Promise<void>;
beforeAll(async () => {
  k = await kit();
  await k.sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  pass = mustEndPasses({ ...k.services, config: k.suite.config, media: idleMedia } as never, new AbortController().signal);
});
afterAll(async () => { await k?.close(); });
const state = async (id: string) => (await k.sql("SELECT state FROM calls WHERE id = $1", [id]))[0].state as string;
const loggedFor = async (id: string) => (await k.sql("SELECT action FROM staff_log WHERE account_id = $1 ORDER BY n", [id])).map((row) => row.action);

it.each(["caller", "callee"] as const)("401 as reproduced: the call's row is held, suspended, a pass, a quick lift: %s", async (side) => {
  const call = await k.people.practiceCall();
  const id = call[side].accountId;
  const holder = await k.suite.pool.connect();
  let quick;
  try {
    await holder.query("BEGIN");
    await holder.query("SELECT id FROM calls WHERE id = $1 FOR UPDATE", [call.id]);
    expect((await suspend(k.services, "s1", id, RULES)).answer).toBe("done");
    await pass();
    quick = (await lift(k.services, "s2", id)).answer;
  } finally { await holder.query("ROLLBACK"); holder.release(); }
  const between = [quick, (await k.row(id)).status, await loggedFor(id)];
  await pass();
  say("401", [between, await state(call.id), (await lift(k.services, "s2", id)).answer]);
  expect(await state(call.id)).toBe("ended");
  expect(quick).toBe("call_ending");
});

it("401 raced: accept, suspend, passes and quick lifts at once; no call that a suspension met goes on", async () => {
  const seen: Record<string, number> = {};
  for (let round = 0; round < 40; round++) {
    const call = await k.people.friendCall("ringing");
    const who = round % 2 ? call.callee : call.caller;
    let lifted = "";
    const lifting = (async () => {
      for (let i = 0; i < 60 && lifted !== "done"; i++) { lifted = (await lift(k.services, "s2", who.accountId)).answer; await delay(2); }
    })();
    const [, barred] = await Promise.all([
      delay(round % 5).then(() => k.people.action(call.callee, call.id, "accept")),
      delay((round * 3) % 7).then(() => suspend(k.services, "s1", who.accountId, RULES)),
      delay(round % 11).then(pass), lifting]);
    expect(barred.answer).toBe("done");
    await pass();
    for (let i = 0; i < 5 && lifted !== "done"; i++) lifted = (await lift(k.services, "s2", who.accountId)).answer;
    const now = `${lifted} ${(await k.row(who.accountId)).status} ${await state(call.id)}`;
    seen[now] = (seen[now] ?? 0) + 1;
    expect(["ringing", "accepted"]).not.toContain(await state(call.id));
  }
  say("401 RACED", seen);
});

it("401: the server is off; an old ring that nobody ended; a deleted account", async () => {
  const call = await k.people.friendCall("ringing");
  await suspend(k.services, "s1", call.callee.accountId, RULES);
  await k.people.ringOut(k.suite.pool, call.id);
  const off = (await lift(k.services, "s1", call.callee.accountId)).answer;
  await pass();
  say("401 SERVER OFF", [off, await state(call.id), (await lift(k.services, "s1", call.callee.accountId)).answer]);
  const other = await k.people.practiceCall();
  await ban(k.services, "s1", other.callee.accountId, { reason: "rules" });
  const holder = await k.suite.pool.connect();
  let deleted;
  try {
    await holder.query("BEGIN");
    await holder.query("SELECT id FROM calls WHERE id = $1 FOR UPDATE", [other.id]);
    deleted = (await k.people.send("DELETE", "/v1/account", other.callee)).statusCode;
  } finally { await holder.query("ROLLBACK"); holder.release(); }
  const before = [deleted, await state(other.id)];
  await k.remove(other.callee);
  say("401 DELETED", [before, await state(other.id), (await lift(k.services, "s1", other.callee.accountId)).answer, (await k.row(other.callee.accountId)).status]);
});

it.each(["accounts", "staff_log"] as const)("402: the end passes while the suspension waits for %s", async (held) => {
  const id = (await k.people.person()).accountId;
  const [{ until }] = await k.sql("SELECT clock_timestamp() + interval '600 milliseconds' AS until");
  const hold = held === "accounts" ? "SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE" : "LOCK TABLE staff_log IN SHARE MODE";
  const answer = await k.people.whileHeld((db) => db.query(hold, held === "accounts" ? [id] : []),
    () => suspend(k.services, "s1", id, { reason: "rules", until }), () => delay(900));
  say("402", [held, answer, (await k.row(id)).status, await loggedFor(id)]);
  expect([answer.answer, (await k.row(id)).status, await loggedFor(id)]).toEqual(["bad_end", "active", []]);
});

it("402: how small is what is left: ends some milliseconds away", async () => {
  const seen: Record<string, number> = {};
  let [late, most] = [0, 0];
  const id = (await k.people.person()).accountId;
  for (let round = 0; round < 400; round++) {
    const [{ until }] = await k.sql("SELECT clock_timestamp() + $1::float8 * interval '1 millisecond' AS until", [5 + (round % 25)]);
    const { answer } = await suspend(k.services, "s1", id, { reason: "rules", until });
    const [{ over }] = await k.sql("SELECT EXTRACT(EPOCH FROM clock_timestamp() - $1::timestamptz)::float8 * 1000 AS over", [until]);
    seen[answer] = (seen[answer] ?? 0) + 1;
    if (answer === "done") {
      if (over > 0) { late++; most = Math.max(most, over); }
      await lift(k.services, "s1", id);
    }
  }
  say("402 LEFT", { seen, doneButOverWhenTheAnswerCame: late, mostMs: Math.round(most * 10) / 10 });
  expect(seen["unsure"] ?? 0).toBe(0);
});
