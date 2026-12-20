import { projectConsentState, type CallConsentState, type FriendshipId } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { one } from "../db.js";
import type { FriendRow } from "../friends.js";

// Served watermark (D-093, docs/revision-design.md section 1): per viewer the last (revision, value) pair marked as
// sent. The current revision is derived, never stored: the served revision if the current value equals the served
// value, else served revision + 1. Every call below runs under both account locks (T-025 lock order: accounts first).
const MINE = 1;
const MUTUAL = 2;
const WARMED_UP = 4;

type Side = "a" | "b";
const COLUMNS = {
  a: { revision: "consent_served_revision_a", value: "consent_served_value_a" },
  b: { revision: "consent_served_revision_b", value: "consent_served_value_b" },
} as const;

/** The viewer's projection as the served value bits. */
export function consentBits(state: Pick<CallConsentState, "mine" | "mutual" | "warmedUp">): number {
  return (state.mine ? MINE : 0) | (state.mutual ? MUTUAL : 0) | (state.warmedUp ? WARMED_UP : 0);
}

/** Marks `value` as served to one side and returns its revision. Past the integer maximum the UPDATE fails, never wraps. */
export async function markServed(db: PoolClient, friendshipId: string, side: Side, value: number): Promise<number> {
  const { revision, value: served } = COLUMNS[side];
  const row = (await one<{ revision: number; value: number }>(db,
    `SELECT ${revision} AS revision, ${served} AS value FROM friendships WHERE id = $1`, [friendshipId]))!;
  if (row.value === value) return row.revision;
  const updated = await one<{ revision: number }>(db, `
    UPDATE friendships SET ${revision} = ${revision} + 1, ${served} = $2 WHERE id = $1 RETURNING ${revision} AS revision
  `, [friendshipId, value]);
  return updated!.revision;
}

/** Builds the viewer's consent view and marks it served in the caller's transaction. */
export async function servedConsentState(db: PoolClient, friendship: FriendRow, viewerId: string,
  viewerEnabled: boolean, friendEnabled: boolean, warmedUp: boolean): Promise<CallConsentState> {
  const state = projectConsentState(friendship.id as FriendshipId, viewerEnabled, friendEnabled, warmedUp);
  const side: Side = friendship.account_a === viewerId ? "a" : "b";
  return projectConsentState(friendship.id as FriendshipId, state.mine, friendEnabled, state.warmedUp,
    await markServed(db, friendship.id, side, consentBits(state)));
}
