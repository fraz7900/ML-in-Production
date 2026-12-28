// [file under src/staff, text at 9378616e, text with the fault]. One name = one fault.
const ROWS = "  if (await one(db, `SELECT 1 FROM friendships WHERE ${between(\"account_a\", \"account_b\")}";
const ASK = "return await anyErased(db, [...mine, ...them]) ? \"cannot_tell\" : null;";
const VIEW = "friendship: friendship ?? (await anyErased(db, [...by, ...about]) ? \"not_stored\" : null),";
const SQL = "AND profile_erased_at IS NOT NULL LIMIT 1";

export const FAULTS = {
  // Order: erased profiles read before the rows.
  q_order: [["report.ts", ROWS, `  const early = await anyErased(db, [...mine, ...them]);\n${ROWS}`],
    ["report.ts", ASK, "return early ? \"cannot_tell\" : null;"]],
  view_order: [["report.ts", "  const friendship = await friendshipOf(", "  const early = await anyErased(db, [...by, ...about]);\n  const friendship = await friendshipOf("],
    ["report.ts", VIEW, "friendship: friendship ?? (early ? \"not_stored\" : null),"]],
  // Who is compared.
  q_without_mine: [["report.ts", ASK, ASK.replace("...mine, ", "")]],
  q_without_them: [["report.ts", ASK, ASK.replace(", ...them", "")]],
  q_without_reporter: [["report.ts", ASK, ASK.replace("...them", "...await lineOf(db, seen.target)")]],
  q_without_older: [["report.ts", ASK, ASK.replace("...them", "seen.reporter, seen.target")]],
  view_only_about: [["report.ts", VIEW, VIEW.replace("...by, ", "")]],
  view_only_by: [["report.ts", VIEW, VIEW.replace(", ...about", "")]],
  // What counts as erased.
  only_closed: [["report.ts", SQL, "AND profile_erased_at IS NOT NULL AND status = 'closed' LIMIT 1"]],
  closed_is_enough: [["report.ts", SQL, "AND closed_at IS NOT NULL LIMIT 1"]],
  last_step_only: [["report.ts", SQL, "AND erased_at IS NOT NULL LIMIT 1"]],
  incoming_block: [["report.ts", ASK, "return await anyErased(db, [...mine, ...them]) || await one(db, \"SELECT 1 FROM blocks WHERE blocker = ANY($1) AND target = ANY($2)\", [them, mine]) ? \"cannot_tell\" : null;"]],
  // The old idea of F-T-052-426: only where the two accounts lived at the same time.
  dates: [["report.ts", ASK, `return await one(db, \`SELECT 1 FROM accounts a, accounts b WHERE a.id = ANY($1) AND b.id = ANY($2)
    AND (a.profile_erased_at IS NOT NULL OR b.profile_erased_at IS NOT NULL)
    AND (a.created_at IS NULL OR b.created_at IS NULL OR (a.created_at <= coalesce(b.closed_at, 'infinity')
      AND b.created_at <= coalesce(a.closed_at, 'infinity'))) LIMIT 1\`, [mine, them]) ? "cannot_tell" : null;`]],
  // What follows from the answer.
  decline_old_only: [["report.ts", "if (!await questionFor(db, mine, seen)) return", "if (await questionFor(db, mine, seen) !== \"you_know_them\") return"]],
  no_open_line: [["report.ts", "if (logOpen && await openReport", "if (logOpen && question !== \"cannot_tell\" && await openReport"]],
  know_them_too: [["report.ts", "const youKnowThem = question === \"you_know_them\";", "const youKnowThem = question !== null;"]],
  no_account_asked: [["report.ts", "if (mine.length === 0) return null;", ""]],
  hides_a_row: [["report.ts", VIEW, "friendship: await anyErased(db, [...by, ...about]) ? \"not_stored\" : friendship,"]],
  interests_of_living: [["report.ts", "FROM accounts WHERE id = $1`, [found.target]))!;", "FROM accounts WHERE id = $1`, [person.id]))!;"]],
  menu_not_routed: [["menu.ts", "if (first.answer !== \"you_know_them\" && first.answer !== \"cannot_tell\") return", "if (first.answer !== \"you_know_them\") return"]],
  menu_words_swapped: [["menu.ts", "terminal.ask(QUESTIONS[first.answer], true)", "terminal.ask(QUESTIONS.you_know_them, true)"]],
  menu_no_reread: [["menu.ts", "const declined = await declineReport(pool, reader, id);", "const declined = first.answer === \"cannot_tell\" ? { answer: \"noted\" as const } : await declineReport(pool, reader, id);"]],
  screen_old_words: [["screens.ts", "if (friendship === \"not_stored\") return \"Whether the two were friends is not stored any more.\";", "if (friendship === \"not_stored\") return \"No friendship between the two is stored.\";"]],
  // Question 7: every answer about the two becomes "not_stored", or null.
  always_not_stored: [["report.ts", VIEW, "friendship: \"not_stored\" as const,"]],
  always_null: [["report.ts", VIEW, "friendship: null,"]],
};
