// T-053 K3a: one report, as staff see it. The rules of read.ts hold: the log line first, a strict shape, and a report about
// the reader is never read.
import type { Pool, PoolClient } from "pg";
import { z } from "zod";

import { one } from "../db.js";
import { between, count, Friendship, friendshipOf, lineOf, logged, ownIds, PERSON, reason, standing, theirs, until, wrap,
  type Reader, type Shown } from "./read.js";
import { openReport, writeStaffLog } from "./store.js";

const ReportView = z.strictObject({
  reportId: z.string(), category: z.string(), context: z.string(), at: z.date(), preserved: z.boolean(),
  openedBefore: z.boolean(),
  result: z.strictObject({ outcome: z.string(), by: z.string(), at: z.date(), note: theirs.nullable() }).nullable(),
  youKnowThem: z.boolean(),
  words: theirs.nullable(), message: z.strictObject({ text: theirs, sentAt: z.date() }).nullable(),
  // "not_stored": the report names a call of which nothing is stored any more.
  call: z.union([z.literal("not_stored"), z.strictObject({ kind: z.string(), at: z.date(), answered: z.boolean(),
    by: z.enum(["reporter", "reported"]) })]).nullable(),
  friendship: Friendship.nullable(), reporterBlocked: z.boolean(),
  // The bio as it was when a report from a profile was sent (migration 040); `reported.bio` is the present one, and null
  // also where it is not shown (no account, or the person deleted it).
  keptBio: theirs.nullable(),
  reported: z.strictObject({ bio: theirs.nullable(), accountId: z.string(), handle: theirs.nullable(), interests: z.array(theirs),
    languages: z.array(theirs),createdAt: z.date().nullable(), status: z.string(), until, reason,
    newerAccount: z.boolean(), deletedByPerson: z.boolean(), closedByStaff: z.literal(true).optional() }),
  // The other reports about the reported person that are still kept.
  others: z.strictObject({ reports: count, otherPeople: count, byThisReporter: count, noBreach: count, falseReports: count,
    categories: z.array(z.strictObject({ category: z.string(), reports: count, people: count })) }),
  decisions: z.array(z.strictObject({ at: z.date(), action: z.string(), reason, until })),
  reporter: z.strictObject({ handle: theirs.nullable(), reports: count, people: count, noBreach: count,
    falseReports: count }),
  // Other open reports by the same reporter line about the same reported line, so every report of a flood line can be opened.
  samePair: z.array(z.string()),
});
export type ReportView = z.infer<typeof ReportView>;

interface Found {
  id: string; reporter: string; target: string; category: string; context: string; at: Date; preserved: boolean;
  words: string | null; evidence: string | null; sentAt: Date | null; callId: string | null; outcome: string | null;
  closedBy: string; closedAt: Date; note: string | null; keptBio: string | null;
  callKind: string | null; callAt: Date | null; callAnswered: boolean | null; callCaller: string | null;
}

async function viewOf(db: PoolClient, found: Found, mine: string[]) {
  const [by, about] = [await lineOf(db, found.reporter), await lineOf(db, found.target)];
  // The status is that of the living account of the phone, which a decision would meet.
  const [sender, person] = [await standing(db, found.reporter), await standing(db, found.target)];
  // The one with the living accounts first, then the one that is not over (read.ts friendshipOf).
  const friendship = await friendshipOf(db, by, about, [sender.id, person.id]);
  const blocked = await one(db, "SELECT 1 FROM blocks WHERE blocker = ANY($1) AND target = ANY($2)", [by, about]);
  const profile = (await one<{ interests: string[]; languages: string[]; createdAt: Date | null }>(db,
    `SELECT interests, languages, created_at AS "createdAt" FROM accounts WHERE id = $1`, [found.target]))!;
  // Bio, status and deletion all come from the single standing() statement (F-T-055-181).
  const bio = person.bio;
  const others = `FROM reports r JOIN accounts a ON a.id = r.reporter WHERE r.target = ANY($1) AND r.id <> $2`;
  return {
    words: wrap(found.words),
    message: found.evidence === null ? null : { text: wrap(found.evidence), sentAt: found.sentAt },
    call: found.callId === null ? null : found.callCaller === null ? "not_stored" : { kind: found.callKind!, at: found.callAt!,
      answered: found.callAnswered!, by: by.includes(found.callCaller) ? "reporter" : "reported" },
    friendship: friendship ?? null,
    reporterBlocked: Boolean(blocked),
    keptBio: wrap(found.keptBio),
    reported: { bio: wrap(bio || null), createdAt: profile.createdAt, interests: profile.interests.map(wrap), languages: profile.languages.map(wrap),
      accountId: found.target, handle: wrap(person.handle), status: person.status, until: person.until,
      reason: person.reason, newerAccount: person.id !== found.target && person.status !== "closed",
      deletedByPerson: person.deletedByPerson, ...person.closedByStaff && { closedByStaff: true } },
    others: {
      ...await one(db, `SELECT count(*)::int AS reports,
          count(DISTINCT ${PERSON("a")}) FILTER (WHERE a.id <> ALL($3))::int AS "otherPeople",
          count(*) FILTER (WHERE a.id = ANY($3))::int AS "byThisReporter",
          count(*) FILTER (WHERE r.outcome = 'no_breach')::int AS "noBreach",
          count(*) FILTER (WHERE r.outcome = 'false_report')::int AS "falseReports" ${others}`, [about, found.id, by]),
      categories: (await db.query(`SELECT r.category, count(*)::int AS reports,
        count(DISTINCT ${PERSON("a")})::int AS people ${others} GROUP BY r.category ORDER BY r.category`,
      [about, found.id])).rows,
    },
    decisions: (await db.query(`SELECT at, action, reason, suspended_until AS until FROM staff_log
      WHERE account_id = ANY($1) AND action IN ('suspend', 'ban', 'lift', 'close_account', 'empty_bio') ORDER BY n`, [about])).rows,
    // Reports about the reader are not counted here either.
    reporter: { handle: wrap(sender.handle), ...await one(db, `SELECT count(*)::int AS reports,
        count(DISTINCT ${PERSON("b")})::int AS people, count(*) FILTER (WHERE r.outcome = 'no_breach')::int AS "noBreach",
        count(*) FILTER (WHERE r.outcome = 'false_report')::int AS "falseReports"
      FROM reports r JOIN accounts b ON b.id = r.target WHERE r.reporter = ANY($1) AND r.target <> ALL($2)`,
    [by, mine]) },
    // All open reports by the same reporter line about the same reported line in time order (T-053 K3e / 556).
    samePair: (await db.query<{ id: string }>(`SELECT id FROM reports
      WHERE closed_at IS NULL AND reporter = ANY($1) AND target = ANY($2)
      ORDER BY created_at, id`, [by, about])).rows.map((row) => row.id),
  };
}

// Whether the reader is asked first: a report by the reader, or about people one of whom the reader knows, as a friend now
// or earlier or as somebody they have blocked. A block against the reader is not asked about: the question would tell of it.
async function raisesQuestion(db: PoolClient, mine: string[], seen: { reporter: string; target: string }): Promise<boolean> {
  if (mine.includes(seen.reporter)) return true;
  if (mine.length === 0) return false;
  const them = [...await lineOf(db, seen.reporter), ...await lineOf(db, seen.target)];
  return Boolean(await one(db, `SELECT 1 FROM friendships WHERE ${between("account_a", "account_b")}
    UNION ALL SELECT 1 FROM blocks WHERE blocker = ANY($1) AND target = ANY($2) LIMIT 1`, [mine, them]));
}

type ReadAnswer = Shown<ReportView> | { answer: "not_found" | "about_you" | "you_know_them" };

// `confirmed`: the reader has said yes to the question after `you_know_them`.
// `logOpen`: false when re-reading the same open report after a decision by the same reader (T-053 K3d2 / 483).
export function readReport(pool: Pool, reader: Reader, id: string, { confirmed = false, logOpen = true } = {}):
  Promise<ReadAnswer> {
  return logged<ReadAnswer>(pool, async (db) => {
    const mine = await ownIds(db, reader);
    // The four facts of the call come from its row while that is there, else all four from the report's copy. One
    // statement, so that a deletion in between cannot show a mixture.
    const select = () => one<Found & { openedBefore: boolean }>(db, `SELECT r.id, reporter, target, category,
      context, r.created_at AS at, preserved, text AS words, evidence_text AS evidence, evidence_sent_at AS "sentAt",
      call_id AS "callId", note, outcome, closed_by AS "closedBy", closed_at AS "closedAt", opened_at IS NOT NULL AS "openedBefore",
      bio AS "keptBio",
      CASE WHEN c.id IS NULL THEN call_kind ELSE c.kind END AS "callKind",
      CASE WHEN c.id IS NULL THEN call_at ELSE COALESCE(c.accepted_at, c.created_at) END AS "callAt",
      CASE WHEN c.id IS NULL THEN call_answered ELSE c.accepted_at IS NOT NULL END AS "callAnswered",
      CASE WHEN c.id IS NULL THEN call_caller ELSE c.caller END AS "callCaller"
      FROM reports r LEFT JOIN calls c ON c.id = r.call_id WHERE r.id = $1`, [id]);
    const seen = await select();
    if (!seen) return { answer: "not_found" };
    if (mine.includes(seen.target)) return { answer: "about_you" };
    const youKnowThem = await raisesQuestion(db, mine, seen);
    if (youKnowThem && !confirmed) return { answer: "you_know_them" };
    if (logOpen && await openReport(db, reader.staff, id) === "not_found") return { answer: "not_found" };
    // Read again under the report's lock.
    const found = (await select())!;
    const result = found.outcome === null ? null
      : { outcome: found.outcome, by: found.closedBy, at: found.closedAt, note: wrap(found.note) };
    return { answer: "shown", view: ReportView.parse({ reportId: id, category: found.category, context: found.context,
      at: found.at, preserved: found.preserved, openedBefore: seen.openedBefore, result, youKnowThem,
      ...await viewOf(db, found, mine) }) };
  });
}

type DeclineAnswer = { answer: "noted" | "not_found" | "about_you" | "not_asked" | "busy" | "not_shown" | "reader_gone" };

// Live open reports of the same pair in time order, without writing a log line (F-T-053-556).
export function livePairOf(pool: Pool, reader: Reader, id: string): Promise<Shown<string[]>> {
  return logged(pool, async (db) => {
    const mine = await ownIds(db, reader);
    const seen = await one<{ reporter: string; target: string }>(db,
      "SELECT reporter, target FROM reports WHERE id = $1", [id]);
    if (!seen || mine.includes(seen.target)) return { answer: "shown" as const, view: [] };
    const [by, about] = [await lineOf(db, seen.reporter), await lineOf(db, seen.target)];
    const ids = (await db.query<{ id: string }>(`SELECT id FROM reports
      WHERE closed_at IS NULL AND reporter = ANY($1) AND target = ANY($2)
      ORDER BY created_at, id`, [by, about])).rows.map((row) => row.id);
    return { answer: "shown" as const, view: ids };
  });
}

// The reader said no to the question. A line is written only for a report that is there and raises it: the log cannot be
// changed, and nothing is written for what did not happen.
export function declineReport(pool: Pool, reader: Reader, id: string): Promise<DeclineAnswer> {
  return logged<DeclineAnswer>(pool, async (db) => {
    const mine = await ownIds(db, reader);
    const seen = await one<{ reporter: string; target: string }>(db, "SELECT reporter, target FROM reports WHERE id = $1", [id]);
    if (!seen) return { answer: "not_found" };
    if (mine.includes(seen.target)) return { answer: "about_you" };
    if (!await raisesQuestion(db, mine, seen)) return { answer: "not_asked" };
    await writeStaffLog(db, { staff: reader.staff, action: "refused", reportId: id });
    return { answer: "noted" };
  });
}
