// name: { tests: [files under src/], edits: [[file under src, text that occurs once, replacement], ...] }
const ROUTES = "talk/routes.ts";
const READS = "talk/reads.ts";
const FACTS = "talk/facts.ts";
const SETTINGS = ["src/talk/settings.test.ts"];
const HIDDEN = ["src/talk/facts.test.ts", "src/talk/reads.test.ts"];
export const FAULTS = {
  // The write.
  writeNoStatus: { tests: SETTINGS, edits: [[ROUTES, "WHERE id = $1 AND status = 'active'\n    RETURNING id", "WHERE id = $1\n    RETURNING id"]] },
  readNoStatus: { tests: SETTINGS, edits: [[READS, "WHERE a.id = $1 AND a.status = 'active'", "WHERE a.id = $1"]] },
  alsoReceiving: { tests: SETTINGS, edits: [[ROUTES, "SET practice_requests = $2 WHERE", "SET practice_requests = $2, receive_calls = $2 WHERE"]] },
  sharedLimit: { tests: SETTINGS, edits: [[ROUTES, "rate.check(\"talkSettings\", me)", "rate.check(\"talkActions\", me)"]] },
  storable: { tests: SETTINGS, edits: [[ROUTES, "app.put(\"/v1/me/practice\", noStore, async", "app.put(\"/v1/me/practice\", async"]] },
  onlyWhenOpen: { tests: SETTINGS, edits: [[ROUTES, "    return storeSettings(pool, me, settings);",
    "    if ((await ownState(pool, me)).state !== \"ready\") throw new HttpError(409, \"practice_off\");\n    return storeSettings(pool, me, settings);"]] },
  limitBeforeForm: { tests: SETTINGS, edits: [[ROUTES, "const settings = parse(PracticeSettings, http.body);\n    await rate.check(\"talkSettings\", me);",
    "await rate.check(\"talkSettings\", me);\n    const settings = parse(PracticeSettings, http.body);"]] },
  endsShown: { tests: SETTINGS, edits: [[ROUTES, "  return ownState(db, me);",
    "  await db.query(\"UPDATE talk_requests SET status = 'withdrawn_switch', closed_at = clock_timestamp() WHERE recipient = $1 AND status = 'pending' AND NOT $2\", [me, requestsOn]);\n  return ownState(db, me);"]] },
  // The facts.
  askersSwitch: { tests: [...HIDDEN, ...SETTINGS], edits: [[FACTS, "SELECT practice_requests FROM them", "SELECT practice_requests FROM me"]] },
  notRead: { tests: [...HIDDEN, ...SETTINGS], edits: [[FACTS, "calleeTakesRequests: row.calleeTakesRequests", "calleeTakesRequests: true"]] },
  friendsPass: { tests: [...HIDDEN, ...SETTINGS], edits: [[FACTS, "COALESCE((SELECT practice_requests FROM them), true) AS",
    "(COALESCE((SELECT practice_requests FROM them), true) OR EXISTS (SELECT 1 FROM friendships WHERE removed_at IS NULL AND account_a = LEAST($1, $2) AND account_b = GREATEST($1, $2))) AS"]] },
  badTold: { tests: [...HIDDEN, ...SETTINGS], edits: [[FACTS, "calleeTakesRequests: { hidden: true, good: true }", "calleeTakesRequests: { hidden: true, good: false }"]] },
  ownFactAtAsk: { tests: [...HIDDEN, ...SETTINGS], edits: [[FACTS, "restricted: row.askerRestricted, emailConfirmed: row.askerConfirmed,",
    "restricted: row.askerRestricted || !row.calleeTakesRequests, emailConfirmed: row.askerConfirmed,"]] },
  acceptCares: { tests: SETTINGS, edits: [[FACTS, "${kindEnabledSql} AS \"kindEnabled\", ${restricted(\"$1\")} AS \"askerRestricted\", ${restricted(\"$2\")} AS restricted,",
    "${kindEnabledSql} AS \"kindEnabled\", ${restricted(\"$1\")} AS \"askerRestricted\", (${restricted(\"$2\")} OR NOT me.practice_requests) AS restricted,"]] },
  // The create decides by what it read before its waits.
  factsBefore: { tests: ["src/talk/routes.test.ts"], edits: [[ROUTES, "  await lockPairKeys(db, [ask.me, ask.to], \"shared\");\n  await lockTalkKeys",
    "  const facts0 = await readFacts(db, ask, config);\n  await lockPairKeys(db, [ask.me, ask.to], \"shared\");\n  await lockTalkKeys"],
  [ROUTES, "  const facts = await readFacts(db, ask, config);\n",
    "  const late = await readFacts(db, ask, config);\n  const facts = { ...late, pair: { ...late.pair, calleeTakesRequests: facts0.pair.calleeTakesRequests } };\n"]] },
  // A new account on the same phone keeps the switch of the old one (the text says it does not).
  carriedOver: { tests: ["src/auth/replace.test.ts", ...SETTINGS], edits: [["auth/replace.ts", "  await carryOver(db, old.id, response.accountId);",
    "  await carryOver(db, old.id, response.accountId);\n  await db.query(\"UPDATE accounts SET practice_requests = false WHERE id = $1\", [response.accountId]);"]] },
  // S6f points.
  createdNotClosed: { tests: ["src/talk/retention.test.ts"], edits: [["talk/retention.ts", "r.closed_at <=", "r.created_at <="]] },
  hoursIgnored: { tests: ["src/talk/retention.test.ts"], edits: [["talk/retention.ts", "$1 * interval '1 hour'", "($1::int * 0 + 24) * interval '1 hour'"]] },
  appPasses24: { tests: ["src/talk/retention.test.ts"], edits: [["app.ts", "deleteOldTalkRequests(maintenancePool, config.TALK_REQUEST_RETENTION_HOURS)",
    "deleteOldTalkRequests(maintenancePool, 24)"]] },
};
