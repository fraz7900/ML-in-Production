import { z } from "zod";
import { SESSION_TTL_SECONDS } from "../auth/replace.js";
import { transactWithin } from "../budget.js";
import { one } from "../db.js";
import { HttpError } from "../http.js";
import { writeStaffLog } from "./store.js";
import { plant } from "../plant.js";
export const PAGE_SIZE = 10;
const READ_BUDGET_MS = 2_000;
const URGENT = ["minor_safety", "threats_or_violence", "self_harm"];
export const count = z.int().nonnegative();
export const reason = z.string().nullable();
export const until = z.date().nullable();
// A text of a person (clean-text.ts `Theirs`): only `framed` prints it.
export const theirs = z.strictObject({ unframed: z.string() });
export const wrap = (text) => text === null ? null : { unframed: text };
const ReportList = z.strictObject({
    page: count, lines: count, reports: count,
    // Reports about the reader: their number, and until when the longest of them is kept.
    aboutYou: z.strictObject({ reports: count, keptUntil: until }),
    // Of the reports of one line: how many there are, how many nobody has opened, and whether any is preserved.
    list: z.array(z.strictObject({ reportId: z.string(), category: z.string(), context: z.string(), at: z.date(),
        urgent: z.boolean(), unopened: count, preserved: z.boolean(), count })),
});
const InForce = z.strictObject({
    page: count, total: count,
    list: z.array(z.strictObject({ accountId: z.string(), handle: theirs.nullable(), status: z.string(), until, reason,
        own: z.boolean(), deletedByPerson: z.boolean(), reports: count.nullable(), reporterBlocked: z.boolean().nullable() })),
});
// Fixed words only: a database error carries rows.
export async function logged(pool, work) {
    try {
        return await transactWithin(pool, READ_BUDGET_MS, work);
    }
    catch (error) {
        if (error instanceof Error && error.message === "staff_account_unknown")
            return { answer: "reader_gone" };
        return { answer: error instanceof HttpError && error.status === 503 ? "busy" : "not_shown" };
    }
}
// One person is all accounts of one phone.
export const PERSON = (a) => `COALESCE(${a}.line_id::text, ${a}.id)`;
export async function lineOf(db, id) {
    // Two halves, so that each uses an index.
    return (await db.query(`SELECT id FROM accounts WHERE id = $1
    UNION SELECT b.id FROM accounts a JOIN accounts b ON b.line_id = a.line_id WHERE a.id = $1`, [id])).rows
        .map((row) => row.id);
}
const CLOSED_BY_STAFF = `a.status = 'closed' AND EXISTS (SELECT 1 FROM staff_log l
  WHERE l.account_id = a.id AND l.action = 'close_account')`;
export async function standing(db, id) {
    return (await one(db, `SELECT a.id, CASE WHEN a.status <> 'closed' THEN a.handle END AS handle, a.status,
      a.suspended_until AS until,
      CASE WHEN a.status IN ('suspended', 'banned') THEN COALESCE(a.status_reason, 'rules') END AS reason,
      EXISTS (SELECT 1 FROM account_erasures e WHERE e.account_id = a.id) AS "deletedByPerson",
      ${CLOSED_BY_STAFF} AS "closedByStaff",
      CASE WHEN a.status <> 'closed' AND NOT EXISTS (SELECT 1 FROM account_erasures e WHERE e.account_id = a.id)
        THEN a.bio ELSE '' END AS bio,
      CASE WHEN a.status IN ('suspended', 'banned') THEN (SELECT l.n::text FROM staff_log l
        WHERE l.account_id = a.id AND l.action IN ('suspend', 'ban') ORDER BY l.n DESC LIMIT 1) END AS "barLogN"
    FROM accounts a WHERE a.id = ANY($1) ORDER BY a.status <> 'closed' DESC, a.lock_seq DESC LIMIT 1`, [await lineOf(db, id)]));
}
export const Friendship = z.strictObject({
    since: z.date(), until, closed: z.boolean(), hiddenWhileBarred: z.boolean(),
});
// One function for the friendship between two lines: present only when removed_at is NULL and neither account is closed or
// erased (an account deleted while suspended or banned keeps its status and has a row in account_erasures, with asked_at).
export async function friendshipOf(db, by, about, livingIds) {
    const row = await one(db, `SELECT f.since, f.removed_at AS "removedAt",
      LEAST(
        CASE WHEN a.status = 'closed' THEN a.closed_at END, ea.asked_at,
        CASE WHEN b.status = 'closed' THEN b.closed_at END, eb.asked_at
      ) AS "closedAt",
      (a.status <> 'active' OR b.status <> 'active') AS "hiddenWhileBarred"
    FROM friendships f
    JOIN accounts a ON a.id = f.account_a LEFT JOIN account_erasures ea ON ea.account_id = a.id
    JOIN accounts b ON b.id = f.account_b LEFT JOIN account_erasures eb ON eb.account_id = b.id
    WHERE ${between("f.account_a", "f.account_b")}
    ORDER BY (f.account_a = ANY($3))::int + (f.account_b = ANY($3))::int DESC,
      COALESCE(f.removed_at, LEAST(
        CASE WHEN a.status = 'closed' THEN a.closed_at END, ea.asked_at,
        CASE WHEN b.status = 'closed' THEN b.closed_at END, eb.asked_at
      )) DESC NULLS FIRST, f.since DESC
    LIMIT 1`, [by, about, livingIds]);
    if (!row)
        return null;
    if (row.removedAt)
        return { since: row.since, until: row.removedAt, closed: false, hiddenWhileBarred: false };
    if (row.closedAt)
        return { since: row.since, until: row.closedAt, closed: true, hiddenWhileBarred: false };
    return { since: row.since, until: null, closed: false, hiddenWhileBarred: row.hiddenWhileBarred };
}
// Either way round, between an account of $1 and one of $2.
export const between = (a, b) => `((${a} = ANY($1) AND ${b} = ANY($2)) OR (${a} = ANY($2) AND ${b} = ANY($1)))`;
// An account that is set and not there would leave the protection off without a word.
export async function ownIds(db, { account }) {
    if (account === undefined)
        return [];
    if (await readerState(db, account) !== "ok")
        throw new Error("staff_account_unknown");
    return lineOf(db, account);
}
// `account_gone`: there is no living account on its phone, so a reader who registered anew would not be hidden.
export async function checkReader(db, account) {
    return readerState(db, account);
}
async function readerState(db, account) {
    const found = await one(db, `SELECT EXISTS (SELECT 1 FROM accounts b
      WHERE (b.id = a.id OR b.line_id = a.line_id) AND b.status <> 'closed') AS living FROM accounts a WHERE a.id = $1`, [account]);
    return !found ? "no_account" : found.living ? "ok" : "account_gone";
}
const OPEN = `WITH open AS (
  SELECT r.id, r.category, r.context, r.created_at, r.opened_at, r.preserved, r.category = ANY($2) AS urgent,
    ${PERSON("a")} AS by_person, ${PERSON("b")} AS about_person
  FROM reports r JOIN accounts a ON a.id = r.reporter JOIN accounts b ON b.id = r.target
  WHERE r.closed_at IS NULL AND r.target <> ALL($1))`;
export function listReports(pool, reader, page = 0) {
    return logged(pool, async (db) => {
        const mine = await ownIds(db, reader);
        await writeStaffLog(db, { staff: reader.staff, action: "list" });
        // One statement snapshot for list, totals and aboutYou (T-053 K3f / 574).
        const row = (await one(db, `${OPEN}, lines AS (
        SELECT DISTINCT ON (by_person, about_person) *, count(*) OVER pair::int AS count,
          count(*) FILTER (WHERE opened_at IS NULL) OVER pair::int AS unopened, bool_or(preserved) OVER pair AS any_preserved
        FROM open WINDOW pair AS (PARTITION BY by_person, about_person)
        ORDER BY by_person, about_person, urgent DESC, created_at, id),
      paged AS (
        SELECT id AS "reportId", category, context, created_at AS at, urgent, unopened, any_preserved AS preserved, count
        FROM lines ORDER BY urgent DESC, created_at, id LIMIT $3 OFFSET $4)
      SELECT
        (SELECT count(*)::int FROM open) AS reports,
        (SELECT count(DISTINCT (by_person, about_person))::int FROM open) AS lines,
        (SELECT count(*)::int FROM reports WHERE closed_at IS NULL AND target = ANY($1)) AS "aboutReports",
        (SELECT max(retain_until) FROM reports WHERE closed_at IS NULL AND target = ANY($1)) AS "keptUntil",
        COALESCE((SELECT json_agg(p) FROM paged p), '[]'::json) AS list`, [mine, URGENT, PAGE_SIZE, page * PAGE_SIZE]));
        const list = row.list.map((item) => ({ ...item, at: new Date(item.at) }));
        return { answer: "shown", view: ReportList.parse({
                page, reports: row.reports, lines: row.lines,
                aboutYou: { reports: row.aboutReports, keptUntil: row.keptUntil }, list,
            }) };
    });
}
const Now = z.union([
    z.strictObject({ status: z.string() }),
    z.strictObject({ preserved: z.boolean(), closed: z.boolean() }),
    z.strictObject({ bioEmpty: z.boolean() }),
    z.strictObject({ gone: z.literal(true) }),
]);
const AccountNow = z.union([
    z.strictObject({ status: z.string(), reason: reason.optional(), until: until.optional() }),
    z.strictObject({ gone: z.literal(true) }),
]);
// What is true now, for after a decision whose outcome is not known or changed: of a person by any account, or of a report.
// Writes no log line (T-053 K3d2 / 483): nothing is shown that the reader did not already have on screen.
export function stateNow(pool, reader, about) {
    return logged(pool, async (db) => {
        await ownIds(db, reader);
        const found = "accountId" in about ? await standing(db, about.accountId).then((s) => ({ status: s.status }))
            : "bioOf" in about ? await one(db, "SELECT bio = '' AS \"bioEmpty\" FROM accounts WHERE id = $1", [(await standing(db, about.bioOf)).id])
                : await one(db, "SELECT preserved, closed_at IS NOT NULL AS closed FROM reports WHERE id = $1", [about.reportId]);
        return { answer: "shown", view: Now.parse(found ?? { gone: true }) };
    });
}
// Account standing with reason and end for the changed/unsure notice (F-T-053-548).
export function accountStateNow(pool, reader, accountId) {
    return logged(pool, async (db) => {
        await ownIds(db, reader);
        const s = await standing(db, accountId);
        return { answer: "shown", view: AccountNow.parse(s ? { status: s.status, reason: s.reason, until: s.until } : { gone: true }) };
    });
}
// The kept reports about a person, and whether one of those who sent them has blocked the person. With no report left that
// is not known, and it is not said to be no.
async function reportsAbout(db, about) {
    return one(db, `WITH sent AS (SELECT reporter FROM reports WHERE target = ANY($1)),
    senders AS (SELECT reporter AS id FROM sent
      UNION SELECT p.id FROM sent JOIN accounts a ON a.id = sent.reporter JOIN accounts p ON p.line_id = a.line_id)
    SELECT (SELECT count(*)::int FROM sent) AS reports,
      CASE WHEN EXISTS (SELECT 1 FROM sent) THEN EXISTS (SELECT 1 FROM blocks
        WHERE blocker IN (SELECT id FROM senders) AND target = ANY($1)) END AS "reporterBlocked"`, [about]);
}
export function readAccountConfirm(pool, reader, accountId) {
    return logged(pool, async (db) => {
        await ownIds(db, reader);
        const person = await standing(db, accountId);
        const extra = await reportsAbout(db, await lineOf(db, person.id));
        return { answer: "shown", view: {
                accountId: person.id, handle: wrap(person.handle), status: person.status, until: person.until, reason: person.reason,
                deletedByPerson: person.deletedByPerson, newerAccount: person.id !== accountId && person.status !== "closed",
                reporterBlocked: extra?.reporterBlocked ?? null, barLogN: person.barLogN, bio: person.bio,
            } };
    });
}
export function readReportConfirm(pool, reader, reportId) {
    return logged(pool, async (db) => {
        await ownIds(db, reader);
        const row = await one(db, "SELECT preserved, closed_at IS NOT NULL AS closed FROM reports WHERE id = $1", [reportId]);
        return row ? { answer: "shown", view: row } : { answer: "not_found" };
    });
}
// Exact handle lookup for "Somebody lost their phone" (no search, no list of similar names; T-053 K3c2).
// Parsed by a strict shape, handle wrapped as Theirs, and writes a list log line unless log: false (F-T-053-677, 684).
const FoundByHandle = z.strictObject({
    accountId: z.string(), handle: theirs, status: z.string(), createdAt: until, closedAt: until,
    lastSignIn: until, own: z.boolean(), newerStatus: z.string().nullable(), hasNewerClosed: z.boolean(),
    deletedByPerson: z.boolean(), closedByStaff: z.boolean(),
});
export function findByHandle(pool, reader, handle, { log = true } = {}) {
    return logged(pool, async (db) => {
        const mine = await ownIds(db, reader);
        if (log)
            await writeStaffLog(db, { staff: reader.staff, action: "list" });
        const row = await one(db, `SELECT a.id AS "accountId", a.handle, a.status, a.created_at AS "createdAt", a.closed_at AS "closedAt",
        (SELECT max(s.expires_at) - make_interval(secs => $2) FROM sessions s WHERE s.account_id = a.id) AS "lastSignIn",
        CASE WHEN a.line_id IS NOT NULL THEN (SELECT b.status FROM accounts b
          WHERE b.line_id = a.line_id AND b.status <> 'closed' ORDER BY b.lock_seq DESC LIMIT 1) END AS "newerStatus",
        EXISTS (SELECT 1 FROM accounts b WHERE a.status = 'closed' AND b.line_id = a.line_id
          AND b.status = 'closed' AND b.lock_seq > a.lock_seq) AS "hasNewerClosed",
        EXISTS (SELECT 1 FROM account_erasures e WHERE e.account_id = a.id) AS "deletedByPerson",
        ${CLOSED_BY_STAFF} AS "closedByStaff"
      FROM accounts a WHERE lower(a.handle) = lower($1)
      ORDER BY a.status <> 'closed' DESC, a.lock_seq DESC LIMIT 1`, [handle, SESSION_TTL_SECONDS]);
        if (!row)
            return { answer: "not_found" };
        return { answer: "shown", view: FoundByHandle.parse({
                ...row, handle: wrap(row.handle), own: mine.includes(row.accountId),
            }) };
    });
}
// Every suspension and ban, so that a lift is possible when the report is gone.
// One statement snapshot for page rows, standing and total (T-053 K3f / 574).
export function inForce(pool, reader, page = 0) {
    return logged(pool, async (db) => {
        const mine = await ownIds(db, reader);
        await writeStaffLog(db, { staff: reader.staff, action: "list" });
        if (plant("sleep1"))
            await db.query("SELECT pg_sleep(1)");
        if (plant("sleep3"))
            await db.query("SELECT pg_sleep(3)");
        if (plant("quadratic"))
            await db.query(`WITH a AS MATERIALIZED (SELECT id FROM accounts LIMIT 3000)
      SELECT count(*) FROM a x JOIN a y ON x.id < y.id`);
        const HEAVY = "SELECT sum((SELECT count(*) FROM blocks WHERE blocker <> n::text)) FROM generate_series(1, 100) n";
        if (plant("heavySeen"))
            await db.query(HEAVY);
        if (plant("heavyComment"))
            await db.query(`/* a look */ ${HEAVY}`);
        const rows = (await db.query(`WITH barred AS (
        SELECT x.id, x.handle, x.line_id, x.status, x.suspended_until, x.status_reason
        FROM accounts x WHERE x.status IN ('suspended', 'banned')),
      tot AS (SELECT count(*)::int AS total FROM barred),
      chosen AS (
        SELECT * FROM barred ORDER BY lower(handle), id LIMIT $1 OFFSET $2)
      SELECT
        c.id AS "accountId",
        CASE WHEN c.status <> 'closed' THEN c.handle END AS handle,
        c.status,
        c.suspended_until AS until,
        COALESCE(c.status_reason, 'rules') AS reason,
        (c.id = ANY($3)) AS own,
        EXISTS (SELECT 1 FROM account_erasures e WHERE e.account_id = c.id) AS "deletedByPerson",
        CASE WHEN c.id IS NOT NULL AND NOT (c.id = ANY($3)) THEN (
          SELECT count(*)::int FROM reports r JOIN accounts t ON t.id = r.target
          WHERE t.id = c.id OR (c.line_id IS NOT NULL AND t.line_id = c.line_id)
        ) END AS reports,
        CASE WHEN c.id IS NOT NULL AND NOT (c.id = ANY($3)) THEN (
          WITH sent AS (
            SELECT r.reporter FROM reports r JOIN accounts t ON t.id = r.target
            WHERE t.id = c.id OR (c.line_id IS NOT NULL AND t.line_id = c.line_id)),
          senders AS (
            SELECT reporter AS id FROM sent
            UNION SELECT p.id FROM sent JOIN accounts a ON a.id = sent.reporter JOIN accounts p ON p.line_id = a.line_id)
          SELECT CASE WHEN EXISTS (SELECT 1 FROM sent) THEN EXISTS (
            SELECT 1 FROM blocks bl JOIN accounts t ON t.id = bl.target
            WHERE bl.blocker IN (SELECT id FROM senders)
              AND (t.id = c.id OR (c.line_id IS NOT NULL AND t.line_id = c.line_id))) END
        ) END AS "reporterBlocked",
        tot.total
      FROM tot LEFT JOIN chosen c ON true ORDER BY lower(c.handle), c.id`, [PAGE_SIZE, page * PAGE_SIZE, mine])).rows;
        const total = rows[0]?.total ?? 0;
        const list = rows.filter((r) => r.accountId !== null).map((r) => ({
            accountId: r.accountId, handle: wrap(r.handle), status: r.status, until: r.until, reason: r.reason,
            own: r.own, deletedByPerson: r.deletedByPerson, reports: r.reports, reporterBlocked: r.reporterBlocked,
        }));
        return { answer: "shown", view: InForce.parse({ page, total, list }) };
    });
}
