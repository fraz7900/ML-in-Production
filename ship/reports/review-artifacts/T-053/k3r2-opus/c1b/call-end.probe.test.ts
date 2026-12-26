// F-T-053-532: what the other person in a call, and one with an open request, hears when staff close an account, against a
// block by the same person and a suspension by staff. The running server is `w.app`; the staff function has its own pool.
import { afterAll, beforeAll, expect, it } from "vitest";

import { closeForPerson } from "@src/staff/codes.js";
import { suspend } from "@src/staff/decide.js";
import { pause, world, type World } from "./base.js";

let w: World;
beforeAll(async () => { w = await world(); }, 60_000);
afterAll(async () => { await w?.close(); }, 30_000);

const ways = {
  block: async (who: { accountId: string; sessionToken: string }, other: { accountId: string }) => {
    expect((await w.people.block(who as never, other as never)).statusCode).toBe(204);
  },
  suspend: async (who: { accountId: string }) => {
    expect(await suspend(w.services, "s1", who.accountId, { reason: "rules", until: "until_lifted" })).toEqual({ answer: "done" });
  },
  closeForPerson: async (who: { accountId: string }) => {
    expect(await closeForPerson(w.services, "s1", who.accountId)).toEqual({ answer: "done" });
  },
};

const cases = (["accepted", "ringing"] as const).flatMap((state) => (["caller", "callee"] as const)
  .flatMap((leaves) => (Object.keys(ways) as (keyof typeof ways)[]).map((way) => ({ state, leaves, way }))));

it.each(cases)("call $state, the $leaves goes by $way", async ({ state, leaves, way }) => {
  const call = await w.people.friendCall(state);
  const who = call[leaves];
  const other = leaves === "caller" ? call.callee : call.caller;
  const ear = await w.listen(other);
  await pause(300);
  ear.heard.length = 0;
  const from = Date.now();
  await ways[way](who, other);
  await pause(7_000); // two turns of the loop that ends calls
  const heard = ear.heard.map(({ type, at }) => `${type}@${at - from}ms`);
  const stored = (await w.sql("SELECT state FROM calls WHERE id = $1", [call.id]))[0].state as string;
  process.stdout.write(`HEARD ${state} ${leaves} ${way}: stored ${stored}; ${heard.join(", ") || "nothing"}\n`);
  ear.socket.terminate();
  expect(ear.heard.filter(({ type }) => type.startsWith("call."))).toHaveLength(1);
});

it.each(["friend", "talk"])("an open request: %s", async (kind) => {
  if (kind === "talk") return;
  for (const way of ["block", "suspend", "closeForPerson"] as const) {
    const who = await w.people.person();
    const other = await w.people.person();
    await w.profile(who, other);
    await w.people.askFriend(other, who);
    const ear = await w.listen(other);
    await pause(300);
    ear.heard.length = 0;
    const from = Date.now();
    await ways[way](who, other);
    await pause(1_500);
    process.stdout.write(`HEARD request ${way}: ${ear.heard.map(({ type, at }) => `${type}@${at - from}ms`).join(", ") || "nothing"}\n`);
    ear.socket.terminate();
  }
});
