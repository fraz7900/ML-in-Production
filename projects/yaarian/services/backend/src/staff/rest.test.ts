// T-053 K3a4: the rest of the reviews of K3a (F-T-053-321 to 327, 341).
import { newOpaqueId } from "@yaarian/shared";
import { Client, type QueryConfig } from "pg";
import { describe, expect, it, vi } from "vitest";

import { skipDbTests } from "../test-db.js";
import { checkReader, inForce, listReports } from "./read.js";
import { declineReport, readReport } from "./report.js";
import { ago, readFixtures } from "./test-read-fixtures.js";

const PHONE = "33333333-3333-4333-8333-333333333333";
const OTHER_PHONE = "44444444-4444-4444-8444-444444444444";

type PlanNode = { "Actual Rows": number; "Actual Loops": number; Plans?: PlanNode[] } & Record<string, unknown>;

describe.skipIf(skipDbTests)("the rest of what a reader is told", () => {
  const t = readFixtures();
  const staff = { staff: "s1" };
  const ban = (id: string) => t.sql("UPDATE accounts SET status = 'banned' WHERE id = $1", [id]);

  it.each(["minor_safety", "threats_or_violence", "self_harm"])("lists %s before an older report", async (category) => {
    const [a, b, c] = [await t.account(), await t.account(), await t.account()];
    await t.report(a, b, { created_at: ago(9) });
    const urgent = await t.report(c, b, { category });
    expect((await t.shown(listReports(t.pool, staff))).list[0]).toMatchObject({ reportId: urgent, urgent: true });
  });

  it("says of a line how many are unopened and whether any is preserved, over a person's accounts", async () => {
    const [before, now, b] = [await t.account(PHONE, "closed"), await t.account(PHONE), await t.account()];
    await t.report(before, b, { opened_at: ago(1), created_at: ago(9) });
    await t.report(now, b, { preserved: true, preserved_at: ago(0), retain_until: ago(-9000) });
    await t.report(now, b);
    expect((await t.shown(listReports(t.pool, staff))).list).toMatchObject([{ count: 3, unopened: 2, preserved: true }]);
  });

  it("says of the reports about the reader until when the longest is kept, and counts no closed one", async () => {
    const [me, a] = [await t.account(), await t.account()];
    const reader = { staff: "s1", account: me.id };
    expect((await t.shown(listReports(t.pool, reader))).aboutYou).toEqual({ reports: 0, keptUntil: null });
    const longest = ago(-900);
    await t.report(a, me, { retain_until: longest });
    await t.report(a, me, { retain_until: ago(-800) });
    await t.report(a, me, { retain_until: ago(-999), opened_at: ago(1), closed_at: ago(0), closed_by: "s1",
      outcome: "no_breach" });
    expect((await t.shown(listReports(t.pool, reader))).aboutYou).toEqual({ reports: 2, keptUntil: longest });
  });

  it("refuses a reader's account with no living account on its phone", async () => {
    const [gone, before, now] = [await t.account(randomLine(), "closed"), await t.account(PHONE, "closed"),
      await t.account(PHONE)];
    const answers = [newOpaqueId("acct"), gone.id, before.id, now.id].map((id) => checkReader(t.pool, id));
    expect(await Promise.all(answers)).toEqual(["no_account", "account_gone", "ok", "ok"]);
    expect(await listReports(t.pool, { staff: "s1", account: gone.id })).toEqual({ answer: "reader_gone" });
  });
  const randomLine = () => "55555555-5555-4555-8555-555555555555";

  it("tells in force about every account of both phones, and takes only a reporter's block", async () => {
    const [sender, other] = [await t.account(PHONE, "closed"), await t.account(PHONE)];
    const [old, barred] = [await t.account(OTHER_PHONE, "closed"), await t.account(OTHER_PHONE)];
    await ban(barred.id);
    await t.report(sender, old);
    await t.block(await t.account(), barred);
    expect((await t.shown(inForce(t.pool, staff))).list).toMatchObject([{ reports: 1, reporterBlocked: false,
      handle: { unframed: barred.handle } }]);
    await t.block(other, old);
    expect((await t.shown(inForce(t.pool, staff))).list[0]!.reporterBlocked).toBe(true);
  });

  // Over the pool, the 58,800 blocks alone can pass its limit for one statement on a busy machine. This connection is
  // the test's own, and each of its statements still ends after a minute.
  async function loadBarred(loader: Client): Promise<void> {
    await loader.query("SET statement_timeout = '60s'");
    await loader.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, line_id)
      SELECT 'acct_load_' || n, 'load_' || lpad(n::text, 5, '0'), '2026-12-16', true,
        CASE WHEN n <= 800 THEN 'banned' ELSE 'active' END, gen_random_uuid() FROM generate_series(1, 5000) n`);
    await loader.query(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
      SELECT 'rpt_load_' || n, 'acct_load_' || (n + 800), 'acct_load_' || (n % 800 + 1), 'profile', 'other', now(),
        now() + interval '30 days' FROM generate_series(1, 4000) n`);
    await loader.query(`INSERT INTO blocks SELECT 'acct_load_' || n, 'acct_load_' || m
      FROM generate_series(801, 5000) n, generate_series(1, 14) m`);
    await loader.query("ANALYZE accounts, reports, blocks");
  }

  // The rows gone through by every look that `run` sends, by running each look once more under EXPLAIN.
  async function rowsRead<T>(loader: Client, run: () => Promise<T>): Promise<{ result: T; rows: number }> {
    const spy = vi.spyOn(Client.prototype, "query");
    let result: T;
    let sent: unknown[][];
    try {
      result = await run();
      sent = [...spy.mock.calls] as unknown[][];
    } finally {
      spy.mockRestore();
    }
    let rows = 0;
    for (const [query, values] of sent) {
      const { text, values: given = values } = typeof query === "string" ? { text: query, values } : query as QueryConfig;
      // Every look that names one of the three tables, also one that begins with a comment.
      const look = text.replace(/^(\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)+/, "");
      if (!/^(SELECT|WITH)\b/i.test(look) || !/\b(accounts|reports|blocks)\b/i.test(look)) continue;
      const plan = await loader.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${text}`, given as unknown[]);
      rows += readByPlan((plan.rows[0]["QUERY PLAN"] as { Plan: PlanNode }[])[0]!.Plan);
    }
    return { result, rows };
  }

  // What each step of a plan returned or threw out, for each time it ran. Every step, whatever it is called: rows that
  // were gathered first and are gone through again stand in no table's step.
  const readByPlan = (node: PlanNode): number => {
    const dropped = Object.entries(node).filter(([key]) => key.startsWith("Rows Removed by"));
    const own = dropped.reduce((sum, [, rows]) => sum + Number(rows), node["Actual Rows"]) * node["Actual Loops"];
    return (node.Plans ?? []).reduce((sum, child) => sum + readByPlan(child), own);
  };

  const MOST_ROWS = 200_000;

  // The counter itself: the reports gathered once and then gone through for each of the 800 are millions of rows.
  it("counts the rows of a gathered list each time they are gone through", { timeout: 120_000 }, async () => {
    const loader = new Client({ connectionString: t.url });
    await loader.connect();
    try {
      await loadBarred(loader);
      const gathered = `WITH targets AS MATERIALIZED (SELECT target FROM reports)
        SELECT (SELECT count(*) FROM targets WHERE target = a.id) FROM accounts a WHERE a.status = 'banned'`;
      expect((await rowsRead(loader, () => loader.query(gathered))).rows).toBeGreaterThan(MOST_ROWS);
    } finally {
      await loader.end();
    }
  });

  // What it goes through, not how long it takes, says that only the ten shown are counted for: about 88,000 rows, and
  // over 3 million if all 800 were.
  it("answers the last page of 800 barred people, counting for its ten only", { timeout: 120_000 }, async () => {
    const loader = new Client({ connectionString: t.url });
    await loader.connect();
    try {
      await loadBarred(loader);
      // `shown` is the wide clock: the program gives a read 2 s for all its work and answers `busy` after that.
      const last = await t.shown(inForce(t.pool, staff, 79));
      expect([last.total, last.list.length, last.list[0]!.handle]).toEqual([800, 10, { unframed: "load_00791" }]);
      const { rows } = await rowsRead(loader, () => t.shown(inForce(t.pool, staff, 79)));
      // More than the reports alone: the looks were found and run.
      expect(rows).toBeGreaterThan(4_000);
      expect(rows).toBeLessThan(MOST_ROWS);
    } finally {
      await loader.end();
    }
  });

  it("tells of one report over every account of the phones, with what was decided and found", async () => {
    const [me, mate] = [await t.account(), await t.account(PHONE, "closed")];
    const [sender, senderNow] = [await t.account(OTHER_PHONE, "closed"), await t.account(OTHER_PHONE)];
    const [person, reader] = [await t.account(PHONE), { staff: "s1", account: me.id }];
    // The reader's friend is an older account of the reported person's phone.
    await t.friends(me, mate);
    const call = newOpaqueId("call");
    const callAt = new Date();
    const friendship = await t.friends(senderNow, person);
    await t.sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
      VALUES ($1, $2, $3, $4, 'expired', $5, $5)`, [call, friendship, senderNow.id, person.id, callAt]);
    await t.block(person, senderNow);
    const id = await t.report(senderNow, person, { context: "call", call_id: call, preserved: true, preserved_at: ago(0),
      call_kind: "friend", call_at: callAt, call_answered: false, call_caller: senderNow.id,
      retain_until: ago(-9000), opened_at: ago(2), closed_at: ago(1), closed_by: "s2", outcome: "passed_on", note: "seen" });
    const third = await t.account(OTHER_PHONE.replace("4", "6"), "closed");
    const thirdNow = await t.account(OTHER_PHONE.replace("4", "6"));
    for (const by of [third, thirdNow]) await t.report(by, person);
    await t.report(sender, await t.account());
    // Two accounts of one phone are one person that the reporter has reported.
    await t.report(sender, mate);
    const until = new Date("2030-01-01T00:00:00Z");
    await t.sql(`INSERT INTO staff_log (staff, action, account_id, reason, suspended_until)
      VALUES ('s1', 'suspend', $1, 'spam', $2)`, [mate.id, until]);
    for (const action of ["ban", "lift"]) {
      await t.sql("INSERT INTO staff_log (staff, action, account_id) VALUES ('s1', $1, $2)", [action, person.id]);
    }
    await t.sql("UPDATE accounts SET status = 'suspended', suspended_until = $2 WHERE id = $1", [person.id, until]);

    expect(await readReport(t.pool, reader, id)).toEqual({ answer: "you_know_them" });
    expect(await declineReport(t.pool, reader, id)).toEqual({ answer: "noted" });
    expect(await t.shown(readReport(t.pool, reader, id, { confirmed: true }))).toMatchObject({
      preserved: true, reporterBlocked: false, call: { answered: false, by: "reporter" },
      result: { outcome: "passed_on", by: "s2", note: { unframed: "seen" } },
      reported: { until },
      others: { reports: 3, otherPeople: 1, byThisReporter: 1 },
      reporter: { reports: 3, people: 2 },
      decisions: [{ action: "suspend", until }, { action: "ban" }, { action: "lift" }],
    });
  });
});
