// name: { tests, edits: [[file, from, to]] }; `from` stands exactly once in the file at 181c69bc (K3d2, contains K3d1).
const S = (...names) => names.map((name) => `src/staff/${name}.test.ts`);
const OURS = S("k3d1-repro", "k3d2-points", "decisions", "rest", "truth");
const SEEN = [...OURS, ...S("report", "read")];
const ACTS = [...OURS, ...S("decide", "lift-and-end")];
const of = (tests, file, faults) => Object.fromEntries(Object.entries(faults)
  .map(([name, [from, to]]) => [name, { tests, edits: [[`staff/${file}.ts`, from, to]] }]));

export const FAULTS = {
  // 442: the friendship
  ...of(SEEN, "read", {
    "ship-closed-is-present": ["if (row.closedAt) return", "if (false) return"],
    "ship-erased-unseen": ["ea.asked_at,\n        CASE WHEN b.status = 'closed' THEN b.closed_at END, eb.asked_at", "NULL,\n        CASE WHEN b.status = 'closed' THEN b.closed_at END, NULL"],
    "ship-one-side": ["CASE WHEN a.status = 'closed' THEN a.closed_at END, ea.asked_at,", "NULL::timestamptz,"],
    "ship-latest-end": ["LEAST(", "GREATEST("],
    "ship-closed-first": ["if (row.removedAt) return { since: row.since, until: row.removedAt, closed: false, hiddenWhileBarred: false };\n  if (row.closedAt)", "if (row.closedAt)"],
    "ship-never-hidden": ["hiddenWhileBarred: row.hiddenWhileBarred }", "hiddenWhileBarred: false }"],
    "ship-any-order": ["DESC, f.removed_at DESC NULLS FIRST, f.since DESC", "DESC, f.since"],
    // 476: what the confirmation is read from
    "confirm-of-named": ["const person = await standing(db, accountId);\n    const extra", "const person = { ...await standing(db, accountId), id: accountId };\n    const extra"],
    "confirm-never-newer": ["newerAccount: person.id !== accountId && person.status !== \"closed\",\n      reporterBlocked", "newerAccount: false,\n      reporterBlocked"],
    "confirm-logs": ["const person = await standing(db, accountId);\n    const extra", "await writeStaffLog(db, { staff: reader.staff, action: \"list\" });\n    const person = await standing(db, accountId);\n    const extra"],
    "state-logs": ["await ownIds(db, reader);\n    const found =", "await ownIds(db, reader);\n    await writeStaffLog(db, { staff: reader.staff, action: \"list\" });\n    const found ="],
    "reader-gone-as-not-shown": ["return { answer: \"reader_gone\" };", "return { answer: \"not_shown\" };"],
  }),
  ...of(ACTS, "decide", {
    "expected-ignored": ["if (expected && !await matchesExpected(", "if (false && !await matchesExpected("],
    "expected-no-account": ["if (id !== expected.accountId || status", "if (status"],
    "expected-no-status": ["|| status !== expected.status) return false;", ") return false;"],
    "expected-no-reason": ["return row.reason === expected.reason\n    &&", "return true\n    &&"],
    "expected-no-until": ["(row.until?.getTime() ?? null) === (expected.until?.getTime() ?? null)", "true"],
    "expected-no-deleted": ["&& row.deleted === expected.deletedByPerson;", ";"],
    "preserve-changed-as-already": ["expected ? \"changed\" : \"already\"", "\"already\""],
    "end-before-log": ["      await writeStaffLog(db, { staff, action: \"suspend\", accountId: key.accountId, reason, ...(end && { suspendedUntil: end }) });\n      // Judged again after the last wait: any write above may have waited past the end (F-T-053-402).\n      if (end && end <= await dbNow(db)) throw new EndPassed();",
      "      if (end && end <= await dbNow(db)) throw new EndPassed();\n      await writeStaffLog(db, { staff, action: \"suspend\", accountId: key.accountId, reason, ...(end && { suspendedUntil: end }) });"],
  }),
  ...of(OURS, "decisions", {
    "suspend-carries-nothing": ["deciding.act[word](accountId, reason, expectedOf(fresh))", "deciding.act[word](accountId, reason)"],
    "lift-carries-nothing": ["deciding.act.lift(line.accountId, expectedOf(fresh))", "deciding.act.lift(line.accountId)"],
    "close-carries-nothing": ["outcome, note, checked.fresh)", "outcome, note)"],
    "preserve-carries-nothing": ["deciding.act.preserve(view.reportId, { preserved: checked.fresh.preserved })", "deciding.act.preserve(view.reportId)"],
    "changed-no-state": ["if (decision.answer === \"changed\") return [...lines, await stateLine(deciding, about)];", ""],
    "ban-deleted-unsaid": ["...word === \"ban\" && fresh.deletedByPerson ?", "...false ?"],
    "newer-unsaid-in-bar": ["...BARS[word], ...BOTH,\n    ...fresh.newerAccount ?", "...BARS[word], ...BOTH,\n    ...false ?"],
    "lift-newer-unsaid": ["[\"Friends see this person again and can write to them. Ended calls and requests do not come back.\"],\n    ...fresh.newerAccount ?", "[\"Friends see this person again and can write to them. Ended calls and requests do not come back.\"],\n    ...false ?"],
    "lift-friends-unsaid": ["Friends see this person again and can write to them. ", ""],
    "current-reason-unsaid": ["...fresh.reason ? [`Current reason: ${said(fresh.reason)}.`] : [],\n    `Reason:", "`Reason:"],
    "unsure-no-minute": ["const hint = retryHint ? \" Look again in a minute.\" : \"\";", "const hint = \"\";"],
    "never-tracked": ["deciding.onDecision?.(result.answer === doneWord", "if (false) deciding.onDecision?.(result.answer === doneWord"],
    "close-tracked-as-not-done": ["track(deciding, \"closed\", ", "track(deciding, \"done\", "],
    "reads-unsaid": ["...PERSON_READS[word][reason] ?", "...false ?"],
    "reads-swapped": ["harassment: \"Your account is suspended. Reason: insults or harassment.\"", "harassment: \"Your account is suspended. Reason: advertising or unwanted messages.\""],
    "reads-opening-changed": ["spam: \"Your account is suspended. Reason: advertising or unwanted messages.\"", "spam: \"Your account is blocked for ever. Reason: advertising or unwanted messages.\""],
    "ban-review-offered": [": [\"rules\", \"harassment\", \"spam\"];", ": [\"rules\", \"harassment\", \"spam\", \"review\"];"],
  }),
  ...of(OURS, "menu", {
    "done-then-busy": ["const done = notice[0] === \"Done.\" || notice[0] === \"Closed.\";", "const done = false;"],
    "past-the-end": ["(page + 1) * PAGE_SIZE < answer.view.lines", "answer.view.list.length > 0"],
    "past-the-end-in-force": ["(page + 1) * PAGE_SIZE < answer.view.total", "answer.view.list.length > 0"],
    "more-not-offered": ["(view.samePair.length > 0 ? `m more reports (${view.samePair.length}), ` : \"\")", "\"\""],
    "read-again-logged": ["{ confirmed: true, logOpen: false }", "{ confirmed: true }"],
  }),
  ...of(SEEN, "report", {
    "more-of-anybody": ["AND reporter = ANY($1) AND target = ANY($2) AND id <> $3", "AND (true OR reporter = ANY($1)) AND target = ANY($2) AND id <> $3"],
    "more-closed-too": ["WHERE closed_at IS NULL AND reporter = ANY($1)", "WHERE reporter = ANY($1)"],
  }),
  ...of([...SEEN, ...S("main")], "terminal", {
    "scrollback-first": ["\\x1b[2J\\x1b[3J\\x1b[H", "\\x1b[3J\\x1b[2J\\x1b[H"],
    "no-scrollback": ["\\x1b[2J\\x1b[3J\\x1b[H", "\\x1b[2J\\x1b[H"],
  }),
  ...of([...OURS, ...S("main")], "main", {
    "exit-no-clear": ["      terminal.clear();\n      if (endedBySignal", "      if (endedBySignal"],
    "last-line-unsaid": ["if (endedBySignal && decisionState !== \"idle\")", "if (false)"],
    "last-line-swapped": ["decisionState === \"done\" ? \"The last decision was done.\"", "decisionState === \"not_done\" ? \"The last decision was done.\""],
  }),
  // 468: the sentences
  ...of(SEEN, "screens", {
    "answered-swapped": ["call.answered ? \"answered\" : \"not answered\"", "call.answered ? \"not answered\" : \"answered\""],
    "caller-swapped": ["call.by === \"reporter\" ? \"reporter\" : \"reported person\"", "call.by === \"reporter\" ? \"reported person\" : \"reporter\""],
    "block-swapped": ["${yes(view.reporterBlocked)}", "${yes(!view.reporterBlocked)}"],
    "unknown-block-is-no": ["value === null ? \"not known\" : yes(value)", "yes(Boolean(value))"],
    "ship-closed-as-removed": ["if (friendship.closed) {", "if (friendship.closed && friendship.until === null) {"],
    "ship-hidden-unsaid": ["friendship.hiddenWhileBarred ? \" The friend does not see the person while the suspension lasts.\"", "friendship.hiddenWhileBarred ? \"\""],
    "banned-as-suspended": ["line.status === \"banned\" ? \"banned\"", "line.status === \"nothing\" ? \"banned\""],
    "own-line-hidden": ["line.own ? \"Your own account. No decision about it is made here.\"", "line.own ? \"\""],
    "newer-unsaid": ["...reported.newerAccount ? [", "...false ? ["],
    "in-force-deleted-unsaid": ["...line.deletedByPerson ? [", "...false ? ["],
    "others-swapped": ["closed as no breach: ${others.noBreach}, as false: ${others.falseReports}", "closed as no breach: ${others.falseReports}, as false: ${others.noBreach}"],
    "message-raw": [":`, ...theirs(message.text)]", ":`, message.text.unframed]"],
    "narrow-report": ["export function reportScreen(view: ReportView, width: number): string[] {\n  if (width < MIN_WIDTH) return [TOO_NARROW];", "export function reportScreen(view: ReportView, width: number): string[] {"],
  }),
};
