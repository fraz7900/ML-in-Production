// T-053 K1: what staff write down. Each report function runs in the caller's transaction and writes its log line in the same one,
// so a line that cannot be written leaves nothing done. A report's row is locked here only (lock scan, rule T-053), and nothing is
// taken after it except the log line. No line is written for what did not happen.
import type { AccountStatusReason } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { one, type Db } from "../db.js";

export type StaffAction = "list" | "open_report" | "close_report" | "reopen_report" | "preserve" | "suspend" | "ban" | "lift"
  | "close_account" | "invite" | "refused";
export type ReportOutcome = "no_breach" | "cannot_tell" | "breach_no_action" | "breach_action" | "false_report" | "passed_on";

// No free text: there is no column for it. Which ids an action carries is checked by the database (migration 037).
export interface StaffLogEntry {
  staff: string;
  action: StaffAction;
  accountId?: string;
  reportId?: string;
  reason?: AccountStatusReason;
  suspendedUntil?: Date;
}

export async function writeStaffLog(db: Db, entry: StaffLogEntry): Promise<void> {
  await db.query("INSERT INTO staff_log (staff, action, account_id, report_id, reason, suspended_until) VALUES ($1,$2,$3,$4,$5,$6)",
    [entry.staff, entry.action, entry.accountId, entry.reportId, entry.reason, entry.suspendedUntil]);
}

// Two at the same moment take turns here, and the second reads what the first committed.
function lockReport(db: PoolClient, id: string) {
  return one<{ opened: boolean; closed: boolean }>(db,
    "SELECT opened_at IS NOT NULL AS opened, closed_at IS NOT NULL AS closed FROM reports WHERE id = $1 FOR NO KEY UPDATE", [id]);
}

// Every opening is a line, since staff saw the report each time; opened_at keeps the first.
export async function openReport(db: PoolClient, staff: string, id: string): Promise<"opened" | "already_opened" | "not_found"> {
  const report = await lockReport(db, id);
  if (!report) return "not_found";
  if (!report.opened) await db.query("UPDATE reports SET opened_at = clock_timestamp() WHERE id = $1", [id]);
  await writeStaffLog(db, { staff, action: "open_report", reportId: id });
  return report.opened ? "already_opened" : "opened";
}

export async function closeReport(db: PoolClient, staff: string, id: string, outcome: ReportOutcome, note?: string):
  Promise<"closed" | "not_found" | "already_closed" | "not_opened"> {
  const report = await lockReport(db, id);
  if (!report) return "not_found";
  if (report.closed) return "already_closed";
  if (!report.opened) return "not_opened";
  await db.query("UPDATE reports SET closed_at = clock_timestamp(), closed_by = $2, outcome = $3, note = $4 WHERE id = $1",
    [id, staff, outcome, note]);
  await writeStaffLog(db, { staff, action: "close_report", reportId: id });
  return "closed";
}

// Empties the result. The first opening stays, and the log keeps that the report was closed.
export async function reopenReport(db: PoolClient, staff: string, id: string): Promise<"reopened" | "not_found" | "not_closed"> {
  const report = await lockReport(db, id);
  if (!report) return "not_found";
  if (!report.closed) return "not_closed";
  await db.query("UPDATE reports SET closed_at = NULL, closed_by = NULL, outcome = NULL, note = NULL WHERE id = $1", [id]);
  await writeStaffLog(db, { staff, action: "reopen_report", reportId: id });
  return "reopened";
}
