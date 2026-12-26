// What is typed is about what the screen said: does the confirmation say what is true at that moment? Each expectation is
// what the brief promises (K3b point 3; D-503, D-509, D-521).
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { ban, lift, suspend } from "@src/staff/decide.js";

import { kit, RULES, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
beforeEach(async () => { await k.empty(); });
const part = (printed: string[], from: string) => {
  const text = printed.join("\n");
  return text.slice(text.indexOf(from), text.indexOf("Type lift")) || text;
};

it("lift: a ban by a second reader that came after the list was shown", async () => {
  const b = await k.people.person();
  await suspend(k.services, "s1", b.accountId, RULES);
  const printed = await k.stand(["2", async () => {
    expect((await ban(k.services, "s2", b.accountId, { reason: "rules" })).answer).toBe("done");
    return "1";
  }, "lift", "b", "q"]);
  say("STALE BAN", printed);
  say("STALE BAN stored", [await k.row(b.accountId), await k.decided()]);
  const confirmation = printed.slice(printed.findIndex((line) => line.startsWith("Lift.")));
  expect.soft(confirmation.join("\n")).not.toContain("The person is suspended now.");
  expect.soft((await k.row(b.accountId)).status).toBe("banned");
});

it("lift, one reader alone: the person deletes the account after the list was shown", async () => {
  const b = await k.people.person();
  await suspend(k.services, "s1", b.accountId, RULES);
  const printed = await k.stand(["2", async () => { await k.remove(b); return "1"; }, "lift", "b", "q"]);
  say("STALE DELETED", part(printed, "Lift."));
  say("STALE DELETED after", printed.slice(-8));
  say("STALE DELETED stored", await k.row(b.accountId));
  const text = printed.join("\n");
  expect.soft(text).not.toContain("The account can be used again.");
  expect.soft(text).toContain("closes it for good");
});

it("lift: lifted meanwhile and suspended again for another reason", async () => {
  const b = await k.people.person();
  await suspend(k.services, "s1", b.accountId, RULES);
  const printed = await k.stand(["2", async () => {
    await lift(k.services, "s2", b.accountId);
    await suspend(k.services, "s2", b.accountId, { ...RULES, reason: "harassment" });
    return "1";
  }, "lift", "b", "q"]);
  say("STALE AGAIN", [part(printed, "Lift."), await k.row(b.accountId), await k.decided()]);
});

it("suspend: a second reader suspended the person for another reason after the report was shown", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.report(a, b);
  const printed = await k.stand(["1", "1", async () => {
    await suspend(k.services, "s2", b.accountId, { ...RULES, reason: "harassment" });
    return "s";
  }, "1", "suspend", "b", "b", "q"]);
  say("STALE SUSPEND", printed.filter((line) => /now\.|Done|Already|Now:|Reason/.test(line)));
  say("STALE SUSPEND stored", [await k.row(b.accountId), await k.decided()]);
  expect.soft(printed.join("\n")).not.toContain("The person is active now.");
});

it("ban: the suspended person deleted the account after the report was shown", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.report(a, b);
  await suspend(k.services, "s1", b.accountId, RULES);
  const printed = await k.stand(["1", "1", async () => { await k.remove(b); return "x"; }, "1", "ban", "b", "b", "q"]);
  const before = printed.slice(0, printed.findIndex((line) => line.startsWith("Type ban"))).join("\n");
  say("STALE BAN DELETED", [before.includes("deleted"), await k.row(b.accountId)]);
  expect.soft(before).toContain("deleted");
});

it("ban, nothing stale: is the deletion said in the confirmation itself?", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.report(a, b);
  await suspend(k.services, "s1", b.accountId, RULES);
  await k.remove(b);
  const printed = await k.stand(["1", "1", "x", "1", "ban", "b", "b", "q"]);
  const text = printed.join("\n");
  say("BAN DELETED", [text.includes("The person has deleted this account."),
    text.slice(text.indexOf("Ban this person."), text.indexOf("Type ban")).includes("deleted")]);
});

it("suspend: the person registers anew under another name after the report was shown", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.report(a, b);
  const printed = await k.stand(["1", "1", async () => { await k.reinstall(b, `anew_${b.handle}`); return "s"; }, "1", "suspend",
    "b", "b", "q"]);
  say("STALE ANEW", printed.slice(printed.findIndex((line) => line.startsWith("Suspend this"))));
});

it("close: another reader closed the report meanwhile; the retention job deleted it", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const id = await k.report(a, b);
  const closed = await k.stand(["1", "1", async () => {
    await k.sql("UPDATE reports SET closed_at = now(), closed_by = 's2', outcome = 'passed_on' WHERE id = $1", [id]);
    return "c";
  }, "1", "Nothing.", "close", "b", "b", "q"]);
  say("CLOSED MEANWHILE", closed.filter((line) => /closed|Closed|Done/.test(line)));
  expect((await k.sql("SELECT outcome FROM reports WHERE id = $1", [id]))[0].outcome).toBe("passed_on");
  await k.empty();
  const other = await k.report(a, b);
  const gone = await k.stand(["1", "1", async () => { await k.sql("DELETE FROM reports WHERE id = $1", [other]); return "c"; },
    "1", "Nothing.", "close", "b", "q"]);
  say("DELETED MEANWHILE", gone.slice(gone.findIndex((line) => line.startsWith("Type close"))));
});
