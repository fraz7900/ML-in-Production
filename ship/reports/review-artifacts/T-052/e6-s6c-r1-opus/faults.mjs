// Fresh Opus (O), T-052 S6c round 1. My own faults: [file under src/, exact text (once), replacement]. Planted in memory only.
const CALL = "safety/erase/call-step.ts";
const CONSENT = "safety/erase/consent-step.ts";
const PROFILE = "safety/erase/profile-step.ts";
const ENDED = "safety/erase/ended.ts";
const REPORT = "staff/report.ts";
const SCAN = "lock-sites.ts";
const LIMITS = "statementTimeoutMs: BUDGET_MS, transactionTimeoutMs: BUDGET_MS";
const RETRY = `      if (error.code === "57014" && batchSize > 1) {
        batchSize = 1;
        continue;
      }`;
const QUESTION = `  const them = [...await lineOf(db, seen.reporter), ...await lineOf(db, seen.target)];`;
const LOSS = [`[id]))) {\n      throw new HttpError(404, "not_found");`, `[id]))) {\n      throw new HttpError(503, "unavailable");`];
const SLOW = ["t2-old-calls.test.ts", "}, () => knock(door, call.caller, call.id));", "}, async () => { await new Promise((resolve) => setTimeout(resolve, 150)); return knock(door, call.caller, call.id); });"];
const SAY = ["test-call-ends.ts", `      await before();\n      await client.query("COMMIT");`, `      for (const row of (await pool.query("SELECT pid, left(regexp_replace(query, '\\\\s+', ' ', 'g'), 90) AS q FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).rows) process.stderr.write("WAITER " + JSON.stringify(row) + "\\n");
      await before();
      await client.query("COMMIT");`];
export const faults = {
  // Row 10: who waits when the test lets go; a wrong answer after the loss; the same with a request that comes 150 ms late.
  r10_say: [SAY],
  r10_say_slow: [SAY, SLOW],
  r10_loss_503: [["calls/routes.ts", ...LOSS]],
  r10_loss_503_slow: [["calls/routes.ts", ...LOSS], SLOW],
  // Row 1: the limit of the whole consent call.
  r1_limit_1900: [[CONSENT, "transactionTimeoutMs: CONSENT_ERASE_BUDGET_MS", "transactionTimeoutMs: 1_900"]],
  r1_limit_1500: [[CONSENT, "transactionTimeoutMs: CONSENT_ERASE_BUDGET_MS", "transactionTimeoutMs: 1_500"]],
  r1_statement_only_300: [[CONSENT, "statementTimeoutMs: CONSENT_ERASE_BUDGET_MS, transactionTimeoutMs: CONSENT_ERASE_BUDGET_MS", "statementTimeoutMs: 300"]],
  // Row 2: another key, or the pair's key shared, before the era row.
  r2_shared_key_first: [[CONSENT, "    await readServingEra(db, processEra);", `    await db.query("SELECT pg_advisory_xact_lock_shared(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq)) FROM friendships f JOIN accounts a ON a.id = f.account_a JOIN accounts b ON b.id = f.account_b WHERE f.id = $1", [friendshipId]);
    await readServingEra(db, processEra);`]],
  r2_pair_row_first: [[CONSENT, "    await readServingEra(db, processEra);", `    await db.query("SELECT 1 FROM friendships WHERE id = $1 FOR UPDATE", [friendshipId]);
    await readServingEra(db, processEra);`]],
  // Row 3: a comparison instead of the number, and only one of the two ends.
  r3_two_minutes_early: [[ENDED, "- interval '672 hours'", "- interval '671 hours 58 minutes'"]],
  r3_two_minutes_late: [[ENDED, "- interval '672 hours'", "- interval '672 hours 2 minutes'"]],
  r3_only_closed: [[ENDED, "(SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${account}.id)", "NULL::timestamptz"]],
  // Row 4: the step leaves or changes one marked column; a marked column loses its word.
  r4_languages_left: [[PROFILE, "interests = '{}', languages = '{}'", "interests = '{}'"]],
  r4_revision_wrong: [[PROFILE, "call_settings_revision = 1", "call_settings_revision = 2"]],
  r4_adult_left: [[PROFILE, "declared_adult = false, ", ""]],
  r4_map_marks_more: [["safety/erase/map.ts", `[["status_reason"], "barred", "Fixed staff`, `[["status_reason"], "emptied", "Fixed staff`]],
  r4_map_word_lost: [["safety/erase/map.ts", `[["client_version"], "emptied"`, `[["client_version"], "stays"`]],
  // Row 6: the second try.
  r6_batch_25: [[CALL, "batchSize = 1;", "batchSize = 25;"]],
  r6_no_reduction_once: [[CALL, RETRY, `      if (error.code === "57014" && lockFailures === 0) { lockFailures++; continue; }`]],
  r6_counts_as_lock: [[CALL, "        batchSize = 1;\n        continue;", "        batchSize = 1;\n        lockFailures++;\n        continue;"]],
  r6_lock_count_reset: [[CALL, "        batchSize = 1;\n        continue;", "        batchSize = 1;\n        lockFailures = 0;\n        continue;"]],
  r6_second_said_later: [[CALL, `if (error.code !== "55P03" && error.code !== "40P01") throw error;`, `if (error.code !== "55P03" && error.code !== "40P01" && error.code !== "57014") throw error;`]],
  r6_after_lock_no_try: [[CALL, `error.code === "57014" && batchSize > 1`, `error.code === "57014" && batchSize > 1 && lockFailures === 0`]],
  // Row 7: the last DELETE.
  r7_inbox_unasked: [[CALL, "WHERE c.id = ANY($2) AND ${due} AND ${ready}`", "WHERE c.id = ANY($2) AND ${due} AND ${ready.split(\"\\n\").slice(0, 3).join(\"\\n\")}`"]],
  r7_count_says_word_only: [[CALL, `if (deleted.rowCount !== rows.length) throw new Recheck(await isDue() ? "waits_for_room" : "not_due");`, `if (deleted.rowCount !== rows.length) return result(await isDue() ? "waits_for_room" : "not_due");`]],
  r7_count_less_than_half: [[CALL, "if (deleted.rowCount !== rows.length)", "if (deleted.rowCount! * 2 < rows.length)"]],
  r7_limit_1900: [[CALL, LIMITS, "statementTimeoutMs: BUDGET_MS, transactionTimeoutMs: 1_900"]],
  r7_limit_1150: [[CALL, LIMITS, "statementTimeoutMs: BUDGET_MS, transactionTimeoutMs: 1_150"]],
  // Row 8.
  r8_question_first_mine: [[REPORT, QUESTION, `${QUESTION}\n  const early = await anyErased(db, [...mine, ...them]);`],
    [REPORT, "return await anyErased(db, [...mine, ...them]) ?", "return early ?"]],
  r8_view_first_after_people: [[REPORT, "  const friendship = await friendshipOf(", "  const early = await anyErased(db, [...by, ...about]);\n  const friendship = await friendshipOf("],
    [REPORT, `(await anyErased(db, [...by, ...about]) ? "not_stored" : null)`, `(early ? "not_stored" : null)`]],
  r8_closed_at: [[REPORT, "profile_erased_at IS NOT NULL LIMIT 1", "profile_erased_at IS NOT NULL AND closed_at IS NOT NULL LIMIT 1"]],
  r8_interests_of_line: [[REPORT, "...profile.erased && { profileErased: true }", "...(await anyErased(db, about)) && { profileErased: true }"]],
};
export const scanFile = SCAN;
