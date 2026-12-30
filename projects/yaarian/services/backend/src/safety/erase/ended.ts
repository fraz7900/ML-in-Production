// T-052 F1: the single SQL definitions of `ended` and "ended for good" (e6-design section 2).
// Every later slice uses these expressions inside its SQL statement; nobody writes the condition twice.

/**
 * Earliest time the chat has ended for the viewer looking at `other` (SQL expressions: a friendship table alias and
 * the other person's account id). NULL means the chat is open. The viewer's own suspension does not count.
 */
export const endedAtSql = (friendship: string, other: string): string => `LEAST(
  ${friendship}.removed_at,
  (SELECT a.closed_at FROM accounts a WHERE a.id = ${other}),
  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${other}),
  (SELECT a.barred_at FROM accounts a WHERE a.id = ${other})
)`;

/**
 * Earliest time the chat has ended permanently for either side (never includes `barred_at`). NULL means the chat has
 * not ended for good. Only this allows erasing.
 */
export const endedForGoodAtSql = (friendship: string): string => `LEAST(
  ${friendship}.removed_at,
  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a),
  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_b),
  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}.account_a),
  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}.account_b)
)`;

/** T-052 S6a (F-T-052-941): the receipt's sign-in hash counts as left while it stands, expired or not. */
export const receiptHashLeftSql = (account: string): string =>
  `EXISTS (SELECT 1 FROM account_erasures e WHERE e.account_id = ${account} AND e.sign_in_hash IS NOT NULL)`;

/** `erase check`: the sign-in hashes that the small clean should have taken an hour ago. */
export const oldHashCountSql = `(SELECT count(*)::int FROM account_erasures
  WHERE sign_in_hash IS NOT NULL AND sign_in_kept_until < statement_timestamp() - interval '1 hour')`;

/** Scalar subquery reading the single stored cutoff line. */
export const eraseLineSql = "(SELECT line FROM erase_line WHERE id = 1)";

const requestUnknownSql = (request: string, line = eraseLineSql): string => `${request}.expires_at < ${line}`;
export const requestKnownSql = (request: string): string => `(${requestUnknownSql(request)}) IS NOT TRUE`;
/** `line`, here and below: only `erase dry-run` gives another one than the stored line. */
export const dueForRequestEraseSql = (request: string, line = eraseLineSql): string =>
  `(${requestUnknownSql(request, line)} AND ${request}.expires_at <= statement_timestamp() - interval '48 hours')`;

/**
 * True while a call is still known to the viewer (T-052 T2): not a friend call, or its pair is open for the viewer, or
 * the pair ended at or after `erase_line`. `call` is a calls table alias; the other person is the party who is not the
 * viewer. Without a line row, the call of an ended pair is not known, as for reports.
 */
export const callKnownSql = (call: string, viewer: string): string => {
  const other = `CASE WHEN ${call}.caller = ${viewer} THEN ${call}.callee ELSE ${call}.caller END`;
  return `(${call}.kind <> 'friend' OR EXISTS (SELECT 1 FROM
    (SELECT ${endedAtSql("f", other)} AS at FROM friendships f WHERE f.id = ${call}.friendship_id) ended
    WHERE ended.at IS NULL OR ended.at >= ${eraseLineSql}))`;
};

/**
 * True only when the pair ended for good before `erase_line` AND at least 48 hours before the database clock
 * at that statement (T-052 F6c, F-T-052-598). Uses `statement_timestamp()` (STABLE). Reports stay `ended < line`.
 */
export const dueForChatEraseSql = (friendship: string, line = eraseLineSql): string => {
  const ended = endedForGoodAtSql(friendship);
  return `(${ended} < ${line} AND ${ended} <= statement_timestamp() - interval '48 hours')`;
};

/** A chat that is late: the same for the word `erase_late` and for `erase check`. */
export const lateChatSql = (friendship: string, hours: number): string => `(${friendship}.chat_erased_at IS NULL
  AND ${endedForGoodAtSql(friendship)} < statement_timestamp() - interval '${hours} hours')`;

/** When an account was deleted: the earlier of asked and closed. NULL means that it was not. */
export const deletedAtSql = (account: string): string => `LEAST(
  ${account}.closed_at,
  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${account}.id)
)`;

// The deadline is 720 hours after the earlier end. Start 48 hours before it using both clocks.
// Without the singleton line the scalar subquery is null, and nothing is selected.
export const dueForProfileEraseSql = (account: string, line = "line"): string => `(${deletedAtSql(account)}
  <= (SELECT LEAST(${line} + interval '48 hours', statement_timestamp()) - interval '672 hours'
      FROM erase_line WHERE id = 1))`;

// T-052 S6b1: the narrowing asked before `ended`, which takes four look-ups for each row it is asked of. Every source of
// `endedForGoodAtSql` and of `deletedAtSql` stands here: a new source there needs its line here (loop-all.test.ts).
export const friendshipsOfSql = (accounts: string): string =>
  `SELECT id FROM friendships WHERE account_a IN (${accounts}) UNION SELECT id FROM friendships WHERE account_b IN (${accounts})`;
const deletedAccountsSql = "SELECT id FROM accounts WHERE closed_at IS NOT NULL UNION SELECT account_id FROM account_erasures";
export const endableFriendshipSql = (friendship: string): string => `${friendship}.id = ANY(ARRAY(
  SELECT id FROM friendships WHERE removed_at IS NOT NULL UNION ${friendshipsOfSql(deletedAccountsSql)}))`;
export const endableAccountSql = (account: string): string => `${account}.id = ANY(ARRAY(${deletedAccountsSql}))`;
