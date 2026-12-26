// Faults in T-055 b2; every `from` stands exactly once in its file at 01803ec2.
const TESTS = ["bio", "report", "read-shape", "store", "rest", "truth", "k3d1-repro", "k3d2-points", "decisions"]
  .map((name) => `src/staff/${name}.test.ts`);
const of = (file, faults) => Object.fromEntries(Object.entries(faults)
  .map(([name, [from, to]]) => [name, { tests: TESTS, edits: [[`staff/${file}.ts`, from, to]] }]));
export const FAULTS = {
  ...of("report", {
    "b2-bio-of-the-deleted": ["person.handle === null || person.deletedByPerson ? \"\"", "person.handle === null ? \"\""],
    "b2-bio-of-the-old-account": ["\"SELECT bio FROM accounts WHERE id = $1\", [person.id]", "\"SELECT bio FROM accounts WHERE id = $1\", [found.target]"],
    "b2-earlier-without-bio": ["'close_account', 'empty_bio') ORDER BY n", "'close_account') ORDER BY n"],
    "b2-kept-is-now": ["keptBio: wrap(found.keptBio)", "keptBio: wrap(found.keptBio && bio)"],
  }),
  ...of("screens", {
    "b2-differ-swapped": ["reported.bio?.unframed === keptBio.unframed ? \"\" : \"not \"", "reported.bio?.unframed === keptBio.unframed ? \"not \" : \"\""],
    "b2-bio-raw": ["[\"Bio now:\", ...theirs(reported.bio)]", "[\"Bio now:\", reported.bio.unframed]"],
    "b2-kept-bio-raw": ["[\"Bio kept with this report:\", ...theirs(keptBio)]", "[\"Bio kept with this report:\", keptBio.unframed]"],
    "b2-hidden-is-none": ["...hidden ? [\"Bio now: not shown.\"]", "...hidden ? [\"Bio now: none.\"]"],
  }),
  ...of("decide", {
    "b2-any-text": ["bio = $2 AND bio <> ''", "($2::text IS NOT NULL) AND bio <> ''"],
    "b2-of-the-deleted": ["\n      AND NOT EXISTS (SELECT 1 FROM account_erasures WHERE account_id = $1) RETURNING id", " RETURNING id"],
    "b2-unlogged": ["    await writeStaffLog(db, { staff, action: \"empty_bio\", accountId: id });\n", ""],
    "b2-logged-old-account": ["action: \"empty_bio\", accountId: id }", "action: \"empty_bio\", accountId }"],
    "b2-changed-is-already": ["answer: empty ? \"already\" : \"changed\"", "answer: \"already\""],
  }),
  ...of("decisions", {
    "b2-bio-state-swapped": ["view.bioEmpty ? \"is empty\" : \"has other text\"", "view.bioEmpty ? \"has other text\" : \"is empty\""],
    "b2-newer-unsaid": ["    ...newerAccount ? [\"This is a newer account of the same phone.\"] : [],\n    \"About:\", ...nameOf(deciding, handle),\n    \"The bio", "    \"About:\", ...nameOf(deciding, handle),\n    \"The bio"],
    "b2-text-not-in-question": ["    \"The bio that is emptied:\", ...nameOf(deciding, bio),\n", ""],
  }),
};
