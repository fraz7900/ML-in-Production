// The whole way through the menu and HTTP, the first question answered wrongly, races between the screen and the word, and
// what stands in the log. Facts are printed; `expect` holds what must be true.
import { readInvitationCode } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it } from "vitest";

import { decisionsOn } from "@src/staff/decisions.js";

import { kit, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
const looks = async (by: { sessionToken: string }, id: string) =>
  (await k.people.send("GET", `/v1/profiles/${id}`, by as never)).statusCode;
const asks = async (by: never, id: string) =>
  (await k.people.send("POST", "/v1/friend-requests", by, { to: id, introPromptId: "new_here" })).statusCode;

async function world() {
  const [lost, blocker, blocked, friend, stranger] = [await k.people.person(), await k.people.person(), await k.people.person(),
    await k.people.person(), await k.people.person()];
  await k.profile(lost, blocker, blocked, friend, stranger);
  await k.friends(lost, friend);
  await k.people.block(blocker, lost);
  await k.people.block(lost, blocked);
  await k.sql("INSERT INTO call_kind_restrictions (account_id, kind, restricted_until) VALUES ($1, 'practice', now() + interval '9 days')",
    [lost.accountId]);
  return { lost, blocker, blocked, friend, stranger };
}

it("WAY: closing, linked code as shown, registration over HTTP", async () => {
  const w = await world();
  const printed = await k.stand(["4", w.lost.handle.toUpperCase(), "close", "", "q"]);
  const shown = k.codeOf(printed)!;
  say("WAY SCREENS", printed.map((line) => line === shown ? "<code>" : line));
  expect(await k.status(w.lost.accountId)).toBe("closed");
  const [row] = await k.sql("SELECT expires_at - created_at AS good, after_account_id FROM invitations");
  say("WAY CODE", { good: row.good, linked: row.after_account_id === w.lost.accountId, form: shown.replace(/[A-Z0-9]/g, "x") });
  const wrongForm = await k.register(shown);
  const typed = readInvitationCode(shown.toLowerCase())!;
  const anew = await k.joined(typed, w.lost.handle.toLowerCase());
  await k.profile(anew);
  const again = await k.register(typed);
  const facts = {
    withBlanksInTheHeader: wrongForm.statusCode, sameHandleAgain: anew.handle, usedTwice: again.statusCode,
    blocks: (await k.sql("SELECT blocker = $1 AS by_me FROM blocks WHERE blocker = $1 OR target = $1", [anew.accountId])).map((r) => r.by_me),
    restriction: await k.sql("SELECT kind, restricted_until > now() + interval '8 days' AS kept FROM call_kind_restrictions WHERE account_id = $1", [anew.accountId]),
    friendships: (await k.sql("SELECT count(*)::int AS n FROM friendships WHERE $1 IN (account_a, account_b)", [anew.accountId]))[0].n,
    blockerLooks: await looks(w.blocker, anew.accountId), blockedLooks: await looks(w.blocked, anew.accountId),
    strangerLooks: await looks(w.stranger, anew.accountId), anewLooksAtBlocker: await looks(anew, w.blocker.accountId),
    anewAsksBlocker: await asks(anew as never, w.blocker.accountId), anewAsksStranger: await asks(anew as never, w.stranger.accountId),
    friendSees: (await k.people.send("GET", "/v1/friendships", w.friend)).body.includes(w.lost.handle),
    oldSignIn: (await k.people.send("GET", "/v1/friendships", w.lost)).statusCode,
  };
  say("WAY FACTS", facts);
  expect(facts.blocks.sort()).toEqual([false, true]);
  expect(facts.anewAsksBlocker).toBe(404);
  const plain = shown.replaceAll(" ", "");
  const hash = (await k.sql("SELECT encode(sha256($1::bytea), 'hex') AS h", [plain]))[0].h;
  expect(k.logs.join("\n")).not.toContain(plain);
  expect(k.logs.join("\n")).not.toContain(hash);
  say("WAY LOG", (await k.lines()).map((l) => `${l.action} ${l.account_id ? "account" : ""}`));
});

it("WRONG FIRST ANSWER: 'no' for somebody who had an account", async () => {
  const w = await world();
  // The person has lost the phone, asks, and the reader says "no" in a hurry.
  const printed = await k.stand(["3", "no", "", "q"]);
  say("NO SCREENS", printed.map((line) => /^([A-Z0-9]{4} ?){4}$/.test(line) ? "<code>" : line));
  const anew = await k.joined(readInvitationCode(k.codeOf(printed)!)!);
  await k.profile(anew);
  say("NO FACTS", {
    blocks: (await k.sql("SELECT count(*)::int AS n FROM blocks WHERE blocker = $1 OR target = $1", [anew.accountId]))[0].n,
    restrictions: (await k.sql("SELECT count(*)::int AS n FROM call_kind_restrictions WHERE account_id = $1", [anew.accountId]))[0].n,
    looksAtBlocker: await looks(anew, w.blocker.accountId), asksBlocker: await asks(anew as never, w.blocker.accountId),
    old: await k.status(w.lost.accountId),
  });
  for (const word of ["y", "Yes", "YES", "NO", "n", ""]) {
    say("FIRST QUESTION", `${JSON.stringify(word)} -> ${JSON.stringify((await k.stand(["3", word, "q"])).slice(3))}`);
  }
});

it("BARRED NEWER: the old handle of somebody whose newer account is banned", async () => {
  const old = await k.people.person();
  await k.profile(old);
  const newer = (await (await k.people.closing(old))()).json();
  await k.sql("UPDATE accounts SET status = 'banned', status_reason = 'rules' WHERE id = $1", [newer.accountId]);
  const printed = await k.stand(["4", old.handle, "q"]);
  say("BARRED NEWER", printed.slice(3));
});

it("CLOSED ACCOUNT: what the reader sees before a linked code is made", async () => {
  const gone = await k.people.person();
  await k.profile(gone);
  await k.people.send("DELETE", "/v1/account", gone);
  const printed = await k.stand(["4", gone.handle, "yes", "", "q"]);
  say("CLOSED ACCOUNT", printed.map((line) => /^([A-Z0-9]{4} ?){4}$/.test(line) ? "<code>" : line));
  // Whoever holds that code is the person from now on; the real one can get no code for the account any more.
  const other = await k.joined(readInvitationCode(k.codeOf(printed)!)!);
  say("CLOSED ACCOUNT AFTER", (await k.stand(["4", gone.handle, "q"])).slice(3));
  expect(await k.status(other.accountId)).toBe("active");
});

it("LOOKUP LOG: looking a person up leaves no line in the staff log", async () => {
  const w = await k.people.person();
  const before = (await k.lines()).length;
  const printed = await k.stand(["4", w.handle, "no", "4", "nobody_here", "q"]);
  const after = (await k.lines()).length;
  say("LOOKUP LOG", { lines: after - before, shown: printed.filter((line) => /since|Last used|│/.test(line)) });
  expect(after - before).toBeGreaterThan(0);
});

it.each(["suspended", "deleted", "replaced", "renewed", "own word"])("RACE between the second look and the closing: %s", async (what) => {
  const person = await k.people.person();
  await k.profile(person);
  const real = decisionsOn(k.command, "s1");
  const other = async () => {
    if (what === "suspended") await k.sql("UPDATE accounts SET status = 'suspended', status_reason = 'rules' WHERE id = $1", [person.accountId]);
    if (what === "deleted") await k.people.send("DELETE", "/v1/account", person);
    if (what === "replaced") await (await k.people.closing(person, person.handle))();
    if (what === "renewed") await k.people.send("POST", "/v1/session/renew", person);
  };
  const printed = await k.stand(["4", person.handle, "close", "", "q"],
    { act: { closeAccount: async (id) => { await other(); return real.closeAccount(id); } } });
  const now = await k.sql("SELECT status, handle FROM accounts WHERE line_id = (SELECT line_id FROM accounts WHERE id = $1) OR id = $1", [person.accountId]);
  say("RACE", { what, said: printed.slice(printed.findIndex((line) => line.includes("[close]")) + 1).map((line) => /^([A-Z0-9]{4} ?){4}$/.test(line) ? "<code>" : line), now });
});

it.each(["deleted", "replaced"])("RACE between the screen and the word, through the real routes: %s", async (what) => {
  const person = await k.people.person();
  await k.profile(person);
  const printed = await k.stand(["4", person.handle, async () => {
    if (what === "deleted") await k.people.send("DELETE", "/v1/account", person);
    else await (await k.people.closing(person, person.handle))();
    return "close";
  }, "q"]);
  say("RACE EARLY", { what, said: printed.slice(printed.findIndex((line) => line.includes("[close]")) + 1),
    now: await k.sql("SELECT status FROM accounts WHERE line_id = (SELECT line_id FROM accounts WHERE id = $1)", [person.accountId]) });
});

it("THE PHONE REGISTERS BETWEEN closing and code", async () => {
  const person = await k.people.person();
  await k.profile(person);
  const real = decisionsOn(k.command, "s1");
  const printed = await k.stand(["4", person.handle, "close", "q"], { act: { invite: async (after, days) => {
    const first = await real.invite(after, days);
    if (first.answer === "done") await k.joined(first.code);
    return real.invite(after, days);
  } } });
  say("REGISTERED BETWEEN", printed.slice(-3));
});

it("PROGRESS: what the command is told about a closing and a code (main.ts says it after Ctrl-C)", async () => {
  const person = await k.people.person();
  const states: string[] = [];
  await k.stand(["4", person.handle, "close", "", "3", "no", "", "q"], { onDecision: (state) => { states.push(state); } });
  say("PROGRESS", states);
  expect(await k.status(person.accountId)).toBe("closed");
  expect(states).toContain("done");
});
