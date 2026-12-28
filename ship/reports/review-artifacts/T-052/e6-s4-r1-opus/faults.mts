// The reviewer's own faults, one at a time: exact text out, other text in.
const STEP = "safety/erase/consent-step.ts";
export const faults: Record<string, { file: string; from: string; to: string }> = {
  // The four places where "due" is asked.
  no_first_due: { file: STEP, from: "if (!await one(db, `SELECT 1 WHERE ${due}`, [friendshipId]))", to: "if (false)" },
  no_due_batches: { file: STEP, from: "WHERE t.friendship_id = $1 AND ${dueForChatEraseSql(\"f\")} ${only}", to: "WHERE t.friendship_id = $1 ${only}" },
  no_due_last_tables: { file: STEP, from: "WHERE friendship_id = $1 AND ${due}`", to: "WHERE friendship_id = $1`" },
  no_due_row: { file: STEP, from: "WHERE f.id = $1 AND ${dueForChatEraseSql(\"f\")} AND (${columnsLeftSql(\"f\")})", to: "WHERE f.id = $1 AND (${columnsLeftSql(\"f\")})" },
  // Locks and limits.
  shared_key: { file: STEP, from: "[pair.account_a, pair.account_b], \"exclusive\")", to: "[pair.account_a, pair.account_b], \"shared\")" },
  era_after_keys: { file: STEP, from: `    await readServingEra(db, processEra);
    const pair = await one<{ account_a: string; account_b: string }>(db,
      "SELECT account_a, account_b FROM friendships WHERE id = $1", [friendshipId]);
    if (!pair) return { status: "nothing_left", deleted: 0 };
    await lockPairKeys(db, [pair.account_a, pair.account_b], "exclusive");`, to: `    const pair = await one<{ account_a: string; account_b: string }>(db,
      "SELECT account_a, account_b FROM friendships WHERE id = $1", [friendshipId]);
    if (!pair) return { status: "nothing_left", deleted: 0 };
    await lockPairKeys(db, [pair.account_a, pair.account_b], "exclusive");
    await readServingEra(db, processEra);` },
  no_era_lock: { file: STEP, from: "await readServingEra(db, processEra);",
    to: "if (Number((await db.query(\"SELECT era FROM consent_era\")).rows[0].era) !== processEra) await readServingEra(db, processEra);" },
  no_lock_timeout: { file: STEP, from: "await db.query(`SET LOCAL lock_timeout = ${CONSENT_ERASE_LOCK_TIMEOUT_MS}`);", to: "" },
  no_total_budget: { file: STEP, from: ", transactionTimeoutMs: CONSENT_ERASE_BUDGET_MS }", to: " }" },
  // Batches and words.
  no_limit: { file: STEP, from: " LIMIT $2)", to: " LIMIT $2 * 100)" },
  writers_first: { file: STEP, from: "for (const { table, key, only } of BATCHES)", to: "for (const { table, key, only } of [...BATCHES].reverse())" },
  always_erased: { file: STEP, from: "changed ? \"erased\" : \"nothing_left\"", to: "\"erased\"" },
  rewrites_clean_row: { file: STEP, from: " AND (${columnsLeftSql(\"f\")})`", to: "`" },
  work_misses_one: { file: STEP, from: "${friendship}.${column} <> 0", to: "${friendship}.${column} > 1" },
  // The one line in the era.
  era_moves_erased: { file: "consent/era.ts", from: "WHERE EXISTS (SELECT 1 FROM consent_owners WHERE friendship_id = friendships.id)", to: "" },
  era_only_open: { file: "consent/era.ts", from: "WHERE EXISTS (SELECT 1 FROM consent_owners WHERE friendship_id = friendships.id)", to: "WHERE removed_at IS NULL" },
  // A new consent column of the friendship row, marked "goes" with the step "consent".
  map_goes_consent: { file: "safety/erase/map.ts", from: "\"Zero the ordering counters.\", undefined, \"consent\"],",
    to: "\"Zero the ordering counters.\", undefined, \"consent\"],\n      [[\"consent_new\"], \"goes\", \"A new consent column.\", undefined, \"consent\"]," },
};
