// Own planted faults: name: [file below src/, from, to, nth occurrence]. Planted in memory by vitest.config.mjs, never on disk.
export default {
  // codes.ts
  "asked-before-writes": ["staff/codes.ts",
    "      const code = await createInvitation(db, days * DAY_SECONDS, target);\n      await writeStaffLog(db, { staff, action: \"invite\" });\n      if (stillHere?.() === false) throw new InvitationAbandoned();",
    "      if (stillHere?.() === false) throw new InvitationAbandoned();\n      const code = await createInvitation(db, days * DAY_SECONDS, target);\n      await writeStaffLog(db, { staff, action: \"invite\" });"],
  "invite-waits-forever": ["staff/codes.ts", "    }, DECISION_BUDGET_MS);", "    });"],
  "refused-code-is-unsure": ["staff/codes.ts", "      const code = await createInvitation(", "      wrote = true;\n      const code = await createInvitation("],
  "lost-closing-says-nothing-done": ["staff/codes.ts", "    if (wrote) return { answer: \"unsure\" };", "", 1],
  "closing-tells-nobody": ["staff/codes.ts", "        onEnded: (ended) => sayEnded(db, ended),\n", "        onEnded: async () => undefined,\n"],
  "closing-without-line": ["staff/codes.ts", "          await writeStaffLog(db, { staff, action: \"close_account\", accountId });\n", ""],
  // decide.ts and store.ts
  "deletion-not-compared": ["staff/decide.ts", "\n    && row.deleted === expected.deletedByPerson", ""],
  "same-bar-again-not-seen": ["staff/decide.ts", "  if (row.barLogN !== expected.barLogN) return false;\n", ""],
  "bio-of-deleted-emptied": ["staff/decide.ts", "\n      AND NOT EXISTS (SELECT 1 FROM account_erasures WHERE account_id = $1) RETURNING id", " RETURNING id"],
  "bio-of-newer-account": ["staff/decisions.ts", "deciding.act.emptyBio(accountId, fresh.bio, fresh.accountId)", "deciding.act.emptyBio(accountId, fresh.bio)"],
  "preserved-meanwhile-closed": ["staff/store.ts", " || report.preserved !== expected.preserved", ""],
  // menu.ts
  "closing-not-remembered": ["staff/menu.ts", " || state.lastState.startsWith(\"closed_\")", ""],
  "old-result-under-new": ["staff/menu.ts", "        if (s === \"running\") state.sticky = \"\";\n", ""],
  "other-account-closed": ["staff/menu.ts", "  if (again.view.accountId !== person.accountId) return happenedOnly(\"That account changed meanwhile. Nothing was done.\");\n", ""],
  "report-word-after-enter": ["staff/menu.ts", "        decisionOnThisReport = false;\n", ""],
  "pair-goes-in-circles": ["staff/menu.ts", "      seen.add(nextId);\n", ""],
  // main.ts
  "last-line-hides-unknown-code": ["staff/main.ts", "  closed_code_unknown: \"The old account is closed. It is not known whether a code was made; nobody can see it. \"\n    + LINKED_AGAIN,\n", ""],
  "last-line-after-q": ["staff/main.ts", "if (endedBySignal && decisionState", "if (decisionState"],
  // report.ts and read.ts
  "closing-not-in-decisions": ["staff/report.ts", "'lift', 'close_account', 'empty_bio'", "'lift', 'empty_bio'"],
  "bio-line-not-in-decisions": ["staff/report.ts", "'close_account', 'empty_bio'", "'close_account'"],
  "deleted-bio-shown": ["staff/read.ts", "CASE WHEN a.status <> 'closed' AND NOT EXISTS (SELECT 1 FROM account_erasures e WHERE e.account_id = a.id)\n        THEN", "CASE WHEN a.status <> 'closed'\n        THEN"],
  "own-bar-counts-not-own": ["staff/read.ts", "(c.id = ANY($3)) AS own", "false AS own"],
  "limit-not-for-null": ["profiles.ts", "if (body.bio !== undefined) await", "if (body.bio != null) await"],
  "limit-by-the-minute": ["limits.ts", "accountDeletion: 3_600, bioWrites: 3_600", "accountDeletion: 3_600"],
  "bio-with-a-call": ["safety/routes.ts", " AND $4::text = 'profile'", " AND $4::text IS NOT NULL"],
  "unknown-prompt-throws": ["friends.ts", "const opener = FriendshipOpener.safeParse(", "const opener = ((v: unknown) => ({ success: true as const, data: FriendshipOpener.parse(v) }))("],
  "opener-language-lost": ["friends.ts", "? [row.sender, row.intro_prompt_id, row.intro_language, row.intro_interest]", "? [row.sender, row.intro_prompt_id, null, row.intro_interest]"],
  // the bio opener's own five, and the one line outside src/staff
  "number-kept-by-living": ["auth/replace.ts", "if (await findByPhone(db, input.installHash)) throw new Restart();", ""],
};
