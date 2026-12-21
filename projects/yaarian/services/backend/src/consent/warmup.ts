import type { WarmupPolicy } from "@yaarian/shared";

import { one, type Db } from "../db.js";

/**
 * The single warm-up projection (migration 020, `friendship_warmed`): not removed, and either persisted or warm by the
 * message-count / age predicate over the stored rows. Every consumer reads warm-up through this function or embeds the same
 * SQL function (`WARMED_SQL`), so none of them can disagree about a friendship that is warm but whose edge is not persisted yet.
 */
export async function warmedProjection(db: Db, friendshipId: string, policy: WarmupPolicy, now: Date): Promise<boolean> {
  const row = await one<{ warmed: boolean }>(db, "SELECT friendship_warmed($1, $2, $3, $4) AS warmed",
    [friendshipId, policy.minMessagesEach, policy.minAgeHours, now]);
  return row!.warmed;
}

/** The function call for embedding in a larger statement: `friendshipRef` is a SQL expression, `first` the first parameter index (two are used). */
export const warmedSql = (friendshipRef: string, first: number): string =>
  `friendship_warmed(${friendshipRef}, $${first}, $${first + 1}, clock_timestamp())`;

export const warmupArgs = (policy: WarmupPolicy): [number, number] => [policy.minMessagesEach, policy.minAgeHours];
