// Own faults for K3c2. `from` stands exactly once in the file at c27bec2f.
const T = ["src/staff/k3c2-codes.test.ts"];
const M = "staff/menu.ts";
const R = "staff/read.ts";
const D = "staff/decisions.ts";
export const FAULTS = {
  "decided-unsaid": { tests: ["src/staff/k3c1b.test.ts"], edits: [["staff/tell.ts", "  await db.query(\"SELECT pg_notify($1, $2)\", [ENDED_CHANNEL, DECIDED]);\n", ""]] },
  "order-by-closing-time": { tests: ["src/staff/codes.test.ts", "src/staff/k3c1b.test.ts"], edits: [["staff/codes.ts", "ORDER BY lock_seq DESC LIMIT 1", "ORDER BY closed_at DESC NULLS LAST, id DESC LIMIT 1"]] },
  "no-recheck": { tests: T, edits: [[M, "const again = await findByHandle(pool, reader, handle);", "const again = found;"]] },
  "recheck-without-id": { tests: T, edits: [[M, "if (again.view.accountId !== person.accountId) return \"That account changed meanwhile. Nothing was done.\";", ""]] },
  "any-word-closes": { tests: T, edits: [[M, "if (typed !== \"close\") return \"Nothing was done.\";", "if (typed === \"no\") return \"Nothing was done.\";"]] },
  "close-by-prefix": { tests: T, edits: [[R, "WHERE lower(a.handle) = lower($1)", "WHERE starts_with(lower(a.handle), lower($1))"]] },
  "plain-code-after-closing": { tests: T, edits: [[M, "const result = await session.act.invite(accountId, INVITE_DAYS);", "const result = await session.act.invite(\"nobody\", INVITE_DAYS);"]] },
  "one-day-code": { tests: T, edits: [[D, "makeInvitation(services, staff, { days, after })", "makeInvitation(services, staff, { days: 1, after })"]] },
  "close-unsure-says-nothing-done": { tests: T, edits: [[M, "if (closed.answer === \"unsure\") {", "if ((closed.answer as string) === \"never\") {"]] },
  "plain-unsure-says-none-made": { tests: T, edits: [[M, "unsure: \"It is not known whether a code was made. Look again in a minute.\"", "unsure: \"It did not work. No code was made.\""]] },
  "handle-unframed": { tests: T, edits: [[M, "...framed({ unframed: person.handle }, Math.max(terminal.width(), MIN_WIDTH)),", "person.handle,"]] },
  "no-warning-sentence": { tests: T, edits: [[M, "\"Only go on if you know this person and they asked you themselves.\",", ""]] },
  "no-what-comes-back": { tests: T, edits: [[M, "\"Friends and chats do not come back. Blocks and call restrictions carry over with the linked code.\",", ""]] },
  "own-not-asked": { tests: T, edits: [[M, "if (person.own) return \"That is your own account. No decision about it is made here.\";", ""]] },
  "barred-newer-ignored": { tests: T, edits: [[M, "if (person.hasLivingOnLine) return \"That account is closed, and this person already has a newer living account.\";", ""]] },
  "no-account-since": { tests: T, edits: [[M, "`Account since: ${day(person.createdAt)}.`,", ""]] },
  "case-matters": { tests: T, edits: [[R, "WHERE lower(a.handle) = lower($1)", "WHERE a.handle = $1"]] },
  "code-not-cleared-before": { tests: T, edits: [[M, "  const { terminal } = session;\n  terminal.clear();\n  terminal.print([\n    `Invitation", "  const { terminal } = session;\n  terminal.print([\n    `Invitation"]] },
};
