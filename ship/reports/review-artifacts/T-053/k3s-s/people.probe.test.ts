// Decisions about people and their audit lines: my candidates and question 2. The facts are printed; `expect` holds what must
// be true. Real routes, real decisions, the real menu; only the terminal is a stand-in.
import { afterEach, beforeEach, expect, it } from "vitest";

import { decisionsOn } from "@src/staff/decisions.js";

import { delay, kit, say, type Kit } from "./kit.js";

let k: Kit;
beforeEach(async () => { k = await kit(); });
afterEach(async () => { await k?.close(); });
const act = (staff = "s1") => decisionsOn(k.command, staff);
const pages = (out: string[]) => out.join("\n").split("<clear>").filter(Boolean);
const actions = async () => (await k.lines()).map((line) => `${line.staff} ${line.action}${line.report_id ? ` ${line.report_id.slice(-4)}` : ""}`);
const codes = () => k.sql("SELECT after_account_id AS after FROM invitations");
const KEY = "SELECT pg_advisory_xact_lock(0, (SELECT lock_seq FROM accounts WHERE id = $1)::int)";
const report = async (by: { accountId: string }, about: { accountId: string }) => {
  const reply = await k.people.send("POST", "/v1/reports", by as never, { targetAccountId: about.accountId, context: "profile", category: "other" });
  expect(reply.statusCode).toBe(204);
  return (await k.sql("SELECT id FROM reports ORDER BY created_at DESC, id LIMIT 1"))[0].id as string;
};

it("1 old handle of a line whose newer account is closed too: does the advice ever work?", async () => {
  const a = await k.people.person();
  await act().closeAccount(a.accountId);
  const made = await act().invite(a.accountId);
  if (made.answer !== "done") throw new Error(made.answer);
  const b = await k.joined(made.code);
  await act().closeAccount(b.accountId);
  const out = await k.stand(["4", a.handle, "code", "4", a.handle, "code", "4", b.handle, "code", "", "q"]);
  say("1", { menus: pages(out).filter((page) => page.includes("q leave")).map((page) => page.split("\n").find((line)=>line&&!/^(Protection off|1 open reports|> )/.test(line))), codes: await codes(), question: out.filter((line) => /^(This account is already|Closed:)/.test(line)) });
  // The code goes to the newest account only.
  expect(await codes()).toEqual([{ after: b.accountId }]);
});

it("5 `m` after a colleague closed the other report", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const [one, two] = [await report(a, b), await report(a, b)];
  const out = await k.stand(["1", "1", async () => {
    const shown = (await k.lines()).filter((line) => line.action === "open_report").map((line) => line.report_id);
    const other = [one, two].find((id) => !shown.includes(id))!;
    await k.sql("UPDATE reports SET opened_at = now() WHERE id = $1", [other]);
    expect((await act("s2").close(other, "no_breach", "Looked at.")).answer).toBe("closed");
    return "m";
  }, "b", "b", "q"]);
  say("5", { actions: await actions(), pages: pages(out).filter((page) => page.includes("b back: [")).map((page) => page.split("\n").filter((line) => /^Report:|b back/.test(line))) });
});


