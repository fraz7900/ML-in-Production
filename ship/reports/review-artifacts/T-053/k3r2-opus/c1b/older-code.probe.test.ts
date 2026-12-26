// F-T-053-531: a second code for account 1 stays good after the first made account 2. Once account 2 is closed, the second
// code still names account 1, so what protects people from account 2 (or account 2 from people) does not go on to account 3.
import { afterAll, beforeAll, expect, it } from "vitest";

import { closeForPerson, makeInvitation } from "@src/staff/codes.js";
import { world, type World } from "./base.js";

let w: World;
beforeAll(async () => { w = await world(); }, 60_000);
afterAll(async () => { await w?.close(); }, 30_000);

const code = async (after: string) => {
  const made = await makeInvitation(w.services, "s1", { days: 14, after });
  if (made.answer !== "done") throw new Error(made.answer);
  return made.code;
};
const names = (viewer: { sessionToken: string }, id: string) => w.app.inject({ method: "GET", url: `/v1/profiles/${id}`,
  headers: { authorization: `Bearer ${viewer.sessionToken}` } });

async function lineOfTwo() {
  const first = await w.people.person();
  expect(await closeForPerson(w.services, "s1", first.accountId)).toEqual({ answer: "done" });
  return { first, one: await code(first.accountId), two: await code(first.accountId) };
}

it.each(["older code", "new code (control)"])("what account 2 had goes on to account 3: %s", async (which) => {
  const { one, two } = await lineOfTwo();
  const second = await w.join(one);
  const blockedByMe = await w.people.person();
  const blockedMe = await w.people.person();
  await w.profile(second, blockedByMe, blockedMe);
  expect((await w.people.block(second, blockedByMe)).statusCode).toBe(204);
  expect((await w.people.block(blockedMe, second)).statusCode).toBe(204);
  await w.sql("INSERT INTO call_kind_restrictions (account_id, kind, restricted_until) VALUES ($1, 'practice', now() + interval '20 days')",
    [second.accountId]);
  // The person deletes account 2 in the app, by the real route.
  expect((await w.people.send("DELETE", "/v1/account", second)).statusCode).toBe(200);
  const third = await w.join(which.startsWith("older") ? two : await code(second.accountId));
  await w.profile(third);
  const line = await w.sql("SELECT count(DISTINCT line_id)::int AS lines FROM accounts WHERE id = ANY($1)", [[second.accountId, third.accountId]]);
  const asked = await w.people.send("POST", "/v1/friend-requests", blockedByMe, { to: third.accountId, introPromptId: "new_here" });
  const found = {
    sameLine: line[0].lines === 1,
    restriction: (await w.sql("SELECT 1 FROM call_kind_restrictions WHERE account_id = $1", [third.accountId])).length,
    blocks: (await w.sql("SELECT 1 FROM blocks WHERE blocker = $1 OR target = $1", [third.accountId])).length,
    whomIBlockedSeesMe: (await names(blockedByMe, third.accountId)).statusCode,
    whomIBlockedAsksMe: asked.statusCode,
    whoBlockedMeSeesMe: (await names(blockedMe, third.accountId)).statusCode,
    iSeeWhoBlockedMe: (await names(third, blockedMe.accountId)).statusCode,
  };
  process.stdout.write(`FOUND ${which}: ${JSON.stringify(found)}\n`);
  expect(found).toMatchObject({ sameLine: true, restriction: 1, blocks: 2, whomIBlockedAsksMe: 404 });
});
