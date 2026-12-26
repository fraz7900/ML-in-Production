// Round 2 at 8d9319ae: the faults of round 1 that were green then (551, 468, 479, 491), fitted to the new text, and own ones.
const S = (...names) => names.map((name) => `src/staff/${name}.test.ts`);
const OURS = S("k3d1-repro", "k3d2-points", "k3e-repro", "k3f-repro", "k3g-closings", "decisions", "rest", "truth", "bio");
const SEEN = [...OURS, ...S("report", "read")];
const ACTS = [...OURS, ...S("decide", "lift-and-end")];
const of = (tests, file, faults) => Object.fromEntries(Object.entries(faults)
  .map(([name, [from, to]]) => [name, { tests, edits: [[`staff/${file}.ts`, from, to]] }]));
export const FAULTS = {
  ...of(SEEN, "read", {
    "ship-latest-end": ["COALESCE(f.removed_at, LEAST(\n        CASE", "COALESCE(f.removed_at, GREATEST(\n        CASE"],
    "ship-closings-first": ["      COALESCE(f.removed_at, LEAST(\n        CASE WHEN a.status = 'closed' THEN a.closed_at END, ea.asked_at,\n        CASE WHEN b.status = 'closed' THEN b.closed_at END, eb.asked_at\n      )) DESC NULLS FIRST", "      f.removed_at DESC NULLS FIRST"],
    "confirm-never-newer": ["newerAccount: person.id !== accountId && person.status !== \"closed\",\n      reporterBlocked", "newerAccount: false,\n      reporterBlocked"],
    "bar-is-any-line": ["l.action IN ('suspend', 'ban') ORDER BY l.n DESC LIMIT 1) END AS \"barLogN\"\n    FROM accounts a WHERE", "l.action IN ('suspend', 'ban') ORDER BY l.n LIMIT 1) END AS \"barLogN\"\n    FROM accounts a WHERE"],
    "in-force-reports-of-one": ["SELECT count(*)::int FROM reports r JOIN accounts t ON t.id = r.target\n          WHERE t.id = c.id OR (c.line_id IS NOT NULL AND t.line_id = c.line_id)", "SELECT count(*)::int FROM reports r JOIN accounts t ON t.id = r.target\n          WHERE t.id = c.id"],
    "in-force-block-of-one": ["              AND (t.id = c.id OR (c.line_id IS NOT NULL AND t.line_id = c.line_id))) END", "              AND t.id = c.id) END"],
    "in-force-total-of-page": ["tot AS (SELECT count(*)::int AS total FROM barred)", "tot AS (SELECT LEAST(count(*), 10)::int AS total FROM barred)"],
    "in-force-deleted-never": ["EXISTS (SELECT 1 FROM account_erasures e WHERE e.account_id = c.id) AS \"deletedByPerson\"", "false AS \"deletedByPerson\""],
  }),
  ...of(ACTS, "decide", {
    "bar-not-compared": ["  if (row.barLogN !== expected.barLogN) return false;\n", ""],
    "expected-no-until": ["(row.until?.getTime() ?? null) === (expected.until?.getTime() ?? null)", "true"],
    "expected-no-deleted": ["&& row.deleted === expected.deletedByPerson;", ";"],
    "preserve-closed-not-compared": ["preserveReport(db, reportId, expected?.closed)", "preserveReport(db, reportId)"],
    "end-before-log": ["      await writeStaffLog(db, { staff, action: \"suspend\", accountId: key.accountId, reason, ...(end && { suspendedUntil: end }) });\n      // Judged again after the last wait: any write above may have waited past the end (F-T-053-402).\n      if (end && end <= await dbNow(db)) throw new EndPassed();",
      "      if (end && end <= await dbNow(db)) throw new EndPassed();\n      await writeStaffLog(db, { staff, action: \"suspend\", accountId: key.accountId, reason, ...(end && { suspendedUntil: end }) });"],
    "empty-any-text": ["bio = $2 AND bio <> ''", "($2::text IS NOT NULL) AND bio <> ''"],
    "empty-of-the-deleted": ["\n      AND NOT EXISTS (SELECT 1 FROM account_erasures WHERE account_id = $1) RETURNING id", " RETURNING id"],
    "empty-unlogged": ["    await writeStaffLog(db, { staff, action: \"empty_bio\", accountId: id });\n", ""],
  }),
  ...of(OURS, "decisions", {
    "suspend-carries-nothing": ["deciding.act[word](accountId, reason, expectedOf(fresh))", "deciding.act[word](accountId, reason)"],
    "close-carries-nothing": ["outcome, note, checked.fresh)", "outcome, note)"],
    "changed-no-state": ["  if (decision.answer === \"changed\") return [...lines, await stateLine(deciding, about)];\n", ""],
    "deleted-unsaid": ["...fresh.deletedByPerson ? [\"The person has deleted this account.\"] : [],\n    ...PERSON_READS", "...PERSON_READS"],
    "newer-unsaid-in-bar": ["...BARS[word], ...BOTH,\n    ...fresh.newerAccount ?", "...BARS[word], ...BOTH,\n    ...false ?"],
    "lift-newer-unsaid": ["Ended calls and requests do not come back.\"],\n    ...fresh.newerAccount ?", "Ended calls and requests do not come back.\"],\n    ...false ?"],
    "end-unsaid-in-bar": ["    ...fresh.until ? [`Current end: ${fresh.until.toISOString().slice(0, 16).replace(\"T\", \" \")} UTC.`] : [],\n    `Reason:", "    `Reason:"],
    "never-tracked": ["deciding.onDecision?.(result.answer === doneWord", "if (false) deciding.onDecision?.(result.answer === doneWord"],
    "close-tracked-as-not-done": ["track(deciding, \"closed\", ", "track(deciding, \"done\", "],
    "ban-review-offered": [": [\"rules\", \"harassment\", \"spam\"];", ": [\"rules\", \"harassment\", \"spam\", \"review\"];"],
    "narrow-word-asked": ["  if (terminal.width() < MIN_WIDTH) {\n    terminal.print([TOO_NARROW]);\n    return false;\n  }\n", ""],
  }),
  ...of(OURS, "menu", {
    "m-asks-nothing": ["const nextOpened = await openWithQuestion(session, id);", "const nextOpened = { answer: await readReport(session.pool, session.reader, id, { confirmed: true }) };"],
    "m-notice-stays": ["      notice = [];\n      id = nextInPair", "      id = nextInPair"],
    "m-to-and-fro": ["return pair[(idx + 1) % pair.length]!;", "return pair.find((other) => other !== currentId)!;"],
    "page-stays": ["return Math.min(page, last);", "return Math.min(page, last + 1);"],
    "unsure-lost": [" || notice[0] === \"It is not known whether it was done.\"", ""],
  }),
  ...of(SEEN, "screens", {
    "answered-swapped": ["call.answered ? \"answered\" : \"not answered\"", "call.answered ? \"not answered\" : \"answered\""],
    "caller-swapped": ["call.by === \"reporter\" ? \"reporter\" : \"reported person\"", "call.by === \"reporter\" ? \"reported person\" : \"reporter\""],
    "block-swapped": ["${yes(view.reporterBlocked)}", "${yes(!view.reporterBlocked)}"],
    "unknown-block-is-no": ["value === null ? \"not known\" : yes(value)", "yes(Boolean(value))"],
    "own-line-hidden": ["line.own ? \"Your own account. No decision about it is made here.\"", "line.own ? \"\""],
    "newer-unsaid": ["...reported.newerAccount ? [", "...false ? ["],
    "in-force-deleted-unsaid": ["...line.deletedByPerson ? [", "...false ? ["],
    "message-raw": [":`, ...theirs(message.text)]", ":`, message.text.unframed]"],
    "bio-raw": ["[\"Bio now:\", ...theirs(reported.bio)]", "[\"Bio now:\", reported.bio.unframed]"],
    "kept-bio-raw": ["[\"Bio kept with this report:\", ...theirs(keptBio)]", "[\"Bio kept with this report:\", keptBio.unframed]"],
  }),
};
