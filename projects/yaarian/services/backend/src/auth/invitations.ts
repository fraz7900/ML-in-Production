// T-051 H10: invitation codes (packages/shared/src/access.ts). Only this file reads or writes the table, and only a code's
// hash ever goes to the database. Neither code nor hash is logged or put into an error.
import { createHash, randomBytes } from "node:crypto";

import { InvitationCode } from "@yaarian/shared";

import { one, transact, type Db } from "../db.js";
import type { Pool } from "pg";

// The alphabet of the contract. It has 32 characters, so the low five bits of a random byte choose without a skew.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // pragma: allowlist secret
const LENGTH = 16;

const hashOf = (code: string) => createHash("sha256").update(code).digest("hex");

/** Makes a code that is good for one account for `validForSeconds`, by the clock of the database. Returns it once. */
export async function createInvitation(db: Db, validForSeconds: number, afterAccountId?: string): Promise<InvitationCode> {
  if (!Number.isFinite(validForSeconds) || validForSeconds <= 0) throw new Error("invalid invitation lifetime");
  const code = [...randomBytes(LENGTH)].map((byte) => ALPHABET[byte % ALPHABET.length]).join("");
  // One reading of the clock, at this statement: now() would be the start of a transaction that may be long (F-T-051-228).
  await db.query(`INSERT INTO invitations (code_hash, created_at, expires_at, after_account_id)
    SELECT $1, made, made + make_interval(secs => $2), $3 FROM (SELECT clock_timestamp() AS made) AS clock`,
  [hashOf(code), validForSeconds, afterAccountId ?? null]);
  return InvitationCode.parse(code);
}

export type ClaimedInvitation = { ok: true; afterAccountId: string | null } | { ok: false };

/**
 * Uses the code up by deleting it, so that nothing leads from a code to an account. It runs in the caller's transaction:
 * a rollback gives the code back. One statement, so of two that come at once the second waits for the first, and then finds
 * no code. `{ ok: false }` for anything that is not a code still good. The time is judged in RETURNING, which is worked out
 * after a wait: a WHERE is not judged again when the one ahead rolled back (F-T-051-81). A caller that gets `ok: false` rolls back.
 */
export async function claimInvitation(db: Db, header: unknown): Promise<ClaimedInvitation> {
  const code = InvitationCode.safeParse(header);
  if (!code.success) return { ok: false };
  const claimed = await one<{ good: boolean; after_account_id: string | null }>(db,
    "DELETE FROM invitations WHERE code_hash = $1 RETURNING expires_at > clock_timestamp() AS good, after_account_id",
    [hashOf(code.data)]);
  if (claimed?.good !== true) return { ok: false };
  return { ok: true, afterAccountId: claimed.after_account_id };
}

// T-052 S6a (F-T-052-906, 940): a code still in its time does not hold up the end of the erasing: it holds only the id of
// the shell, which stays, and it ends by itself. One that ended over 25 hours ago counts: the small clean takes it after
// 24, so the clean has fallen behind.
export const linkedCodeLeftSql = (account: string): string => `EXISTS (SELECT 1 FROM invitations i
  WHERE i.after_account_id = ${account} AND i.expires_at < statement_timestamp() - interval '25 hours')`;

/**
 * Deletes up to `limit` invitation codes (including linked `after_account_id` ones) that expired at least 24 hours ago
 * by the database clock. Uses FOR UPDATE SKIP LOCKED so a concurrent claim is never harmed or delayed.
 */
export async function deleteExpiredInvitations(
  pool: Pool,
  limit = 500,
  lockTimeoutMs = 250,
  budgetMs = 1_000,
): Promise<number> {
  return transact(pool, async (db) => {
    await db.query(`SET LOCAL lock_timeout = ${lockTimeoutMs}`);
    const deleted = await db.query(
      `WITH victim AS (
         SELECT code_hash
         FROM invitations
         WHERE expires_at <= clock_timestamp() - interval '24 hours'
         LIMIT $1
         FOR UPDATE SKIP LOCKED
       )
       DELETE FROM invitations i
       USING victim
       WHERE i.code_hash = victim.code_hash`,
      [limit],
    );
    return deleted.rowCount ?? 0;
  }, { statementTimeoutMs: budgetMs });
}
