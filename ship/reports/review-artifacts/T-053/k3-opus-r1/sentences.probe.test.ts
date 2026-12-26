// Single sentences of the screens against what is stored and what the other people's app gets.
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { decisionsOn } from "@src/staff/decisions.js";
import { suspend } from "@src/staff/decide.js";

import { kit, RULES, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
beforeEach(async () => { await k.empty(); });
const open = ["1", "1", "b", "b", "q"];
const friendLine = (printed: string[]) => printed.find((line) => /friend/.test(line));
const sees = async (who: Parameters<Kit["remove"]>[0], id: string) =>
  (await k.people.send("GET", "/v1/friendships", who)).body.includes(id);

it("friends: the reported person has registered again, and is no friend any more", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const friendship = await k.friends(a, b);
  await k.report(a, b);
  const before = friendLine(await k.stand([...open]));
  await k.reinstall(b, `n_${b.handle}`);
  const after = friendLine(await k.stand([...open]));
  const inApp = await sees(a, friendship);
  say("FRIENDS AFTER REINSTALL", [before, after, { inTheAppOfTheReporter: inApp }]);
  expect.soft(after).not.toMatch(/are friends/);
});

it("friends: the reported person has deleted the account", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const friendship = await k.friends(a, b);
  await k.report(a, b);
  await k.remove(b);
  const printed = await k.stand([...open]);
  say("FRIENDS AFTER DELETION", [friendLine(printed), printed.includes("The person no longer has an account."),
    { inTheAppOfTheReporter: await sees(a, friendship) }]);
  expect.soft(friendLine(printed)).not.toMatch(/are friends/);
});

it("friends: the same phone of the reporter", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.friends(a, b);
  await k.report(a, b);
  await k.reinstall(a, a.handle);
  say("FRIENDS, REPORTER ANEW", friendLine(await k.stand([...open])) ?? "none");
});

it("lift: what comes back", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const friendship = await k.friends(a, b);
  await k.report(a, b);
  const seen = [await sees(a, friendship)];
  await suspend(k.services, "s1", b.accountId, RULES);
  seen.push(await sees(a, friendship));
  const printed = await k.stand(["2", "1", "lift", "b", "q"]);
  seen.push(await sees(a, friendship));
  const message = await k.people.send("POST", `/v1/friendships/${friendship}/messages`, b, { friendshipId: friendship, text: "I am back" });
  const text = printed.join("\n");
  say("LIFT SAYS", text.slice(text.indexOf("Lift."), text.indexOf("Type lift")));
  say("LIFT DOES", { friendInTheReportersApp: seen, firstMessageToTheReporter: message.statusCode });
  expect.soft(text).not.toContain("Nothing that ended comes back.");
});

it("no longer has an account: the person deleted it and registered again", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.report(a, b);
  await k.remove(b);
  const again = await k.reinstall(b, `x_${b.handle}`).catch((error: Error) => error.message);
  const linked = await k.sql("SELECT count(DISTINCT line_id)::int AS lines, count(*)::int AS n FROM accounts WHERE handle LIKE '%' || $1", [b.handle]);
  say("DELETED AND ANEW", [typeof again === "string" ? again : again.handle, linked,
    (await k.stand([...open])).filter((line) => /account|Now:/.test(line))]);
});

it("pages: 11 lines, next on the last page", async () => {
  const b = await k.people.person();
  for (let i = 0; i < 11; i++) await k.report(await k.people.person(), b);
  const printed = await k.stand(["1", "n", "n", "n", "b", "q"]);
  say("PAGES", printed.filter((line) => /^Open reports|^\d+\. /.test(line)));
  const heads = printed.filter((line) => line.startsWith("Open reports"));
  expect.soft(heads.at(-1)).toContain("Page 2.");
});

it("pages: in force now, 11 people", async () => {
  for (let i = 0; i < 11; i++) await suspend(k.services, "s1", (await k.people.person()).accountId, RULES);
  const printed = await k.stand(["2", "n", "n", "b", "q"]);
  const heads = printed.filter((line) => line.startsWith("In force now"));
  say("PAGES IN FORCE", heads);
  expect.soft(heads.at(-1)).toContain("Page 2.");
});

it("a flood line: can the second report be read before the first is closed?", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.report(a, b, { category: "spam_or_scam", text: "first words" });
  await k.report(a, b, { category: "harassment", text: "second words" });
  const printed = await k.stand(["1", "1", "b", "2", "1", "b", "b", "q"]);
  say("FLOOD", printed.filter((line) => /^\d+\. |words|^Other reports|^ {2}/.test(line)));
  const text = printed.join("\n");
  expect.soft([text.includes("first words"), text.includes("second words")]).toEqual([true, true]);
});

it("the reader's own account is deleted while the command runs", async () => {
  const [me, a, b] = [await k.people.person(), await k.people.person(), await k.people.person()];
  await k.report(a, b);
  const printed = await k.stand([async () => { await k.remove(me); return "1"; }, "q"], { account: me.accountId });
  say("READER GONE", printed);
});

it("done, and then the reading is busy", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const id = await k.report(a, b);
  const holder = await k.suite.pool.connect();
  const real = decisionsOn(k.command, "s1");
  try {
    const printed = await k.stand(["1", "1", "x", "1", "ban", "b", "q"], { act: { ban: async (who, reason) => {
      const answer = await real.ban(who, reason);
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM reports WHERE id = $1 FOR UPDATE", [id]);
      return answer;
    } } });
    say("DONE THEN BUSY", [printed.find((line) => line.startsWith("Done.")), await k.row(b.accountId)]);
  } finally {
    await holder.query("ROLLBACK");
    holder.release();
  }
});

it("which reasons are offered for a ban, and what the person then gets", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.report(a, b);
  const printed = await k.stand(["1", "1", "x", "4", "ban", "b", "b", "q"]);
  const status = await k.people.send("GET", "/v1/account/status", b);
  say("BAN FOR REVIEW", [printed.filter((line) => /^Reason/.test(line)), status.body]);
});

it("a reporter who is the reader; a block of the reported person against the reader", async () => {
  const [me, b] = [await k.people.person(), await k.people.person()];
  const friendship = await k.friends(me, b);
  await k.report(me, b);
  await k.people.block(b, me);
  const printed = await k.stand(["1", "1", "yes", "b", "b", "q"], { account: me.accountId });
  say("READER IS THE REPORTER", [friendship.length > 0, printed.filter((line) => /friend|blocked|know/.test(line))]);
});
