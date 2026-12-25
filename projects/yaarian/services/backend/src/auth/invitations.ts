// T-051 H10: invitation codes (packages/shared/src/access.ts). Only this file reads or writes the table, and only a code's
// hash ever goes to the database. Neither code nor hash is logged or put into an error.
import { createHash, randomBytes } from "node:crypto";

import { InvitationCode } from "@yaarian/shared";

import { one, type Db } from "../db.js";

// The alphabet of the contract. It has 32 characters, so the low five bits of a random byte choose without a skew.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // pragma: allowlist secret
const LENGTH = 16;

const hashOf = (code: string) => createHash("sha256").update(code).digest("hex");

/** Makes a code that is good for one account for `validForSeconds`, by the clock of the database. Returns it once. */
export async function createInvitation(db: Db, validForSeconds: number): Promise<InvitationCode> {
  if (!Number.isFinite(validForSeconds) || validForSeconds <= 0) throw new Error("invalid invitation lifetime");
  const code = [...randomBytes(LENGTH)].map((byte) => ALPHABET[byte % ALPHABET.length]).join("");
  // One reading of the clock, at this statement: now() would be the start of a transaction that may be long (F-T-051-228).
  await db.query(`INSERT INTO invitations (code_hash, created_at, expires_at)
    SELECT $1, made, made + make_interval(secs => $2) FROM (SELECT clock_timestamp() AS made) AS clock`,
  [hashOf(code), validForSeconds]);
  return InvitationCode.parse(code);
}

/**
 * Uses the code up by deleting it, so that nothing leads from a code to an account. It runs in the caller's transaction:
 * a rollback gives the code back. One statement, so of two that come at once the second waits for the first, and then finds
 * no code. False for anything that is not a code still good. The time is judged in RETURNING, which is worked out after a
 * wait: a WHERE is not judged again when the one ahead rolled back (F-T-051-81). A caller that gets false rolls back.
 */
export async function claimInvitation(db: Db, header: unknown): Promise<boolean> {
  const code = InvitationCode.safeParse(header);
  if (!code.success) return false;
  const claimed = await one<{ good: boolean }>(db,
    "DELETE FROM invitations WHERE code_hash = $1 RETURNING expires_at > clock_timestamp() AS good", [hashOf(code.data)]);
  return claimed?.good === true;
}
