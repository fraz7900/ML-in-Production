import { one } from "../db.js";
/**
 * The single warm-up projection (migration 020, `friendship_warmed`): not removed, and either persisted or warm by the
 * message-count / age predicate over the stored rows. Every consumer reads warm-up through this function or embeds the same
 * SQL function (`warmedSql`), so none of them can disagree about a friendship that is warm but whose edge is not persisted yet.
 */
export async function warmedProjection(db, friendshipId, policy, now) {
    const row = await one(db, "SELECT friendship_warmed($1, $2, $3, $4) AS warmed", [friendshipId, policy.minMessagesEach, policy.minAgeHours, now]);
    return row.warmed;
}
/** The function call for embedding in a larger statement: `friendshipRef` is a SQL expression, `first` the first parameter index (two are used). */
export const warmedSql = (friendshipRef, first) => `friendship_warmed(${friendshipRef}, $${first}, $${first + 1}, clock_timestamp())`;
export const warmupArgs = (policy) => [policy.minMessagesEach, policy.minAgeHours];
