// Can the reader learn anything of a report about themselves? Every answer is compared before and after such reports.
import { afterAll, beforeAll, expect, it } from "vitest";

import { inForce, listReports } from "@src/staff/read.js";
import { readReport } from "@src/staff/report.js";
import type { Person } from "@src/test-call-ends.js";

import { ago, kit, say, type Kit } from "./kit.js";

let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });

it("changes nothing but the one number, whatever the reports about the reader are", async () => {
  const old = await k.people.person();
  const me = await k.reinstall(old, `me_${old.handle}`);
  const [a, b, c]: Person[] = [await k.people.person(), await k.people.person(), await k.people.person()];
  const reader = { staff: "s1", account: me.accountId };
  const ids = [await k.report(a!, b!, { category: "harassment" }), await k.report(c!, b!, { category: "self_harm" }),
    await k.report(b!, a!, { category: "spam_or_scam" })];
  await k.sql("UPDATE accounts SET status = 'banned' WHERE id = ANY($1)", [[b!.accountId, me.accountId]]);
  for (const id of ids) await readReport(k.command, reader, id, { confirmed: true });

  const all = async () => {
    const list = await listReports(k.command, reader);
    const opened = [];
    for (const id of ids) opened.push(await readReport(k.command, reader, id));
    return { about: list.answer === "shown" ? list.view.aboutYou : -1,
      rest: JSON.stringify([list.answer === "shown" && { ...list.view, aboutYou: 0 }, opened, await inForce(k.command, reader)]) };
  };
  const before = await all();
  // By the reporters of the listed reports, by the reported person, about both accounts of the reader; urgent, preserved,
  // opened and closed ones; and many.
  const closed = { opened_at: ago(3), closed_at: ago(2), closed_by: "s1", outcome: "false_report" };
  const mine = [
    await k.rawReport(a!.accountId, me.accountId, { category: "minor_safety" }),
    await k.rawReport(b!.accountId, old.accountId, { category: "threats_or_violence", created_at: ago(700) }),
    await k.rawReport(c!.accountId, me.accountId, { preserved: true, preserved_at: ago(1), retain_until: ago(-9000) }),
    await k.rawReport(a!.accountId, old.accountId, closed),
    await k.rawReport(c!.accountId, me.accountId, { ...closed, outcome: "no_breach" }),
  ];
  for (let i = 0; i < 40; i++) await k.rawReport(a!.accountId, me.accountId);
  const after = await all();
  expect(after.rest).toBe(before.rest);
  expect([before.about, after.about]).toEqual([0, 43]);

  for (const id of mine) {
    for (const confirmed of [false, true]) expect(await readReport(k.command, reader, id, { confirmed })).toEqual({ answer: "about_you" });
  }
  // Nothing of it in the log or on the report either.
  expect((await k.lines()).filter((line) => mine.includes(line.report_id))).toEqual([]);
  const pages = [];
  for (let page = 0; page < 3; page++) pages.push(await listReports(k.command, reader, page));
  expect(JSON.stringify(pages)).not.toContain(mine[0]);
  say("OWN", { before: before.about, after: after.about });
});
