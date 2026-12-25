// T-053 K3a: one report, as staff see it. The rules of read.ts hold: the log line first, a strict shape, and a report about
// the reader is never read.
import type { Pool, PoolClient } from "pg";
import { z } from "zod";

import { one } from "../db.js";
import { between, count, lineOf, logged, ownIds, PERSON, reason, until, type Reader, type Shown } from "./read.js";
import { openReport, writeStaffLog } from "./store.js";

const ReportView = z.strictObject({
  reportId: z.string(), category: z.string(), context: z.string(), at: z.date(), preserved: z.boolean(),
  openedBefore: z.boolean(), result: z.strictObject({ outcome: z.string(), by: z.string(), at: z.date() }).nullable(),
  youKnowThem: z.boolean(),
  words: z.string().nullable(), message: z.strictObject({ text: z.string(), sentAt: z.date() }).nullable(),
  call: z.strictObject({ kind: z.string(), at: z.date(), answered: z.boolean(), by: z.enum(["reporter", "reported"]) }).nullable(),
  friendsSince: z.date().nullable(), reporterBlocked: z.boolean(),
  reported: z.strictObject({ accountId: z.string(), handle: z.string(), interests: z.array(z.string()),
    languages: z.array(z.string()), createdAt: z.date().nullable(), status: z.string(), until, reason,
    newerAccount: z.boolean(), deletedByPerson: z.boolean() }),
  earlier: z.strictObject({ people: count,
    categories: z.array(z.strictObject({ category: z.string(), reports: count, people: count })) }),
  decisions: z.array(z.strictObject({ at: z.date(), action: z.string(), reason, until })),
  reporter: z.strictObject({ handle: z.string(), reports: count, people: count, noBreach: count, falseReports: count }),
});
export type ReportView = z.infer<typeof ReportView>;

interface Found {
  id: string; reporter: string; target: string; category: string; context: string; at: Date; preserved: boolean;
  words: string | null; evidence: string | null; sentAt: Date | null; callId: string | null; outcome: string | null;
  closedBy: string; closedAt: Date;
}

async function viewOf(db: PoolClient, found: Found, mine: string[]) {
  const [by, about] = [await lineOf(db, found.reporter), await lineOf(db, found.target)];
  const call = found.callId === null ? null : await one<{ kind: string; at: Date; answered: boolean; caller: string }>(db,
    `SELECT kind, COALESCE(accepted_at, created_at) AS at, accepted_at IS NOT NULL AS answered, caller
     FROM calls WHERE id = $1`, [found.callId]);
  const friendship = await one<{ since: Date }>(db,
    `SELECT since FROM friendships WHERE removed_at IS NULL AND ${between("account_a", "account_b")}`, [by, about]);
  const blocked = await one(db, "SELECT 1 FROM blocks WHERE blocker = ANY($1) AND target = ANY($2)", [by, about]);
  const profile = (await one(db, `SELECT handle, interests, languages, created_at AS "createdAt",
    EXISTS (SELECT 1 FROM account_erasures WHERE account_id = $1) AS "deletedByPerson" FROM accounts WHERE id = $1`,
  [found.target]))!;
  // The status is that of the living account of the phone, which a decision would meet.
  const living = (await one<{ id: string; status: string; until: Date | null; reason: string | null }>(db,
    `SELECT id, status, suspended_until AS until,
       CASE WHEN status IN ('suspended', 'banned') THEN COALESCE(status_reason, 'rules') END AS reason
     FROM accounts WHERE id = ANY($1) ORDER BY status <> 'closed' DESC, (id = $2) DESC LIMIT 1`, [about, found.target]))!;
  const others = `FROM reports r JOIN accounts a ON a.id = r.reporter WHERE r.target = ANY($1) AND r.id <> $2`;
  return {
    words: found.words,
    message: found.evidence === null ? null : { text: found.evidence, sentAt: found.sentAt },
    call: call && { kind: call.kind, at: call.at, answered: call.answered,
      by: by.includes(call.caller) ? "reporter" : "reported" },
    friendsSince: friendship?.since ?? null,
    reporterBlocked: Boolean(blocked),
    reported: { ...profile, accountId: found.target, status: living.status, until: living.until, reason: living.reason,
      newerAccount: living.id !== found.target && living.status !== "closed" },
    earlier: {
      ...await one(db, `SELECT count(DISTINCT ${PERSON("a")})::int AS people ${others}`, [about, found.id]),
      categories: (await db.query(`SELECT r.category, count(*)::int AS reports,
        count(DISTINCT ${PERSON("a")})::int AS people ${others} GROUP BY r.category ORDER BY r.category`,
      [about, found.id])).rows,
    },
    decisions: (await db.query(`SELECT at, action, reason, suspended_until AS until FROM staff_log
      WHERE account_id = ANY($1) AND action IN ('suspend', 'ban', 'lift', 'close_account') ORDER BY n`, [about])).rows,
    // Reports about the reader are not counted here either.
    reporter: await one(db, `SELECT (SELECT handle FROM accounts WHERE id = $3) AS handle, count(*)::int AS reports,
        count(DISTINCT ${PERSON("b")})::int AS people, count(*) FILTER (WHERE r.outcome = 'no_breach')::int AS "noBreach",
        count(*) FILTER (WHERE r.outcome = 'false_report')::int AS "falseReports"
      FROM reports r JOIN accounts b ON b.id = r.target WHERE r.reporter = ANY($1) AND r.target <> ALL($2)`,
    [by, mine, found.reporter]),
  };
}

type ReadAnswer = Shown<ReportView> | { answer: "not_found" | "about_you" | "you_know_them" };

// `confirmed`: the reader has said yes to the question after `you_know_them`.
export function readReport(pool: Pool, reader: Reader, id: string, { confirmed = false } = {}): Promise<ReadAnswer> {
  return logged<ReadAnswer>(pool, async (db) => {
    const mine = await ownIds(db, reader);
    const select = () => one<Found & { openedBefore: boolean }>(db, `SELECT id, reporter, target, category,
      context, created_at AS at, preserved, text AS words, evidence_text AS evidence, evidence_sent_at AS "sentAt",
      call_id AS "callId", outcome, closed_by AS "closedBy", closed_at AS "closedAt", opened_at IS NOT NULL AS "openedBefore"
      FROM reports WHERE id = $1`, [id]);
    const seen = await select();
    if (!seen) return { answer: "not_found" };
    if (mine.includes(seen.target)) return { answer: "about_you" };
    // Known: a report by the reader, or one of the two is a friend of theirs, now or earlier, or blocked either way.
    const them = [...await lineOf(db, seen.reporter), ...await lineOf(db, seen.target)];
    const youKnowThem = mine.includes(seen.reporter) || Boolean(mine.length && await one(db,
      `SELECT 1 FROM friendships WHERE ${between("account_a", "account_b")}
       UNION ALL SELECT 1 FROM blocks WHERE ${between("blocker", "target")} LIMIT 1`, [mine, them]));
    if (youKnowThem && !confirmed) return { answer: "you_know_them" };
    if (await openReport(db, reader.staff, id) === "not_found") return { answer: "not_found" };
    // Read again under the report's lock.
    const found = (await select())!;
    const result = found.outcome === null ? null : { outcome: found.outcome, by: found.closedBy, at: found.closedAt };
    return { answer: "shown", view: ReportView.parse({ reportId: id, category: found.category, context: found.context,
      at: found.at, preserved: found.preserved, openedBefore: seen.openedBefore, result, youKnowThem,
      ...await viewOf(db, found, mine) }) };
  });
}

// The reader said no to the question.
export function declineReport(pool: Pool, reader: Reader, id: string): Promise<{ answer: "noted" | "busy" | "not_shown" }> {
  return logged<{ answer: "noted" }>(pool, async (db) => {
    await writeStaffLog(db, { staff: reader.staff, action: "refused", reportId: id });
    return { answer: "noted" };
  });
}
