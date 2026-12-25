// F-T-053-206: a line about an account may also name a report, so the log goes on saying who was reported (D-498).
// Copy to projects/yaarian/services/backend/src/staff/. Red at 987ee4a7. Green once the check refuses a report id beside an account id.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { transact } from "../db.js";
import { deleteExpiredReports } from "../safety/routes.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { closeReport, openReport, writeStaffLog } from "./store.js";

describe.skipIf(skipDbTests)("D-498: the log does not keep who was reported", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { db = await isolatedDatabase(); }, 40_000);
  afterAll(async () => { await db?.close(); });

  it("has no line that joins an account to a report after the report is deleted", async () => {
    await db.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES
      ('acct_a', 'r_a', '2026-12-16', true), ('acct_b', 'r_b', '2026-12-16', true)`);
    await db.pool.query(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
      VALUES ('rpt_x', 'acct_a', 'acct_b', 'profile', 'other', now(), now() - interval '1 second')`);
    await transact(db.pool, (c) => openReport(c, "s1", "rpt_x"));
    await transact(db.pool, (c) => closeReport(c, "s1", "rpt_x", "breach_action"));
    for (const action of ["suspend", "ban", "lift", "close_account"] as const) {
      await writeStaffLog(db.pool, { staff: "s1", action, accountId: "acct_b", reportId: "rpt_x" }).catch(() => undefined);
    }

    expect(await deleteExpiredReports(db.pool)).toBe(1);

    expect((await db.pool.query("SELECT action, account_id, report_id FROM staff_log WHERE account_id IS NOT NULL AND report_id IS NOT NULL")).rows)
      .toEqual([]);
  });
});
