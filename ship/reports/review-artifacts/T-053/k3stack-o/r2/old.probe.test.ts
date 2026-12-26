// The old points of K3a (F-T-053-321 to 328, 336 to 342) at this head, through the real routes where there is one.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { suspend } from "@src/staff/decide.js";
import { checkReader, inForce, listReports } from "@src/staff/read.js";
import { declineReport, readReport } from "@src/staff/report.js";

import { ago, kit, RULES, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
beforeEach(async () => { await k.empty(); });
const S1 = { staff: "s1" };
const read = async (id: string, reader: object = S1) => {
  const answer = await readReport(k.command, reader as never, id, { confirmed: true });
  if (answer.answer !== "shown") throw new Error(answer.answer);
  return answer.view;
};

it("321, 327: the line of a flood; how long the reports about the reader are kept", async () => {
  const [a, b, me] = [await k.people.person(), await k.people.person(), await k.people.person()];
  await k.rawReport(a.accountId, b.accountId, { opened_at: ago(1), created_at: ago(5) });
  await k.rawReport(a.accountId, b.accountId, { preserved: true, preserved_at: ago(0), retain_until: ago(-24 * 400), category: "harassment", created_at: ago(2) });
  await k.rawReport(a.accountId, me.accountId, { retain_until: new Date("2027-03-01T00:00:00Z") });
  await k.rawReport(b.accountId, me.accountId, { retain_until: new Date("2027-05-01T00:00:00Z") });
  const answer = await listReports(k.command, { ...S1, account: me.accountId });
  say("321 327", answer);
  expect(answer).toMatchObject({ view: { list: [{ count: 2, unopened: 1, preserved: true }],
    aboutYou: { reports: 2, keptUntil: new Date("2027-05-01T00:00:00Z") } } });
  await k.sql("UPDATE reports SET opened_at = now(), closed_at = now(), closed_by = 's9', outcome = 'no_breach'");
});

it("324: the reader deleted the account", async () => {
  const me = await k.people.person();
  expect(await checkReader(k.command, me.accountId)).toBe("ok");
  await k.remove(me);
  expect(await checkReader(k.command, me.accountId)).toBe("account_gone");
  expect(await listReports(k.command, { ...S1, account: me.accountId })).toEqual({ answer: "not_shown" });
});

it("328, 336, 337: no report left; names; deletion of the newer account", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const id = await k.report(a, b);
  const [a2, b2] = [await k.reinstall(a, a.handle), await k.reinstall(b, b.handle)];
  const view = await read(id);
  expect([view.reporter.handle, view.reported.handle]).toEqual([{ unframed: a2.handle }, { unframed: b2.handle }]);
  await suspend(k.services, "s1", b2.accountId, RULES);
  await k.remove(b2);
  expect((await read(id)).reported).toMatchObject({ status: "suspended", deletedByPerson: true });
  expect(await inForce(k.command, S1)).toMatchObject({ view: { list: [{ deletedByPerson: true, reports: 1, reporterBlocked: false }] } });
  await k.sql("DELETE FROM reports WHERE id = $1", [id]);
  expect(await inForce(k.command, S1)).toMatchObject({ view: { list: [{ reports: 0, reporterBlocked: null }] } });
});

it("338, 339: others and own; a friend who was blocked", async () => {
  const [a, b, c] = [await k.people.person(), await k.people.person(), await k.people.person()];
  await k.friends(a, b);
  const id = await k.report(a, b);
  await k.rawReport(a.accountId, b.accountId, { opened_at: ago(1), closed_at: ago(0), closed_by: "s1", outcome: "false_report" });
  await k.rawReport(c.accountId, b.accountId, { opened_at: ago(1), closed_at: ago(0), closed_by: "s1", outcome: "no_breach" });
  await k.people.block(a, b);
  const view = await read(id);
  say("338 339", { others: view.others, friendship: view.friendship });
  expect(view.others).toMatchObject({ reports: 2, otherPeople: 1, byThisReporter: 1, noBreach: 1, falseReports: 1 });
  expect(view.friendship?.until).toBeInstanceOf(Date);
});

it("340, 342: the call is not stored; a no to what is not there", async () => {
  const [a, b, me] = [await k.people.person(), await k.people.person(), await k.people.person()];
  const call = newOpaqueId("call");
  await k.sql("INSERT INTO call_refs (id) VALUES ($1)", [call]).catch((error: Error) => say("340 INSERT", error.message));
  const id = await k.rawReport(a.accountId, b.accountId, { call_id: call, context: "call" });
  expect((await read(id)).call).toBe("not_stored");
  const count = async () => (await k.lines()).filter((line) => line.action === "refused").length;
  const before = await count();
  const mine = await k.report(a, me);
  const reader = { ...S1, account: me.accountId };
  expect([await declineReport(k.command, reader, newOpaqueId("rpt")), await declineReport(k.command, reader, mine),
    await declineReport(k.command, reader, id)].map((one) => one.answer)).toEqual(["not_found", "about_you", "not_asked"]);
  expect(await count()).toBe(before);
});
