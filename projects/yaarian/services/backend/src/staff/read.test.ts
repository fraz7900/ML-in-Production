// T-053 K3a: the list of open reports and what is in force, against the database.
import { newOpaqueId } from "@yaarian/shared";
import { describe, expect, it, vi } from "vitest";

import { skipDbTests } from "../test-db.js";
import { checkReader, inForce, listReports, PAGE_SIZE } from "./read.js";
import { ago, readFixtures } from "./test-read-fixtures.js";

describe.skipIf(skipDbTests)("the lists staff see", () => {
  const t = readFixtures();
  const staff = { staff: "s1" };

  it("gives reports written without a time in one millisecond the order they were written in", async () => {
    const [a, b] = [await t.account(), await t.account()];
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now());
    const written: string[] = [];
    try {
      for (let i = 0; i < 8; i++) written.push(await t.report(a, b));
    } finally {
      now.mockRestore();
    }
    const rows = await t.sql("SELECT id FROM reports ORDER BY created_at, id");
    expect(rows.map((row) => row.id)).toEqual(written);
  });

  it("lists urgent first and then the oldest, one line for one person about one other, in pages", async () => {
    const [a, b, c] = [await t.account(), await t.account(), await t.account()];
    const old = await t.report(a, b, { created_at: ago(9) });
    await t.report(a, b, { created_at: ago(8) });
    const urgent = await t.report(a, b, { category: "self_harm", created_at: ago(2) });
    const oldest = await t.report(c, b, { created_at: ago(10) });
    await t.report(c, a, { closed_at: new Date(), opened_at: ago(1), closed_by: "s1", outcome: "no_breach" });
    const view = await t.shown(listReports(t.pool, staff));
    expect(view).toMatchObject({ lines: 2, reports: 4, aboutYou: { reports: 0, keptUntil: null }, page: 0 });
    expect(view.list.map((line) => [line.reportId, line.count, line.urgent])).toEqual([[urgent, 3, true], [oldest, 1, false]]);
    expect(await t.lines()).toEqual([{ action: "list", report_id: null }]);
    // Closing the line's report brings the next of the pair, the oldest.
    await t.sql("UPDATE reports SET opened_at = now(), closed_at = now(), closed_by = 's1', outcome = 'no_breach' WHERE id = $1",
      [urgent]);
    expect((await t.shown(listReports(t.pool, staff))).list.map((line) => line.reportId)).toEqual([oldest, old]);

    for (let i = 0; i < PAGE_SIZE; i++) await t.report(await t.account(), b);
    const second = await t.shown(listReports(t.pool, staff, 1));
    expect([second.lines, second.list.length]).toEqual([PAGE_SIZE + 2, 2]);
  });

  it("never lists a report about the reader, nor counts it, over all accounts of the reader", async () => {
    const phone = "22222222-2222-4222-8222-222222222222";
    const before = await t.account(phone, "closed");
    const me = await t.account(phone);
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, before, { category: "threats_or_violence" });
    const id = await t.report(a, b);
    const list = await t.shown(listReports(t.pool, { staff: "s1", account: me.id }));
    expect(list).toMatchObject({ lines: 1, reports: 1, aboutYou: { reports: 1, keptUntil: expect.any(Date) } });
    expect(list.list.map((line) => line.reportId)).toEqual([id]);
  });

  it("refuses a reader's account that does not exist, so that the protection is never silently off", async () => {
    const me = await t.account();
    const reader = { staff: "s1", account: newOpaqueId("acct") };
    expect([await checkReader(t.pool, me.id), await checkReader(t.pool, reader.account)]).toEqual(["ok", "no_account"]);
    expect(await listReports(t.pool, reader)).toEqual({ answer: "reader_gone" });
  });

  it("lists every suspension and ban that is in force, also when no report is left", async () => {
    const [me, a, b, reporter] = [await t.account(), await t.account(), await t.account(), await t.account()];
    await t.sql("UPDATE accounts SET status = 'suspended', suspended_until = $2, status_reason = 'spam' WHERE id = $1",
      [a.id, ago(-24)]);
    await t.sql("UPDATE accounts SET status = 'banned' WHERE id = ANY($1)", [[b.id, me.id]]);
    await t.report(reporter, a);
    await t.report(reporter, me);
    await t.block(reporter, a);
    const view = await t.shown(inForce(t.pool, { staff: "s1", account: me.id }));
    expect(view.total).toBe(3);
    expect(view.list.find((line) => line.accountId === a.id)).toMatchObject({ handle: { unframed: a.handle }, status: "suspended",
      until: expect.any(Date), reason: "spam", own: false, deletedByPerson: false, reports: 1, reporterBlocked: true });
    expect(view.list.find((line) => line.accountId === b.id)).toMatchObject({ status: "banned", reason: "rules", reports: 0,
      reporterBlocked: null });
    expect(view.list.find((line) => line.accountId === me.id)).toMatchObject({ own: true, reports: null, reporterBlocked: null });
    expect(await t.lines()).toEqual([{ action: "list", report_id: null }]);
  });

  it("gives no list when the log line is not committed", async () => {
    await t.report(await t.account(), await t.account());
    await t.withFailingCommit(async () => {
      for (const answer of [await listReports(t.pool, staff), await inForce(t.pool, staff)]) {
        expect(answer).toEqual({ answer: "not_shown" });
      }
    });
  });
});
