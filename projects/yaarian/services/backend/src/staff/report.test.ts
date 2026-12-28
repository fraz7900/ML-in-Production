// T-053 K3a: one report, against the database.
import { newOpaqueId } from "@yaarian/shared";
import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { declineReport, readReport } from "./report.js";
import { ago, readFixtures, type Account } from "./test-read-fixtures.js";

describe.skipIf(skipDbTests)("one report, as staff see it", () => {
  const t = readFixtures();
  const staff = { staff: "s1" };

  it("shows what a fair decision needs, over all accounts of a phone", async () => {
    const [reporter, other] = [await t.account(), await t.account()];
    const phone = "11111111-1111-4111-8111-111111111111";
    const before = await t.account(phone, "closed");
    const newer = await t.account(phone);
    const friendship = await t.friends(reporter, before);
    await t.block(reporter, newer);
    const call = newOpaqueId("call");
    const callAt = ago(5);
    await t.sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
      VALUES ($1, $2, $3, $4, 'ended', $5, $5, $5)`, [call, friendship, before.id, reporter.id, callAt]);
    const id = await t.report(reporter, before, { context: "call", category: "harassment", text: "rude words", call_id: call,
      call_kind: "friend", call_at: callAt, call_answered: true, call_caller: before.id });
    await t.report(reporter, other, { opened_at: ago(3), closed_at: ago(2), closed_by: "s1", outcome: "false_report" });
    await t.report(other, newer, { category: "spam_or_scam" });
    await t.report(other, before, { category: "spam_or_scam" });
    await t.sql("INSERT INTO account_erasures (account_id, asked_at, due_at) VALUES ($1, now(), now())", [newer.id]);
    await t.sql("INSERT INTO staff_log (staff, action, account_id, reason) VALUES ('s1', 'suspend', $1, 'spam')", [newer.id]);
    await t.sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [newer.id]);

    const view = await t.shown(readReport(t.pool, staff, id));
    expect(view).toMatchObject({
      reportId: id, category: "harassment", context: "call", words: { unframed: "rude words" }, message: null, preserved: false,
      openedBefore: false, result: null, youKnowThem: false, reporterBlocked: true,
      call: { kind: "friend", by: "reported", answered: true },
      friendship: { since: expect.any(Date), until: expect.any(Date), closed: true, hiddenWhileBarred: false },
      reporter: { handle: { unframed: reporter.handle }, reports: 2, people: 2, noBreach: 0, falseReports: 1 },
      reported: { accountId: before.id, handle: { unframed: newer.handle }, interests: [{ unframed: "music" }],
        languages: [{ unframed: "en" }],
        status: "suspended", until: null, reason: "rules", newerAccount: true, deletedByPerson: true },
      others: { reports: 2, otherPeople: 1, byThisReporter: 0, categories: [{ category: "spam_or_scam", reports: 2, people: 1 }] },
      decisions: [{ action: "suspend", reason: "spam", until: null }],
    });
    expect(await t.lines()).toContainEqual({ action: "open_report", report_id: id });
    expect((await t.shown(readReport(t.pool, staff, id))).openedBefore).toBe(true);
  });

  it("shows the reported message and a friendship that is over, and nothing where there is no call or block", async () => {
    const [a, b] = [await t.account(), await t.account()];
    const friendship = await t.friends(a, b, true);
    const message = newOpaqueId("msg");
    await t.sql("INSERT INTO messages VALUES ($1, $2, $3, 'now changed', now())", [message, friendship, b.id]);
    const id = await t.report(a, b, { context: "chat", message_id: message, evidence_text: "as sent", evidence_sent_at: ago(2) });
    expect(await t.shown(readReport(t.pool, staff, id))).toMatchObject({
      message: { text: { unframed: "as sent" }, sentAt: expect.any(Date) }, words: null, call: null,
      friendship: { since: expect.any(Date), until: expect.any(Date) },
      reporterBlocked: false, reported: { status: "active", until: null, reason: null, newerAccount: false, deletedByPerson: false },
      others: { reports: 0, otherPeople: 0, categories: [] }, decisions: [],
    });
  });

  it("never opens a report about the reader, nor counts it, over all accounts of the reader", async () => {
    const phone = "22222222-2222-4222-8222-222222222222";
    const before = await t.account(phone, "closed");
    const me = await t.account(phone);
    const reader = { staff: "s1", account: me.id };
    const [a, b] = [await t.account(), await t.account()];
    const mine = await t.report(a, before);
    const id = await t.report(a, b);
    expect(await readReport(t.pool, reader, mine, { confirmed: true })).toEqual({ answer: "about_you" });
    expect((await t.shown(readReport(t.pool, reader, id))).reporter).toMatchObject({ reports: 1, people: 1 });
    expect((await t.lines()).map((line) => line.report_id)).not.toContain(mine);
  });

  it.each([
    ["a friend now", (me: Account, them: Account) => t.friends(me, them)],
    ["a friend earlier", (me: Account, them: Account) => t.friends(me, them, true)],
    ["blocked by the reader", (me: Account, them: Account) => t.block(me, them)],
  ])("asks first when one of the two is %s", async (_, relate) => {
    for (const side of [0, 1]) {
      const [me, a, b] = [await t.account(), await t.account(), await t.account()];
      const reader = { staff: "s1", account: me.id };
      const id = await t.report(a, b);
      await relate(me, [a, b][side]!);
      expect(await readReport(t.pool, reader, id)).toEqual({ answer: "you_know_them" });
      expect((await t.sql("SELECT opened_at FROM reports WHERE id = $1", [id]))[0].opened_at).toBeNull();
      expect((await t.lines()).map((line) => line.report_id)).not.toContain(id);
      expect((await t.shown(readReport(t.pool, reader, id, { confirmed: true }))).youKnowThem).toBe(true);
    }
  });

  it("asks first about a report by the reader, and writes down a no", async () => {
    const [me, b] = [await t.account(), await t.account()];
    const reader = { staff: "s1", account: me.id };
    const id = await t.report(me, b);
    expect(await readReport(t.pool, reader, id)).toEqual({ answer: "you_know_them" });
    expect(await declineReport(t.pool, reader, id)).toEqual({ answer: "noted" });
    expect(await t.lines()).toEqual([{ action: "refused", report_id: id }]);
    expect(await readReport(t.pool, reader, newOpaqueId("rpt"))).toEqual({ answer: "not_found" });
  });

  it("gives no text when the log line is not committed", async () => {
    const me = await t.account();
    const id = await t.report(me, await t.account(), { text: "secret words" });
    await t.withFailingCommit(async () => {
      for (const answer of [await readReport(t.pool, staff, id),
        await declineReport(t.pool, { staff: "s1", account: me.id }, id)]) {
        expect(answer).toEqual({ answer: "not_shown" });
      }
      expect((await t.sql("SELECT opened_at FROM reports WHERE id = $1", [id]))[0].opened_at).toBeNull();
    });
  });

  it("says busy when the report is held", async () => {
    const id = await t.report(await t.account(), await t.account());
    const holder = await t.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM reports WHERE id = $1 FOR UPDATE", [id]);
      expect(await readReport(t.pool, staff, id)).toEqual({ answer: "busy" });
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  });
});
