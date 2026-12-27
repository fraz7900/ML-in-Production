// T-053 K1: what staff write down. Each function works inside a transaction of the caller, and a report function writes its log
// line in the same one, so a line that cannot be written leaves nothing done. A report's row is locked here only (lock scan, rule
// T-053), and nothing is taken after it except the log line. No line is written for what did not happen.
import type { AccountStatusReason } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { one } from "../db.js";
import { HttpError } from "../http.js";

// A single state read again (before confirmation, after unsure, after a decision) and the same open report read again by the
// same reader after a decision write NO line in the log, because nothing is shown that the reader did not have on the screen
// already; opening a report and reading a list keep their lines (T-053 K3d2 / 483).
export const STAFF_ACTIONS = ["list", "open_report", "close_report", "reopen_report", "preserve", "suspend", "ban", "lift",
  "close_account", "invite", "refused", "empty_bio"] as const;
export const REPORT_OUTCOMES = ["no_breach", "cannot_tell", "breach_no_action", "breach_action", "false_report",
  "passed_on"] as const;
// As migration 037 has it.
const NOTE_MAX = 500;
export type StaffAction = (typeof STAFF_ACTIONS)[number];
export type ReportOutcome = (typeof REPORT_OUTCOMES)[number];

// What a line is about: a report or an account, never both (D-498), and no free text. The database checks the same.
interface Line<A extends StaffAction> { staff: string; action: A }
interface NoReport { reportId?: never }
interface NoAccount { accountId?: never }
interface NoDetail { reason?: never; suspendedUntil?: never }
type Neither = NoReport & NoAccount;
export type StaffLogEntry =
  | (Line<"open_report" | "close_report" | "reopen_report" | "preserve"> & { reportId: string } & NoAccount & NoDetail)
  | (Line<"lift" | "close_account" | "empty_bio"> &{ accountId: string } & NoReport & NoDetail)
  | (Line<"ban"> & { accountId: string; reason?: AccountStatusReason; suspendedUntil?: never } & NoReport)
  | (Line<"suspend"> & { accountId: string; reason?: AccountStatusReason; suspendedUntil?: Date } & NoReport)
  | (Line<"refused"> & (({ accountId: string } & NoReport) | ({ reportId: string } & NoAccount) | Neither) & NoDetail)
  | (Line<"list" | "invite"> & Neither & NoDetail);

// Fixed words only. A database error carries the failing row (the report, its text, the accounts), so it is never passed on,
// not even as a cause.
export class StaffStoreError extends Error {
  constructor(code: "staff_store_failed" | "staff_store_needs_transaction" = "staff_store_failed") {
    super(code);
    this.name = "StaffStoreError";
  }
}

// The savepoint is the first statement: PostgreSQL refuses it outside a transaction (25P01), so nothing has happened yet. After
// a failure in the database the transaction stays aborted. A failure on the driver's side does not abort it, and nothing here
// goes back to the savepoint: callers use a transaction helper (transact, change), which never commits after a throw.
// A budget's 503 is passed on, as it holds nothing of a row and tells a held log from a failure (F-T-053-240).
async function inCaller<T>(db: PoolClient, work: () => Promise<T>): Promise<T> {
  try {
    await db.query("SAVEPOINT staff_store");
    const result = await work();
    await db.query("RELEASE SAVEPOINT staff_store");
    return result;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const outside = (error as { code?: unknown }).code === "25P01";
    throw new StaffStoreError(outside ? "staff_store_needs_transaction" : "staff_store_failed");
  }
}

async function addLine(db: PoolClient, entry: StaffLogEntry): Promise<void> {
  await db.query("INSERT INTO staff_log (staff, action, account_id, report_id, reason, suspended_until) VALUES ($1,$2,$3,$4,$5,$6)",
    [entry.staff, entry.action, entry.accountId, entry.reportId, entry.reason, entry.suspendedUntil]);
}

export function writeStaffLog(db: PoolClient, entry: StaffLogEntry): Promise<void> {
  return inCaller(db, () => addLine(db, entry));
}

// Two at the same moment take turns here, and the second reads what the first committed.
function lockReport(db: PoolClient, id: string) {
  return one<{ opened: boolean; closed: boolean; preserved: boolean }>(db,
    "SELECT opened_at IS NOT NULL AS opened, closed_at IS NOT NULL AS closed, preserved FROM reports WHERE id = $1 FOR NO KEY UPDATE", [id]);
}

// Every opening is a line, since staff saw the report each time; opened_at keeps the first.
export function openReport(db: PoolClient, staff: string, id: string): Promise<"opened" | "already_opened" | "not_found"> {
  return inCaller(db, async () => {
    const report = await lockReport(db, id);
    if (!report) return "not_found";
    if (!report.opened) await db.query("UPDATE reports SET opened_at = clock_timestamp() WHERE id = $1", [id]);
    await addLine(db, { staff, action: "open_report", reportId: id });
    return report.opened ? "already_opened" : "opened";
  });
}

export function closeReport(db: PoolClient, staff: string, id: string, outcome: ReportOutcome, note?: string,
  expected?: { preserved: boolean; closed: boolean }):
  Promise<"closed" | "not_found" | "already_closed" | "not_opened" | "bad_outcome" | "bad_note" | "changed"> {
  // What the database would refuse with the one fixed word has a word of its own, before it is asked (F-T-053-228).
  if (!REPORT_OUTCOMES.includes(outcome)) return Promise.resolve("bad_outcome");
  // Counted in characters, as the database counts.
  if (note !== undefined && (note === "" || [...note].length > NOTE_MAX)) return Promise.resolve("bad_note");
  return inCaller(db, async () => {
    const report = await lockReport(db, id);
    if (!report) return "not_found";
    if (expected && (report.closed !== expected.closed || report.preserved !== expected.preserved)) return "changed";
    if (report.closed) return "already_closed";
    if (!report.opened) return "not_opened";
    // Never before the opening, also when the clock was set back in between.
    await db.query(`UPDATE reports SET closed_at = GREATEST(clock_timestamp(), opened_at), closed_by = $2, outcome = $3,
      note = $4 WHERE id = $1`, [id, staff, outcome, note]);
    await addLine(db, { staff, action: "close_report", reportId: id });
    return "closed";
  });
}

// Empties the result. The first opening stays, and the log keeps that the report was closed.
export function reopenReport(db: PoolClient, staff: string, id: string): Promise<"reopened" | "not_found" | "not_closed"> {
  return inCaller(db, async () => {
    const report = await lockReport(db, id);
    if (!report) return "not_found";
    if (!report.closed) return "not_closed";
    await db.query("UPDATE reports SET closed_at = NULL, closed_by = NULL, outcome = NULL, note = NULL WHERE id = $1", [id]);
    await addLine(db, { staff, action: "reopen_report", reportId: id });
    return "reopened";
  });
}
