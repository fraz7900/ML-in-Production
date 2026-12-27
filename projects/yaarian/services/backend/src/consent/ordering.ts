import {
  OrderedConsentConflict, type OrderedConsentConflictReason, type OrderedConsentOffer, type OrderedConsentUpdate,
} from "@yaarian/shared";
import type { PoolClient } from "pg";

import { one } from "../db.js";
import { HttpError } from "../http.js";

/**
 * The W3 write-ordering decision of design #106 section 11 (T-030 slice 4; D-136, D-143). Nothing calls it from a route
 * yet (slice 6). It runs inside a consent transaction the caller already locked: the caller holds the pair keys of
 * docs/lock-coupling-design.md section 3 and calls `loadOrderedConsent` for the row locks, and this file takes no key.
 *
 * A refusal is a RESULT, not an exception, because the unseen and warm-up refusals must commit the writer's new `high`
 * and the decided op, and the caller must COMMIT whatever it returns. Nothing is echoed or delivered from here.
 */

/** What the caller knows about this request: the viewer, the friend, the server era and the warm-up snapshot (W5). */
export interface OrderedConsentScope {
  friendshipId: string;
  account: string;
  friend: string;
  era: number;
  warmedUp: boolean;
}

/** What `loadOrderedConsent` read, bound to the friendship and writer it was read for (F-T-030-862). */
export interface OrderedConsentRows {
  friendshipId: string;
  writer: string;
  ownVersion: number;
  high: number;
}

export type OrderedConsentDecision =
  | { kind: "applied"; offer: Omit<OrderedConsentOffer, "receipt">; high: number }
  | { kind: "refused"; conflict: OrderedConsentConflict };

/**
 * Level 8 of the lock order: the viewer's owner row `FOR UPDATE`, which serializes every writer of this owner, then this
 * writer's row `FOR UPDATE` if it exists. Both are held to COMMIT. A writer never seen before reads as zero and gets its
 * row only when a write is decided (W3 step 1 and 2), so an era, duplicate or sequence refusal creates nothing
 * (F-T-030-861). The friend's owner row is never locked.
 */
export async function loadOrderedConsent(db: PoolClient, scope: OrderedConsentScope, writer: string): Promise<OrderedConsentRows> {
  const { friendshipId, account } = scope;
  const owner = await one<{ own_version: string }>(db, `
    SELECT own_version::text FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE
  `, [friendshipId, account]);
  if (!owner) throw new HttpError(404, "not_found");
  const written = await one<{ high: string }>(db, `
    SELECT high::text FROM consent_writers WHERE friendship_id = $1 AND account_id = $2 AND writer = $3 FOR UPDATE
  `, [friendshipId, account, writer]);
  return { friendshipId, writer, ownVersion: Number(owner.own_version), high: Number(written?.high ?? 0) };
}

function conflict(scope: OrderedConsentScope, reason: OrderedConsentConflictReason, high: number, ownVersion: number) {
  const error = reason === "warmup" ? "not_warmed_up" : "conflict";
  return { kind: "refused", conflict: OrderedConsentConflict.parse({ error, reason, high, ownVersion, era: scope.era }) } as const;
}

async function consentOn(db: PoolClient, friendshipId: string, account: string): Promise<boolean> {
  return !!(await one(db, "SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [friendshipId, account]));
}

/**
 * An ON reads the friend's toggle and the friend's stamp in ONE statement (one snapshot, no friend row locked). When the pair is
 * mutual, the write records the stamp pair it saw (`reply_seen_a`, `reply_seen_b`) on its OWN owner row, so the notice job sends
 * this side no hint for that pair; no shared row is written (T-029 S2b, design section 3). Returns whether the pair is mutual.
 */
async function recordReplySeen(db: PoolClient, { friendshipId, account, friend }: OrderedConsentScope, ownStamp: string): Promise<boolean> {
  const peer = (await one<{ on: boolean; stamp: string | null; mine_is_a: boolean }>(db, `
    SELECT EXISTS (SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2) AS "on",
      (SELECT write_stamp::text FROM consent_owners WHERE friendship_id = $1 AND account_id = $2) AS stamp,
      (SELECT account_a = $3 FROM friendships WHERE id = $1) AS mine_is_a
  `, [friendshipId, friend, account]))!;
  if (!peer.on) return false;
  const [seenA, seenB] = peer.mine_is_a ? [ownStamp, peer.stamp] : [peer.stamp, ownStamp];
  await db.query("UPDATE consent_owners SET reply_seen_a = $3, reply_seen_b = $4 WHERE friendship_id = $1 AND account_id = $2",
    [friendshipId, account, seenA, seenB]);
  return true;
}

/** Steps 1-3 of W3, in order, for one write by one writer. Era, duplicate and sequence refusals change nothing. */
export async function decideOrderedConsent(db: PoolClient, scope: OrderedConsentScope, rows: OrderedConsentRows,
  update: OrderedConsentUpdate): Promise<OrderedConsentDecision> {
  const { friendshipId, account } = scope;
  const { writer, op, writeSeq, base, enabled } = update;
  const { ownVersion, high } = rows;
  // A caller bug, never a client error: the path/body match is the route's check (W3 step 1).
  if (rows.writer !== writer || rows.friendshipId !== friendshipId || update.friendshipId !== friendshipId) {
    throw new Error("consent_rows_mismatch");
  }
  if (update.era !== scope.era) return conflict(scope, "era", high, ownVersion);
  if (await one(db, "SELECT 1 FROM consent_ops WHERE friendship_id = $1 AND account_id = $2 AND writer = $3 AND op = $4",
    [friendshipId, account, writer, op])) return conflict(scope, "duplicate", high, ownVersion);
  if (writeSeq <= high) return conflict(scope, "sequence", high, ownVersion); // The OFF base is never compared.

  await db.query(`
    INSERT INTO consent_writers (friendship_id, account_id, writer, high) VALUES ($1, $2, $3, $4)
    ON CONFLICT (friendship_id, account_id, writer) DO UPDATE SET high = EXCLUDED.high
  `, [friendshipId, account, writer, writeSeq]);
  await db.query("INSERT INTO consent_ops (friendship_id, account_id, writer, op) VALUES ($1, $2, $3, $4)",
    [friendshipId, account, writer, op]);

  if (enabled) {
    const fenced = await one(db, `
      SELECT 1 FROM consent_writers WHERE friendship_id = $1 AND account_id = $2 AND writer <> $3 AND last_off > $4
    `, [friendshipId, account, writer, base]);
    if (base > ownVersion || fenced) return conflict(scope, "unseen", writeSeq, ownVersion);
    if (!scope.warmedUp) return conflict(scope, "warmup", writeSeq, ownVersion);
  }

  const wasEnabled = await consentOn(db, friendshipId, account);
  if (enabled) await db.query("INSERT INTO consents VALUES ($1, $2) ON CONFLICT DO NOTHING", [friendshipId, account]);
  else await db.query("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [friendshipId, account]);
  const next = ownVersion + 1;
  const own = await one<{ stamp: string }>(db, `
    UPDATE consent_owners SET own_version = $3, write_stamp = write_stamp + $4
    WHERE friendship_id = $1 AND account_id = $2 RETURNING write_stamp::text AS stamp
  `, [friendshipId, account, next, Number(wasEnabled !== enabled)]);
  if (!own) throw new HttpError(404, "not_found");
  if (!enabled) {
    await db.query("UPDATE consent_writers SET last_off = $4 WHERE friendship_id = $1 AND account_id = $2 AND writer = $3",
      [friendshipId, account, writer, next]);
  }
  const mutual = enabled && await recordReplySeen(db, scope, own.stamp);
  return {
    kind: "applied", high: writeSeq,
    offer: { friendshipId, mine: enabled, mutual, warmedUp: scope.warmedUp, era: scope.era, ownVersion: next },
  };
}
