// Planted faults: [file, what, from, to]. Applied to the source while it loads; no tracked file changes.
export const FAULTS = {
  // The findings' own faults: must be red.
  r1820: ["call-step.ts", "the state is not asked in the late rule", "`(NOT (${over}) OR NOT (${roomWork.join(\" OR \")}))`", "`NOT (${roomWork.join(\" OR \")})`"],
  r1960a: ["call-step.ts", "the brackets around the OR are lost", "`(NOT (${over}) OR NOT (${roomWork.join(\" OR \")}))`", "`NOT (${over}) OR NOT (${roomWork.join(\" OR \")})`"],
  r1960b: ["call-step.ts", "one finished held call excuses the pair's other calls", "AND ${callNotExcusedSql})`;", "AND ${callNotExcusedSql}) AND NOT EXISTS (SELECT 1 FROM calls c WHERE ${friendCalls(`${friendship}.id`)} AND ${over} AND (${roomWork.join(\" OR \")}))`;"],
  r1920a: ["report.ts", "due= of profiles is always 0", "due: dueProfileSql(\"a\"), at", "due: \"false\", at"],
  r1920b: ["report.ts", "the age is always none", "return known.length ? Math.max(...known).toFixed(1) : \"none\";", "return \"none\";"],
  a2: ["report.ts", "an account is due two days too late", "AND a.erased_at IS NULL AND ${dueForProfileEraseSql(\"a\")}`", "AND a.erased_at IS NULL AND ${deletedAtSql(\"a\")} <= statement_timestamp() - interval '720 hours'`"],
  a3: ["report.ts", "due= of consents counts pairs that are not due", "due: duePairSql(\"f\", consentEraseWorkSql(\"f\"))", "due: `${endedForGoodAtSql(\"f\")} IS NOT NULL AND ${consentEraseWorkSql(\"f\")}`"],
  a4: ["report.ts", "due= and age of requests are always nothing", "due: dueForRequestEraseSql(\"r\"), at: \"r.expires_at\"", "due: \"false\", at: \"NULL::timestamptz\""],
  a5: ["report.ts", "due= of profiles counts erased ones", "due: dueProfileSql(\"a\"), at", "due: dueForProfileEraseSql(\"a\"), at"],
  a7: ["report.ts", "the friendships that can go inverted", "AND ${bareNowSql(\"f\")}`)", "AND NOT ${bareNowSql(\"f\")}`)"],
  r1924: ["ended.ts", "a late chat is judged by the running clock", "< statement_timestamp() - interval '${hours} hours')`", "< clock_timestamp() - interval '${hours} hours')`"],
  jit0: ["report.ts", "JIT stays on", "await db.query(\"SET LOCAL jit = off\");", ""],
  // My own.
  m1: ["report.ts", "the clock that is behind is not said", "`line > (statement_timestamp() - interval '24 hours')\n  OR (statement", "`(statement"],
  m2: ["report.ts", "would_move_hours is always 0", "would_move_hours=${(row.would_move_hours ?? 0).toFixed(1)}", "would_move_hours=0.0"],
  m3: ["report.ts", "a late account does not fail the check", "row.old_hashes + accounts.late + lateInAll", "row.old_hashes + lateInAll"],
  m4: ["report.ts", "an old hash does not fail the check", "chats.late + row.old_hashes + accounts.late", "chats.late + accounts.late"],
  m5: ["report.ts", "JIT is switched off for the connection, not the transaction", "SET LOCAL jit = off", "SET jit = off"],
  m6: ["report.ts", "a call that two rooms hold is counted twice", "count(DISTINCT c.id)::int ${waitingCallsSql}", "count(c.id)::int ${waitingCallsSql}"],
  m7: ["report.ts", "the oldest age looks at what is due alone, not at what is late", "oldestText(due.hours, late.hours)", "oldestText(due.hours)"],
  m8: ["report.ts", "the age of a call is counted from the call", "due: duePairSql(\"f\", friendCallSql), at: endedForGoodAtSql(\"f\")", "due: duePairSql(\"f\", friendCallSql), at: \"c.created_at\""],
  m9: ["ended.ts", "an old hash counts from its end, not an hour after", "sign_in_kept_until < statement_timestamp() - interval '1 hour')`", "sign_in_kept_until < statement_timestamp())`"],
  m10: ["ended.ts", "an erased chat stays late", "(${friendship}.chat_erased_at IS NULL\n  AND ${endedForGoodAtSql(friendship)} <", "(${endedForGoodAtSql(friendship)} <"],
  m11: ["report.ts", "a missing line does not fail the check", "const late = !row.line || ", "const late = "],
  m12: ["report.ts", "due= of chats counts erased ones", "due: `f.chat_erased_at IS NULL AND ${dueForChatEraseSql(\"f\")}`", "due: dueForChatEraseSql(\"f\")"],
  m13: ["report.ts", "the statement that holds the time stands outside the late requests: a second time", "late: lateRequestSql(\"r\"),", "late: lateRequestSql(\"r\").replace(\"statement_timestamp()\", \"clock_timestamp()\"),"],
  m14: ["report.ts", "the time of the report is the transaction's start", "db_now: \"statement_timestamp()\"", "db_now: \"now()\""],
  m15: ["call-step.ts", "a declined call is not over", "c.state IN ('ended', 'expired', 'declined', 'cancelled')", "c.state IN ('ended', 'expired', 'cancelled')"],
  m16: ["call-step.ts", "an expired call is not over", "c.state IN ('ended', 'expired', 'declined', 'cancelled')", "c.state IN ('ended', 'declined', 'cancelled')"],
  m17: ["report.ts", "the days count finished accounts", "WHERE ${endableAccountSql(\"a\")} AND a.erased_at IS NULL GROUP BY 1 ORDER BY 1", "WHERE ${endableAccountSql(\"a\")} GROUP BY 1 ORDER BY 1"],
  // main.ts, in the process of its own that the cut test starts.
  p1: ["main.ts", "no listener on the client", "pool.on(\"connect\", (client) => client.on(\"error\", () => undefined));", ""],
  p2: ["main.ts", "the failure ends with exit 0", "process.stderr.write(\"erase_failed\\n\");\n      process.exitCode = 1;", "process.stderr.write(\"erase_failed\\n\");"],
  p3: ["main.ts", "no listener on the pool", "\n  pool.on(\"error\", () => undefined);", ""],
};

export function plant(name, path, source) {
  const fault = FAULTS[name];
  if (!fault) throw new Error(`no such fault: ${name}`);
  const [file, , from, to] = fault;
  if (!path.endsWith(`/src/safety/erase/${file}`)) return null;
  if (source.split(from).length !== 2) throw new Error(`${name}: the text is there ${source.split(from).length - 1} times`);
  return source.replace(from, () => to);
}
