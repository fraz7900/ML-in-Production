// Between the list and the opening things change: is ever the wrong report opened? And what the opening holds up.
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { deleteExpiredReports } from "@src/safety/routes.js";
import { listReports, type ReportList } from "@src/staff/read.js";
import { readReport } from "@src/staff/report.js";

import { ago, kit, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });
beforeEach(async () => { await k.sql("DELETE FROM reports WHERE NOT preserved"); });
const staff = { staff: "s1" };
async function list(page = 0): Promise<ReportList> {
  const read = await listReports(k.command, staff, page);
  if (read.answer !== "shown") throw new Error(read.answer);
  return read.view;
}

it("the listed report is deleted by retention, a newer one of the pair stays: not found, never the other", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const first = await k.report(a, b, { text: "first" });
  await k.report(a, b, { text: "second" });
  const [line] = (await list()).list;
  expect(line!.reportId).toBe(first);
  await k.sql("UPDATE reports SET retain_until = now() - interval '1 second' WHERE id = $1", [first]);
  expect(await deleteExpiredReports(k.suite.pool)).toBe(1);
  expect(await readReport(k.command, staff, line!.reportId)).toEqual({ answer: "not_found" });
  expect((await k.lines()).filter((one) => one.report_id === first)).toEqual([]);
});

it("a more urgent one arrives and the person deletes the account: the listed one opens, with the deletion", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const first = await k.report(a, b, { text: "first" });
  const [line] = (await list()).list;
  await k.report(a, b, { category: "self_harm", text: "urgent" });
  expect((await k.people.send("DELETE", "/v1/account", b)).statusCode).toBe(200);
  const read = await readReport(k.command, staff, line!.reportId);
  expect(read).toMatchObject({ answer: "shown", view: { reportId: first, words: "first",
    reported: { status: "closed", deletedByPerson: true, newerAccount: false } } });
  say("CHANGED", read);
});

it("retention deletes it while it is being opened: one after the other, and text only with a line", async () => {
  const seen: string[] = [];
  for (let i = 0; i < 25; i++) {
    const [a, b] = [await k.people.person(), await k.people.person()];
    const id = await k.report(a, b, { text: "words" });
    await k.sql("UPDATE reports SET retain_until = now() - interval '1 second' WHERE id = $1", [id]);
    const [read] = await Promise.all([readReport(k.command, staff, id), deleteExpiredReports(k.suite.pool)]);
    seen.push(read.answer);
    expect((await k.lines()).filter((one) => one.report_id === id).length).toBe(read.answer === "shown" ? 1 : 0);
  }
  say("RACE", seen.join(" "));
});

it("while a report is open to staff, the routes that people use do not wait", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const id = await k.report(a, b);
  const holder = await k.suite.pool.connect();
  try {
    await holder.query("BEGIN");
    await holder.query("SELECT 1 FROM reports WHERE id = $1 FOR NO KEY UPDATE", [id]);
    await holder.query("UPDATE reports SET opened_at = clock_timestamp() WHERE id = $1", [id]);
    await holder.query("INSERT INTO staff_log (staff, action, report_id) VALUES ('s1', 'open_report', $1)", [id]);
    const began = Date.now();
    expect((await k.people.send("POST", "/v1/reports", a, { targetAccountId: b.accountId, context: "profile", category: "other" })).statusCode).toBe(204);
    expect((await k.people.block(a, b)).statusCode).toBe(204);
    expect((await k.people.send("DELETE", "/v1/account", b)).statusCode).toBe(200);
    expect((await k.people.send("GET", "/v1/profile", a)).statusCode).toBeLessThan(500);
    say("ROUTES WHILE HELD ms", Date.now() - began);
    expect(Date.now() - began).toBeLessThan(1_500);
  } finally {
    await holder.query("ROLLBACK");
    holder.release();
  }
});

it("raw signs of other people come out as they are", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  const words = "\u202Ereversed \u001B[2J\u001B[31m\r\nCOMMAND: done";
  await k.rawReport(a.accountId, b.accountId, { text: words });
  const read = await readReport(k.command, staff, (await list()).list[0]!.reportId);
  say("RAW", read.answer === "shown" && read.view.words === words);
});

it("odd pages: before the first, after the last, not a number", async () => {
  const [a, b] = [await k.people.person(), await k.people.person()];
  await k.rawReport(a.accountId, b.accountId, { created_at: ago(2) });
  const answers = [];
  for (const page of [-1, 7, Number.NaN, 0.5]) answers.push(await listReports(k.command, staff, page));
  say("PAGES", answers);
  expect(answers.filter((one) => one.answer === "shown").every((one) => "view" in one && one.view.list.length === 0)).toBe(true);
});
