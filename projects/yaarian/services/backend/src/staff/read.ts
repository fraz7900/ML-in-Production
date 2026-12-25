// T-053 K3a: what staff see of reports. All reading for the staff command is here and in report.ts. Each answer writes its log
// line and reads in one transaction, and gives what it read only after the COMMIT is confirmed: no line, no text. Every answer
// is parsed by a strict shape, so a column that a query picks up by mistake refuses the whole answer. Nothing is told of a
// report about the reader but how many are open.
import type { Pool, PoolClient } from "pg";
import { z } from "zod";

import { transactWithin } from "../budget.js";
import { one } from "../db.js";
import { HttpError } from "../http.js";
import { writeStaffLog } from "./store.js";

export const PAGE_SIZE = 10;
const READ_BUDGET_MS = 2_000;
const URGENT = ["minor_safety", "threats_or_violence", "self_harm"];

// `account`: the reader's own Yaarian account (STAFF_ACCOUNT). Without it, nothing is hidden or asked about.
export interface Reader { staff: string; account?: string }

export const count = z.int().nonnegative();
export const reason = z.string().nullable();
export const until = z.date().nullable();
const ReportList = z.strictObject({
  page: count, lines: count, reports: count, aboutYou: count,
  list: z.array(z.strictObject({ reportId: z.string(), category: z.string(), context: z.string(), at: z.date(),
    urgent: z.boolean(), opened: z.boolean(), preserved: z.boolean(), count })),
});
const InForce = z.strictObject({
  page: count, total: count,
  list: z.array(z.strictObject({ accountId: z.string(), handle: z.string(), status: z.string(), until, reason: z.string(),
    own: z.boolean(), deletedByPerson: z.boolean(), reports: count.nullable(), reporterBlocked: z.boolean().nullable() })),
});
export type ReportList = z.infer<typeof ReportList>;
export type InForce = z.infer<typeof InForce>;

export type Shown<T> = { answer: "shown"; view: T } | { answer: "busy" | "not_shown" };

// Fixed words only: a database error carries rows.
export async function logged<T>(pool: Pool, work: (db: PoolClient) => Promise<T>):
  Promise<T | { answer: "busy" | "not_shown" }> {
  try {
    return await transactWithin(pool, READ_BUDGET_MS, work);
  } catch (error) {
    return { answer: error instanceof HttpError && error.status === 503 ? "busy" : "not_shown" };
  }
}

// One person is all accounts of one phone.
export const PERSON = (a: string) => `COALESCE(${a}.line_id::text, ${a}.id)`;
export async function lineOf(db: PoolClient, id: string): Promise<string[]> {
  return (await db.query<{ id: string }>(
    "SELECT b.id FROM accounts a JOIN accounts b ON b.id = a.id OR b.line_id = a.line_id WHERE a.id = $1", [id])).rows
    .map((row) => row.id);
}

// Either way round, between an account of $1 and one of $2.
export const between = (a: string, b: string) =>
  `((${a} = ANY($1) AND ${b} = ANY($2)) OR (${a} = ANY($2) AND ${b} = ANY($1)))`;

// An account that is set and not there would leave the protection off without a word.
export async function ownIds(db: PoolClient, { account }: Reader): Promise<string[]> {
  if (account === undefined) return [];
  const ids = await lineOf(db, account);
  if (ids.length === 0) throw new Error("staff_account_unknown");
  return ids;
}

export async function checkReader(pool: Pool, account: string): Promise<boolean> {
  return (await pool.query("SELECT 1 FROM accounts WHERE id = $1", [account])).rowCount === 1;
}

const OPEN = `WITH open AS (
  SELECT r.id, r.category, r.context, r.created_at, r.opened_at, r.preserved, r.category = ANY($2) AS urgent,
    ${PERSON("a")} AS by_person, ${PERSON("b")} AS about_person
  FROM reports r JOIN accounts a ON a.id = r.reporter JOIN accounts b ON b.id = r.target
  WHERE r.closed_at IS NULL AND r.target <> ALL($1))`;

export function listReports(pool: Pool, reader: Reader, page = 0): Promise<Shown<ReportList>> {
  return logged(pool, async (db) => {
    const mine = await ownIds(db, reader);
    await writeStaffLog(db, { staff: reader.staff, action: "list" });
    // A line stands for one person's reports about one other: the most urgent of them, then the oldest.
    const list = (await db.query(`${OPEN}, lines AS (
        SELECT DISTINCT ON (by_person, about_person) *, count(*) OVER (PARTITION BY by_person, about_person)::int AS count
        FROM open ORDER BY by_person, about_person, urgent DESC, created_at, id)
      SELECT id AS "reportId", category, context, created_at AS at, urgent, opened_at IS NOT NULL AS opened, preserved, count
      FROM lines ORDER BY urgent DESC, created_at, id LIMIT $3 OFFSET $4`,
    [mine, URGENT, PAGE_SIZE, page * PAGE_SIZE])).rows;
    const totals = await one(db, `${OPEN} SELECT count(*)::int AS reports,
        count(DISTINCT (by_person, about_person))::int AS lines,
        (SELECT count(*)::int FROM reports WHERE closed_at IS NULL AND target = ANY($1)) AS "aboutYou"
      FROM open`, [mine, URGENT]);
    return { answer: "shown" as const, view: ReportList.parse({ page, ...totals, list }) };
  });
}

// Every suspension and ban, so that a lift is possible when the report is gone.
export function inForce(pool: Pool, reader: Reader, page = 0): Promise<Shown<InForce>> {
  return logged(pool, async (db) => {
    const mine = await ownIds(db, reader);
    await writeStaffLog(db, { staff: reader.staff, action: "list" });
    const barred = "FROM accounts x WHERE x.status IN ('suspended', 'banned')";
    const about = `FROM reports r JOIN accounts b ON b.id = r.target WHERE ${PERSON("b")} = ${PERSON("x")}`;
    const list = (await db.query(`SELECT x.id AS "accountId", x.handle, x.status, x.suspended_until AS until,
        COALESCE(x.status_reason, 'rules') AS reason, x.id = ANY($1) AS own,
        EXISTS (SELECT 1 FROM account_erasures e WHERE e.account_id = x.id) AS "deletedByPerson",
        CASE WHEN x.id <> ALL($1) THEN (SELECT count(*)::int ${about}) END AS reports,
        CASE WHEN x.id <> ALL($1) THEN EXISTS (SELECT 1 ${about} AND EXISTS (SELECT 1 FROM blocks k
          JOIN accounts p ON p.id = k.blocker JOIN accounts q ON q.id = k.target
          WHERE ${PERSON("p")} = (SELECT ${PERSON("a")} FROM accounts a WHERE a.id = r.reporter)
          AND ${PERSON("q")} = ${PERSON("x")})) END AS "reporterBlocked"
      ${barred} ORDER BY lower(x.handle) LIMIT $2 OFFSET $3`, [mine, PAGE_SIZE, page * PAGE_SIZE])).rows;
    const total = await one(db, `SELECT count(*)::int AS total ${barred}`);
    return { answer: "shown" as const, view: InForce.parse({ page, ...total, list }) };
  });
}
