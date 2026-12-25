// Are the words and numbers true, and does an id come out? People and accounts through the real routes.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it } from "vitest";

import { inForce, listReports } from "@src/staff/read.js";
import { readReport, type ReportView } from "@src/staff/report.js";
import { suspend } from "@src/staff/decide.js";
import { Delivery } from "@src/delivery.js";

import { ago, kit, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
const staff = { staff: "s1" };
async function view(id: string, reader: { staff: string; account?: string } = staff): Promise<ReportView> {
  const read = await readReport(k.command, reader, id, { confirmed: true });
  if (read.answer !== "shown") throw new Error(read.answer);
  return read.view;
}

it("reporter reinstalled and took the same handle: is the reporter's account id shown, and the handle true", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const id = await k.report(a, b, { category: "harassment" });
  await k.reinstall(a, a.handle);
  const seen = await view(id);
  say("REPORTER", { before: a.handle, shown: seen.reporter.handle, id: a.accountId });
  expect.soft(JSON.stringify(seen)).not.toContain(a.accountId);
  expect.soft(seen.reporter.handle).toBe(a.handle);
});

it("reported person reinstalled and took the same handle: is the handle true", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const id = await k.report(a, b, { category: "harassment" });
  const newer = await k.reinstall(b, b.handle);
  const seen = await view(id);
  say("REPORTED", { before: b.handle, now: newer.handle, shown: seen.reported });
  expect.soft(seen.reported.handle).toBe(b.handle);
});

it("reported person reinstalled, then deleted the newer account", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const id = await k.report(a, b);
  const newer = await k.reinstall(b, `x_${b.handle}`);
  expect((await k.people.send("DELETE", "/v1/account", newer)).statusCode).toBe(200);
  const seen = await view(id);
  say("DELETED LATER", seen.reported);
  expect.soft(seen.reported.deletedByPerson).toBe(true);
});

it("reported person reinstalled, was suspended, then deleted the newer account", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const id = await k.report(a, b);
  const newer = await k.reinstall(b, `y_${b.handle}`);
  const decided = await suspend({ pool: k.command, delivery: new Delivery(undefined) }, "s1", b.accountId, { reason: "rules", until: "until_lifted" });
  expect(decided).toMatchObject({ answer: "done", successor: newer.accountId });
  expect((await k.people.send("DELETE", "/v1/account", newer)).statusCode).toBe(200);
  const seen = await view(id);
  const force = await inForce(k.command, staff);
  say("SUSPENDED THEN DELETED", { report: seen.reported, force });
  expect.soft(seen.reported.deletedByPerson).toBe(true);
});

it("seven reports of one person about one other: what does 'earlier' say", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const id = await k.report(a, b, { category: "harassment" });
  for (let i = 0; i < 6; i++) await k.report(a, b, { category: "harassment" });
  const seen = await view(id);
  say("FLOOD EARLIER", { earlier: seen.earlier, reporter: seen.reporter });
  expect.soft(seen.earlier.people).toBe(0);
});

it("friends, then a block and a report: does the reader learn that they were friends", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.friends(a, b);
  const id = await k.report(a, b);
  expect((await k.people.block(a, b)).statusCode).toBe(204);
  const seen = await view(id);
  say("BLOCKED FRIEND", { friendsSince: seen.friendsSince, reporterBlocked: seen.reporterBlocked });
  expect.soft(seen.friendsSince).not.toBeNull();
});

it("friends with both accounts of one phone; the newer is blocked", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const old = await k.friends(a, b);
  await k.sql("UPDATE friendships SET since = now() - interval '90 days' WHERE id = $1", [old]);
  const newer = await k.reinstall(b, `z_${b.handle}`);
  const later = await k.friends(a, newer);
  await k.sql("UPDATE friendships SET warmed_up_at = NULL WHERE id = $1", [old]);
  const id = await k.report(a, newer);
  const both = await view(id);
  expect((await k.people.block(a, newer)).statusCode).toBe(204);
  const after = await view(id);
  say("TWO FRIENDSHIPS", { old, later, first: both.friendsSince, after: { friendsSince: after.friendsSince, reporterBlocked: after.reporterBlocked } });
  expect.soft(after.friendsSince).toBeNull();
});

it("a call that was never answered, and a call whose row is gone", async () => {
  const call = await k.people.friendCall("ringing");
  const id = await k.report(call.caller, call.callee, { context: "call", callId: call.id });
  await k.people.action(call.caller, call.id, "cancel");
  const seen = await view(id);
  say("UNANSWERED", seen.call);
  expect.soft(seen.call).toMatchObject({ kind: "friend", by: "reporter", answered: false });
  await k.sql("DELETE FROM reports WHERE id <> $1", [id]);
  await k.sql("DELETE FROM call_participants WHERE call_id = $1", [call.id]);
  await k.sql("DELETE FROM calls WHERE id = $1", [call.id]);
  const gone = await readReport(k.command, staff, id);
  say("CALL ROW GONE", gone.answer);
  expect.soft(gone.answer).toBe("shown");
});

it("reports closed as false still count as earlier reports, without a word", async () => {
  const [b, now] = [await k.people.person(), await k.people.person()];
  for (let i = 0; i < 3; i++) {
    await k.rawReport((await k.people.person()).accountId, b.accountId, { category: "harassment", opened_at: ago(3), closed_at: ago(2),
      closed_by: "s1", outcome: "false_report" });
  }
  say("EARLIER, ALL FALSE", (await view(await k.report(now, b))).earlier);
});

it("a flood line: opened and preserved are those of one report only", async () => {
  await k.sql("DELETE FROM reports WHERE NOT preserved");
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.rawReport(a.accountId, b.accountId, { created_at: ago(9), opened_at: ago(5) });
  await k.rawReport(a.accountId, b.accountId, { created_at: ago(3), category: "sexual_content", preserved: true, preserved_at: ago(2),
    retain_until: ago(-9000) });
  say("FLOOD LINE", await listReports(k.command, staff));
});

it("the reader deleted their account and registered again: STAFF_ACCOUNT still names an account, and hides nothing", async () => {
  const [a, me] = [await k.people.person(), await k.people.person()];
  expect((await k.people.send("DELETE", "/v1/account", me)).statusCode).toBe(200);
  const again = await k.people.person();
  const id = await k.report(a, again);
  const answer = await readReport(k.command, { staff: "s1", account: me.accountId }, id);
  const list = await listReports(k.command, { staff: "s1", account: me.accountId });
  say("READER ANEW", { answer: answer.answer, aboutYou: list.answer === "shown" && list.view.aboutYou });
});

it("a refused line about a report that never was", async () => {
  const { declineReport } = await import("@src/staff/report.js");
  const id = newOpaqueId("rpt");
  say("DECLINED NOTHING", { answer: await declineReport(k.command, staff, id), lines: (await k.lines()).filter((line) => line.report_id === id) });
});
