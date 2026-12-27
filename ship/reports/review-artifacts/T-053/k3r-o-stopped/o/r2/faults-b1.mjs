// Faults in T-055 b1; `from` stands exactly once in the file at 6296d1a4.
const TESTS = ["src/bio-opener.test.ts"];
const MORE = [...TESTS, "src/report-evidence-migration.test.ts", "src/staff/store-migration.test.ts"];
const of = (tests, file, faults) => Object.fromEntries(Object.entries(faults)
  .map(([name, [from, to]]) => [name, { tests, edits: [[file, from, to]] }]));

export const FAULTS = {
  ...of(TESTS, "profiles.ts", {
    "old-bio-throws": ["...StoredBio.safeParse(bio).success && { bio }", "...bio !== \"\" && { bio: StoredBio.parse(bio.slice(0, 160)) }"],
    "own-bio-missing": ["return cardOf(card);", "return cardOf({ ...card, bio: \"\" });"],
    "written-bio-not-told": ["`, [id, body.interests, body.languages, body.bio === null ? \"\" : body.bio]);\n    if (!row) throw new HttpError(401, \"unauthorized\");\n    return cardOf(row);",
      "`, [id, body.interests, body.languages, body.bio === null ? \"\" : body.bio]);\n    if (!row) throw new HttpError(401, \"unauthorized\");\n    return cardOf({ ...row, bio: \"\" });"],
    "null-is-no-key": ["body.bio === null ? \"\" : body.bio", "body.bio"],
    "no-key-empties": ["body.bio === null ? \"\" : body.bio", "body.bio ?? \"\""],
    "profile-of-anybody": ["FROM accounts WHERE id = $2 AND ${VISIBLE}", "FROM accounts WHERE id = $2 AND (true OR ${VISIBLE})"],
    "found-anybody": ["WHERE id <> $1 AND ${VISIBLE}", "WHERE id <> $1 AND profile_set AND (true OR ${VISIBLE})"],
    "limit-for-everybody": ["if (body.bio !== undefined) await rate.check", "await rate.check"],
    "limit-of-one-subject": ["rate.check(\"bioWrites\", id)", "rate.check(\"bioWrites\", \"all\")"],
    "limit-not-for-null": ["if (body.bio !== undefined) await", "if (body.bio) await"],
  }),
  ...of(TESTS, "limits.ts", {
    "limit-by-the-minute": ["accountDeletion: 3_600, bioWrites: 3_600", "accountDeletion: 3_600"],
  }),
  ...of(TESTS, "friends.ts", {
    "asked-by-the-other": ["? [row.sender, row.intro_prompt_id", "? [row.recipient, row.intro_prompt_id"],
    "hello-opens-too": ["?.kind === \"question\"", "!== undefined"],
    "unknown-prompt-throws": ["const opener = FriendshipOpener.safeParse({", "const opener = { success: true as const, data: FriendshipOpener.parse({"],
    "opener-for-the-asker": ["...openerOf({ opener_asked_by, opener_prompt_id, opener_language, opener_interest }) })", "...opener_asked_by === me ? openerOf({ opener_asked_by, opener_prompt_id, opener_language, opener_interest }) : {} })"],
    "opener-language-lost": ["? [row.sender, row.intro_prompt_id, row.intro_language, row.intro_interest]", "? [row.sender, row.intro_prompt_id, null, null]"],
  }),
  ...of(MORE, "safety/routes.ts", {
    "bio-of-the-reporter": ["FROM accounts WHERE id = $3 AND $4::text = 'profile'", "FROM accounts WHERE id = $2 AND $4::text = 'profile'"],
    "bio-with-every-context": ["WHERE id = $3 AND $4::text = 'profile'", "WHERE id = $3 AND $4::text IS NOT NULL"],
    "bio-with-a-call": ["WHERE id = $3 AND $4::text = 'profile'", "WHERE id = $3 AND $4::text IN ('profile', 'call')"],
    "no-bio-kept": ["(SELECT NULLIF(bio, '') FROM accounts WHERE id = $3 AND $4::text = 'profile')", "(SELECT NULL::text FROM accounts WHERE id = $3 AND $4::text = 'profile')"],
  }),
};
FAULTS["unknown-prompt-throws"].edits.push(["friends.ts", "...row.opener_interest !== null && { introInterest: row.opener_interest } });",
  "...row.opener_interest !== null && { introInterest: row.opener_interest } }) };"]);
