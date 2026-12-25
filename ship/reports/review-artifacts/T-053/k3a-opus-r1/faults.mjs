// Faults of T-053 K3a and K3a2: the tests that should see each, and [file, text, planted text].
const LIST = ["src/staff/read.test.ts", "src/staff/read-shape.test.ts"];
const BOTH = ["src/staff/read.test.ts", "src/staff/read-shape.test.ts", "src/staff/report.test.ts"];
const READ = "staff/read.ts";
const REPORT = "staff/report.ts";
const one = (tests, file, ...edits) => ({ tests, edits: edits.map(([from, to]) => [file, from, to]) });

export const FAULTS = {
  // K3a: the lists.
  "minor-not-urgent": one(LIST, READ, [`["minor_safety", "threats_or_violence", "self_harm"]`, `["threats_or_violence", "self_harm"]`]),
  "threats-not-urgent": one(LIST, READ, [`["minor_safety", "threats_or_violence", "self_harm"]`, `["minor_safety", "self_harm"]`]),
  "newest-first": one(LIST, READ, ["FROM lines ORDER BY urgent DESC, created_at, id", "FROM lines ORDER BY urgent DESC, created_at DESC, id"]),
  "line-opens-newest": one(LIST, READ, ["ORDER BY by_person, about_person, urgent DESC, created_at, id)", "ORDER BY by_person, about_person, urgent DESC, created_at DESC, id)"]),
  "closed-listed": one(LIST, READ, ["WHERE r.closed_at IS NULL AND r.target <> ALL($1))`", "WHERE r.target <> ALL($1))`"]),
  "about-you-closed-too": one(LIST, READ, ["WHERE closed_at IS NULL AND target = ANY($1)", "WHERE target = ANY($1)"]),
  "by-account-not-person": one(LIST, READ, [`\${PERSON("a")} AS by_person, \${PERSON("b")} AS about_person`, "a.id AS by_person, b.id AS about_person"]),
  "opened-always-false": one(LIST, READ, ["opened_at IS NOT NULL AS opened, preserved, count", "false AS opened, preserved, count"]),
  "preserved-always-false": one(LIST, READ, ["opened_at IS NOT NULL AS opened, preserved, count", "opened_at IS NOT NULL AS opened, false AS preserved, count"]),
  "page-off-by-one": one(LIST, READ, ["LIMIT $3 OFFSET $4`,\n    [mine, URGENT, PAGE_SIZE, page * PAGE_SIZE]", "LIMIT $3 OFFSET $4`,\n    [mine, URGENT, PAGE_SIZE, page * PAGE_SIZE + 1]"]),
  "force-active-too": one(LIST, READ, ["x.status IN ('suspended', 'banned')", "x.status <> 'closed'"]),
  "force-second-page": one(LIST, READ, ["[mine, PAGE_SIZE, page * PAGE_SIZE])).rows;\n    const total", "[mine, PAGE_SIZE, 0])).rows;\n    const total"]),
  "force-reports-of-account": one(LIST, READ, [`WHERE \${PERSON("b")} = \${PERSON("x")}\`;`, "WHERE b.id = x.id`;"]),
  "force-block-of-account": one(LIST, READ, [`WHERE \${PERSON("p")} = (SELECT \${PERSON("a")} FROM accounts a WHERE a.id = r.reporter)`, "WHERE p.id = r.reporter"]),
  "force-any-block": one(LIST, READ, [`WHERE \${PERSON("p")} = (SELECT \${PERSON("a")} FROM accounts a WHERE a.id = r.reporter)\n          AND `, "WHERE "]),
  "force-deleted-never": one(LIST, READ, ["EXISTS (SELECT 1 FROM account_erasures e WHERE e.account_id = x.id) AS", "false AS"]),
  "force-no-line": one(LIST, READ, [`await writeStaffLog(db, { staff: reader.staff, action: "list" });\n    const barred`, "const barred"]),
  "force-line-id": one(BOTH, READ, ["own: z.boolean(), deletedByPerson", "own: z.boolean(), line: z.string().nullable(), deletedByPerson"],
    ["x.id = ANY($1) AS own,", "x.id = ANY($1) AS own, x.line_id::text AS line,"]),
  "busy-is-not-shown": one(BOTH, READ, [`error.status === 503 ? "busy" : "not_shown"`, `error.status === 503 ? "not_shown" : "not_shown"`]),
  "error-text-out": one(BOTH, READ, [`return { answer: error instanceof HttpError && error.status === 503 ? "busy" : "not_shown" };`,
    `return { answer: error instanceof HttpError && error.status === 503 ? "busy" : "not_shown", why: String(error) };`]),
  // K3a2: one report.
  "asks-not-own-report": one(BOTH, REPORT, ["mine.includes(seen.reporter) || Boolean(", "Boolean("]),
  "asks-not-blocks": one(BOTH, REPORT, ["UNION ALL SELECT 1 FROM blocks WHERE ${between(\"blocker\", \"target\")} LIMIT 1", "LIMIT 1"]),
  "asks-only-reporter": one(BOTH, REPORT, ["[...await lineOf(db, seen.reporter), ...await lineOf(db, seen.target)]", "await lineOf(db, seen.reporter)"]),
  "asks-one-account-only": one(BOTH, REPORT, ["[...await lineOf(db, seen.reporter), ...await lineOf(db, seen.target)]", "[seen.reporter, seen.target]"]),
  "caller-swapped": one(BOTH, REPORT, [`? "reporter" : "reported"`, `? "reported" : "reporter"`]),
  "always-answered": one(BOTH, REPORT, ["accepted_at IS NOT NULL AS answered", "true AS answered"]),
  "blocked-either-way": one(BOTH, REPORT, ["\"SELECT 1 FROM blocks WHERE blocker = ANY($1) AND target = ANY($2)\"", "`SELECT 1 FROM blocks WHERE ${between(\"blocker\", \"target\")}`"]),
  "removed-friend-too": one(BOTH, REPORT, ["WHERE removed_at IS NULL AND ${between", "WHERE ${between"]),
  "profile-of-living": one(BOTH, REPORT, ["newerAccount: living.id !== found.target && living.status !== \"closed\"", "newerAccount: living.status !== \"closed\""]),
  "newer-never": one(BOTH, REPORT, ["newerAccount: living.id !== found.target && living.status !== \"closed\"", "newerAccount: false"]),
  "earlier-with-this": one(BOTH, REPORT, ["AND r.id <> $2`", "AND $2::text IS NOT NULL`"]),
  "earlier-people-accounts": one(BOTH, REPORT, ["{ people: count,\n    categories", "{ people: count,\n    categories"], ["...await one(db, `SELECT count(DISTINCT ${PERSON(\"a\")})::int AS people", "...await one(db, `SELECT count(*)::int AS people"]),
  "earlier-by-account": one(BOTH, REPORT, ["...await one(db, `SELECT count(DISTINCT ${PERSON(\"a\")})::int AS people", "...await one(db, `SELECT count(DISTINCT a.id)::int AS people"]),
  "reporter-people-accounts": one(BOTH, REPORT, ["count(DISTINCT ${PERSON(\"b\")})::int AS people, count(*) FILTER", "count(DISTINCT b.id)::int AS people, count(*) FILTER"]),
  "reporter-one-account": one(BOTH, REPORT, ["[by, mine, found.reporter]", "[[found.reporter], mine, found.reporter]"]),
  "no-breach-swapped": one(BOTH, REPORT, ["'no_breach')::int AS \"noBreach\"", "'false_report')::int AS \"noBreach\""]),
  "bans-not-in-decisions": one(BOTH, REPORT, ["action IN ('suspend', 'ban', 'lift', 'close_account')", "action IN ('suspend')"]),
  "decisions-one-account": one(BOTH, REPORT, ["ORDER BY n`, [about])", "ORDER BY n`, [[found.target]])"]),
  "end-hidden": one(BOTH, REPORT, ["until: living.until, reason", "until: null, reason"]),
  "result-hidden": one(BOTH, REPORT, ["const result = found.outcome === null ? null :", "const result = found.outcome !== null ? null : found.outcome === null ? null :"]),
  "preserved-hidden": one(BOTH, REPORT, ["preserved: found.preserved, openedBefore", "preserved: false, openedBefore"]),
  "opened-after": one(BOTH, REPORT, ["openedBefore: seen.openedBefore", "openedBefore: true"]),
  "reporter-id-as-word": one(BOTH, REPORT, ["words: found.words,", "words: found.words && `${found.words} ${found.reporter}`,"]),
  "decline-no-line": one(BOTH, REPORT, ["await writeStaffLog(db, { staff: reader.staff, action: \"refused\", reportId: id });", "void writeStaffLog;"]),
  "decline-other-word": one(BOTH, REPORT, ["action: \"refused\", reportId: id", "action: \"refused\""]),
};
