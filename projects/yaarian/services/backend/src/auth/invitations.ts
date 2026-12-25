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
  await db.query("INSERT INTO invitations (code_hash, expires_at) VALUES ($1, now() + make_interval(secs => $2))",
    [hashOf(code), validForSeconds]);
  return InvitationCode.parse(code);
}

/**
 * Uses the code up, in the caller's transaction: a rollback frees it again. One statement, so of two that come at once the
 * second waits for the first, and then finds it used. False for anything that is not an unused code in its time.
 */
export async function claimInvitation(db: Db, header: unknown): Promise<boolean> {
  const code = InvitationCode.safeParse(header);
  if (!code.success) return false;
  return Boolean(await one(db, `
    UPDATE invitations SET used_at = clock_timestamp()
    WHERE code_hash = $1 AND used_at IS NULL AND expires_at > clock_timestamp() RETURNING 1
  `, [hashOf(code.data)]));
}
