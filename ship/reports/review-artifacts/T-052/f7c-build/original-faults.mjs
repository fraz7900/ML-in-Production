export const faults = [
  {
    test: "case 1: D is suspended", file: "safety/erase/ended.ts",
    from: "  ${friendship}.removed_at,\n  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a),",
    to: "  ${friendship}.removed_at,\n  (SELECT a.barred_at FROM accounts a WHERE a.id = ${friendship}.account_b),\n"
      + "  (SELECT a.barred_at FROM accounts a WHERE a.id = ${friendship}.account_a),\n"
      + "  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a),",
  },
  {
    test: "case 2:", file: "safety/erase/ended.ts",
    from: "SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}",
    to: "SELECT LEAST(e.asked_at, (SELECT a.barred_at FROM accounts a WHERE a.id = e.account_id)) "
      + "FROM account_erasures e WHERE e.account_id = ${friendship}",
    matches: 2,
  },
  {
    test: "case 3:", file: "safety/erase/ended.ts",
    from: "  ${friendship}.removed_at,\n  (SELECT a.closed_at FROM accounts a WHERE a.id = ${other}),",
    to: "  (SELECT a.closed_at FROM accounts a WHERE a.id = ${other}),",
  },
  {
    test: "case 4: the last update", file: "safety/erase/chat-step.ts",
    from: "         AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.friendship_id = f.id)\n",
    to: "",
  },
  {
    test: "case 5: report", file: "safety/routes.ts",
    from: "evidence?.text, evidence?.sent_at",
    to: "null, evidence?.sent_at",
  },
  {
    test: "case 6: a 25-hour rollback", file: "safety/erase/ended.ts",
    from: '"(SELECT line FROM erase_line WHERE id = 1)"',
    to: '"(statement_timestamp() - interval \'48 hours\')"',
  },
  {
    test: "case 7:", file: "safety/erase/loop.ts",
    from: "const CANDIDATE_LIMIT = 500;",
    to: "const CANDIDATE_LIMIT = 1;",
  },
  {
    test: "case 8:", file: "friends.ts",
    from: 'if (friendship.removed_at || isBlocked || theirs !== "active")',
    to: 'if (theirs !== "active")',
  },
  {
    test: "case 9:", file: "safety/erase/chat-step.ts",
    from: "WHERE m.id = victim.id",
    to: "WHERE true",
  },
  {
    test: "case 10:", file: "safety/erase/loop.ts",
    from: 'if (options.mode !== "chats" || stopped) return;',
    to: "if (stopped) return;",
  },
];
