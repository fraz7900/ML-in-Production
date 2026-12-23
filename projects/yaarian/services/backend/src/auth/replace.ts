// T-048 S3a: registration, including that of a phone that already has an account. The phone may have lost its sign-in, so
// the old account is closed and a new one is made in one transaction. Closing an account its owner still wanted is the
// worst mistake here: one that was used is closed only when the request names it. Blocks are not copied to the new
// account yet (S3b), so this must not reach testers without S3b.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { RegisterResponse, newOpaqueId } from "@yaarian/shared";
import type { Pool, PoolClient } from "pg";

import { transactWithin } from "../budget.js";
import { DAY_MS } from "../config.js";
import { dbNow, lockAccountForStatus, one } from "../db.js";
import { HttpError } from "../http.js";

export const SESSION_TTL_SECONDS = (365 * DAY_MS) / 1000;
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
// For all attempts of one registration together, waiting for keys included: a replacement holds up others this long at most.
export const REGISTRATION_BUDGET_MS = 5_000;
const MAX_RESTARTS = 2;

export interface Registration {
  installHash: string;
  handle: string;
  clientVersion: string;
  termsVersion: string;
  // The value of the account the person agreed to give up, already checked for its form.
  closeAccount: string | undefined;
}
export type Outcome = { kind: "created"; response: RegisterResponse } | { kind: "confirm"; value: string };
interface Living { id: string; status: string; profile_set: boolean }

// What was read before the keys no longer holds: roll back, which frees them, and begin again.
class Restart extends Error {}

export async function registerAccount(pool: Pool, input: Registration, secret: string,
  budgetMs = REGISTRATION_BUDGET_MS): Promise<Outcome> {
  const deadline = Date.now() + budgetMs;
  for (let restarts = 0; restarts <= MAX_RESTARTS; restarts++) {
    try {
      return await transactWithin(pool, deadline - Date.now(), (db) => attempt(db, input, secret));
    } catch (error) {
      if (!(error instanceof Restart)) throw error;
    }
  }
  throw new HttpError(503, "internal");
}

// Only a living account keeps the hash of its phone, so there is at most one.
const findByPhone = (db: PoolClient, installHash: string) =>
  one<Living>(db, "SELECT id, status, profile_set FROM accounts WHERE install_hash = $1", [installHash]);

// Key order: (0, 0), then the old account's key, then its sign-ins, then account rows.
async function attempt(db: PoolClient, input: Registration, secret: string): Promise<Outcome> {
  let found = await findByPhone(db, input.installHash);
  if (!found) {
    const response = await insertAccount(db, input, null);
    if (response) return { kind: "created", response };
    // Two first registrations at once: the account that appeared meanwhile is the old one. Otherwise the handle is taken.
    found = await findByPhone(db, input.installHash);
    if (!found) throw new HttpError(409, "conflict");
  }
  // One replacement at a time.
  await db.query("SELECT pg_advisory_xact_lock(0, 0)");
  await lockAccountForStatus(db, found.id);
  const old = await findByPhone(db, input.installHash);
  if (old?.id !== found.id) throw new Restart();
  return replaceAccount(db, input, old, secret);
}

async function replaceAccount(db: PoolClient, input: Registration, old: Living, secret: string): Promise<Outcome> {
  if (old.status !== "active") throw new HttpError(403, "suspended");
  if (await accountUsed(db, old)) {
    const value = existingValue(secret, old.id);
    // Both are 43 characters: the route refused anything else.
    const named = input.closeAccount !== undefined && timingSafeEqual(Buffer.from(input.closeAccount), Buffer.from(value));
    if (!named) return { kind: "confirm", value };
  }
  await db.query("DELETE FROM sessions WHERE account_id = $1", [old.id]);
  // Saving a profile takes no key, so the row must still be what was judged above.
  const closed = await one<{ line_id: string }>(db, `
    UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(), install_hash = NULL,
      line_id = COALESCE(line_id, gen_random_uuid())
    WHERE id = $1 AND status = 'active' AND profile_set = $2 RETURNING line_id
  `, [old.id, old.profile_set]);
  if (!closed) throw new Restart();
  // The same phone may take its handle again: the closed account that holds it gets a name nobody can choose.
  await db.query(`
    UPDATE accounts SET handle = 'closed.' || id WHERE line_id = $1 AND status = 'closed' AND lower(handle) = lower($2)
  `, [closed.line_id, input.handle]);
  const response = await insertAccount(db, input, closed.line_id);
  // A stranger's handle: nothing is closed, and no value goes out, so the app says the handle is taken.
  if (!response) throw new HttpError(409, "conflict");
  return { kind: "created", response };
}

// Used: something of it reached other people. One rule, for the question here and for the limit of S3b. An account that
// only filed a report counts while the report is kept.
export async function accountUsed(db: PoolClient, account: { id: string; profile_set: boolean }): Promise<boolean> {
  if (account.profile_set) return true;
  const { used } = (await one<{ used: boolean }>(db, `
    SELECT EXISTS (SELECT 1 FROM friend_requests WHERE sender = $1)
      OR EXISTS (SELECT 1 FROM friend_requests WHERE recipient = $1 AND status IN ('accepted', 'declined'))
      OR EXISTS (SELECT 1 FROM reports WHERE reporter = $1) AS used
  `, [account.id]))!;
  return used;
}

// Not a plain digest of the id: others know account ids, and could test which account a phone has. Cursors sign a list
// that starts with a number, so the two uses of the secret cannot be mixed up.
const existingValue = (secret: string, accountId: string) =>
  createHmac("sha256", secret).update(JSON.stringify(["close-account", 1, accountId])).digest("base64url");

// The one place that inserts an account of a person. Undefined: the phone or the handle is taken.
async function insertAccount(db: PoolClient, input: Registration,
  lineId: string | null): Promise<RegisterResponse | undefined> {
  const accountId = newOpaqueId("acct");
  const sessionToken = `yr1_${randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date((await dbNow(db)).getTime() + SESSION_TTL_SECONDS * 1000);
  const inserted = await one(db, `
    INSERT INTO accounts (id, install_hash, handle, client_version, terms_version, declared_adult, line_id)
    VALUES ($1, $2, $3, $4, $5, true, $6) ON CONFLICT DO NOTHING RETURNING id
  `, [accountId, input.installHash, input.handle, input.clientVersion, input.termsVersion, lineId]);
  if (!inserted) return undefined;
  await db.query("INSERT INTO sessions VALUES ($1, $2, $3)", [digest(sessionToken), accountId, expiresAt]);
  return RegisterResponse.parse({
    accountId, handle: input.handle, sessionToken, expiresAt: expiresAt.toISOString(), ageAssurance: "declared",
  });
}
