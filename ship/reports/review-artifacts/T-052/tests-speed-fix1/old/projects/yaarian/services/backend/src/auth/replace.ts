// T-048 S3: registration, including that of a phone that already has an account. The phone may have lost its sign-in, so
// the old account is closed and a new one is made in one transaction. Closing an account its owner still wanted is the
// worst mistake here: one that was used is closed only when the request names it. The second worst is that a blocked
// person comes back: blocks and restrictions go on to the new account.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { RegisterResponse, newOpaqueId } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { Admission } from "../admission.js";
import { DAY_MS } from "../config.js";
import { dbNow, lockAccountForStatus, one, type AccountKey, type Db } from "../db.js";
import { change, type Deliver } from "../delivery.js";
import { HttpError } from "../http.js";
import type { Services } from "../services.js";
import { closeAccount } from "./close-account.js";
import { deadlineAfter, remainingMs } from "./deadline.js";
import { claimInvitation } from "./invitations.js";

export const SESSION_TTL_SECONDS = (365 * DAY_MS) / 1000;
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
// For all attempts of one registration together, waiting for keys included: a replacement holds up others this long at most.
export const REGISTRATION_BUDGET_MS = 5_000;
const MAX_RESTARTS = 2;
// At most this many replacements of one server hold a database connection at a time (F-T-048-122).
const REPLACEMENT_SLOTS = 2;
// A phone that has this many used accounts made within this many days makes no further one (D-350).
const USED_ACCOUNTS_LIMIT = 3;
const LIMIT_WINDOW_DAYS = 30;

export interface Registration {
  installHash: string;
  handle: string;
  clientVersion: string;
  termsVersion: string;
  // The value of the account the person agreed to give up, already checked for its form.
  closeAccount: string | undefined;
  // The header as it came: only a phone without a living account has it looked at.
  invitation?: unknown;
}
export type Outcome = { kind: "created"; response: RegisterResponse } | { kind: "confirm"; value: string };
interface Living { id: string; status: string; profile_set: boolean }

// What was read before the keys no longer holds: roll back, which frees them, and begin again.
class Restart extends Error {}
// The phone has an account: replacements wait for each other, and must not take all connections while they do.
class NeedsSlot extends Error {}

// The registrations of one server. Events go out after the commit only, when the keys are free again. `signal` is that of
// the client: one that has gone no longer waits for a slot.
export function registrar(services: Services) {
  const slots = new Admission(REPLACEMENT_SLOTS);
  return async (input: Registration, signal: AbortSignal, budgetMs = REGISTRATION_BUDGET_MS): Promise<Outcome> => {
    const deadline = deadlineAfter(budgetMs);
    let release: (() => void) | undefined;
    try {
      for (let restarts = 0; restarts <= MAX_RESTARTS;) {
        const slotted = release !== undefined;
        try {
          return await change(services.pool, (db, deliver) => attempt({ db, deliver, services, slotted }, input),
            Math.floor(remainingMs(deadline)));
        } catch (error) {
          // A phone with an account: wait for a slot without a connection, then read everything again.
          if (error instanceof NeedsSlot) release = await slots.acquire("replacement", signal, deadline);
          else if (error instanceof Restart) restarts++;
          else throw error;
        }
      }
      throw new HttpError(503, "internal");
    } finally {
      release?.();
    }
  };
}

// One transaction of a registration: its connection, what it sends after the commit, and whether it may replace.
interface Attempt { db: PoolClient; deliver: Deliver; services: Services; slotted: boolean }

// Only a living account keeps the hash of its phone, so there is at most one.
const findByPhone = (db: PoolClient, installHash: string) =>
  one<Living>(db, "SELECT id, status, profile_set FROM accounts WHERE install_hash = $1", [installHash]);

// Key order (replacement): (0, 0), then the old account's key, then its sign-ins, then account rows.
// Key order (linked code, phone without an account): code row, then the named account's key, then that of the newest
// account of its line (both exclusive, ascending by lock_seq), then rows; no (0, 0).
// Nobody takes an account key and then waits on a code row: makeInvitation inserts a new row under the key, which waits for nobody.
async function attempt(tx: Attempt, input: Registration): Promise<Outcome> {
  const { db, services: { config } } = tx;
  let found = await findByPhone(db, input.installHash);
  let claimed = false;
  let linkedTo: string | null = null;
  if (!found && config.INVITATION_REQUIRED) {
    const result = await claimInvitation(db, input.invitation);
    if (!result.ok) {
      // The same registration, sent twice at once: the other one has used the code, and the phone has its account now.
      // Begin again then: the refused claim may have deleted an expired code, which must never commit (F-T-051-226).
      if (!(await findByPhone(db, input.installHash))) throw new HttpError(403, "invitation_required");
      throw new Restart();
    }
    claimed = true;
    linkedTo = result.afterAccountId;
  }
  if (!found) {
    if (linkedTo !== null) return { kind: "created", response: await rejoin(db, input, linkedTo) };
    const response = await insertAccount(db, input, null);
    if (response) return { kind: "created", response };
    // Two first registrations at once: the account that appeared meanwhile is the old one. Otherwise the handle is taken.
    found = await findByPhone(db, input.installHash);
    if (!found) throw new HttpError(409, "conflict");
    // A phone with an account needs no code: begin again, so that the one claimed here is not used up.
    if (claimed) throw new Restart();
  }
  if (!tx.slotted) throw new NeedsSlot();
  // One replacement at a time.
  await db.query("SELECT pg_advisory_xact_lock(0, 0)");
  const key = await lockAccountForStatus(db, found.id);
  const old = await findByPhone(db, input.installHash);
  if (!key || old?.id !== found.id) throw new Restart();
  return replaceAccount(tx, input, old, key);
}

const nobodyLiving = (db: PoolClient, lineId: string) =>
  one(db, "SELECT 1 FROM accounts WHERE line_id = $1 AND status <> 'closed'", [lineId]).then((row) => !row);

// The registration with a linked code. The code names the newest closed account of the time it was made, so the line is
// looked at again here: a new account never knows fewer blocks and restrictions than the newest closed account of its
// line (F-T-053-531). Suspended or banned is not closed, and is refused as a living one is; the code stays.
async function rejoin(db: PoolClient, input: Registration, linkedTo: string): Promise<RegisterResponse> {
  const refused = () => new HttpError(403, "invitation_required");
  if (!await lockAccountForStatus(db, linkedTo)) throw refused();
  const old = await one<{ status: string; line_id: string | null }>(db,
    "SELECT status, line_id FROM accounts WHERE id = $1", [linkedTo]);
  if (old?.status !== "closed") throw refused();
  const lineId = old.line_id ?? (await one<{ line_id: string }>(db,
    "UPDATE accounts SET line_id = COALESCE(line_id, gen_random_uuid()) WHERE id = $1 RETURNING line_id", [linkedTo]))!.line_id;
  const newest = async () => (await one<{ id: string }>(db,
    "SELECT id FROM accounts WHERE line_id = $1 ORDER BY lock_seq DESC LIMIT 1", [lineId]))!.id;
  const seen = await newest();
  if (seen !== linkedTo && !await lockAccountForStatus(db, seen)) throw new Restart();
  if (!await nobodyLiving(db, lineId)) {
    // Another code of this line, sent by the same phone, got there first: begin again, the phone has its account.
    if (await findByPhone(db, input.installHash)) throw new Restart();
    throw refused();
  }
  // A newer one has come and gone while the key was waited for.
  if (await newest() !== seen) throw new Restart();
  return succeed(db, input, seen, lineId);
}

async function replaceAccount(tx: Attempt, input: Registration, old: Living, key: AccountKey): Promise<Outcome> {
  const { db, services: { config } } = tx;
  if (old.status !== "active") throw new HttpError(403, "suspended");
  const { used, recent } = await accountUsage(db, old.id);
  // Before the question, so that nobody is asked to give an account up and then refused.
  if (recent >= USED_ACCOUNTS_LIMIT) throw new HttpError(429, "rate_limited");
  if (used) {
    const value = existingValue(config.DISCOVERY_CURSOR_SECRET, old.id);
    // Both are 43 characters: the route refused anything else.
    const named = input.closeAccount !== undefined && timingSafeEqual(Buffer.from(input.closeAccount), Buffer.from(value));
    if (!named) return { kind: "confirm", value };
  }
  let response: RegisterResponse | undefined;
  // Saving a profile takes no key, so the row must still be what was judged above.
  const closed = await closeAccount(tx, key, {
    onlyIf: { activeWithProfileSet: old.profile_set }, heldCall: "skip", mark: "none", erase: "nothing",
    between: async (lineId) => { response = await succeed(db, input, old.id, lineId); },
  });
  if (!closed) throw new Restart();
  return { kind: "created", response: response! };
}

// The new account of the line, made while the old one is closed and before anything of it is ended.
async function succeed(db: PoolClient, input: Registration, oldId: string, lineId: string): Promise<RegisterResponse> {
  // The same phone may take its handle again: the closed account that holds it gets a name nobody can choose.
  await db.query(`
    UPDATE accounts SET handle = 'closed.' || id WHERE line_id = $1 AND status = 'closed' AND lower(handle) = lower($2)
  `, [lineId, input.handle]);
  const response = await insertAccount(db, input, lineId);
  // A stranger's handle: nothing is closed, and no value goes out, so the app says the handle is taken.
  // The line's own index refuses a second living account: that is no taken handle (F-T-053-535).
  if (!response) {
    // Another code on the same phone won the race: look at the phone again instead of reporting handle taken (F-T-053-661).
    if (await findByPhone(db, input.installHash)) throw new Restart();
    throw await nobodyLiving(db, lineId) ? new HttpError(409, "conflict") : new HttpError(403, "invitation_required");
  }
  await carryOver(db, oldId, response.accountId);
  return response;
}

// What protects people goes on with the phone (D-349, D-350): blocks against the old account and its own, and its
// restrictions with their end. Both halves of the blocks, as the user decided in D-356 (D-367).
async function carryOver(db: PoolClient, from: string, to: string): Promise<void> {
  await db.query(`
    INSERT INTO blocks (blocker, target)
    SELECT blocker, $2::text FROM blocks WHERE target = $1
    UNION SELECT $2::text, target FROM blocks WHERE blocker = $1
  `, [from, to]);
  await db.query(`
    INSERT INTO call_kind_restrictions (account_id, kind, restricted_until)
    SELECT $2, kind, restricted_until FROM call_kind_restrictions WHERE account_id = $1
  `, [from, to]);
}

// Used: something of it reached other people. One rule, for the question and for the limit. For a closed account a
// declined request does not count: closing declines what it had received, and an account that only declined or blocked
// reached nobody, which is what the limit is about. A held request never reached its recipient, also when their own
// block has declined it since. A report counts while it is kept.
// Rank the profile and request facts for account alias a. Reports are deliberately absent from this lasting mark.
export const observedUseRankSql = `CASE
  WHEN a.profile_set OR EXISTS (SELECT 1 FROM friend_requests r WHERE r.sender = a.id)
    OR EXISTS (SELECT 1 FROM friend_requests r WHERE r.recipient = a.id AND NOT r.held AND r.status = 'accepted') THEN 3
  WHEN a.status <> 'closed'
    AND EXISTS (SELECT 1 FROM friend_requests r WHERE r.recipient = a.id AND NOT r.held AND r.status = 'declined') THEN 2
  ELSE 1 END`;
const USED = `((${observedUseRankSql}) > 1 OR a.used = 'reached' OR (a.used = 'answered' AND a.status <> 'closed')
  OR EXISTS (SELECT 1 FROM reports p WHERE p.reporter = a.id))`;

// Whether `id` is used, and how many used accounts its line has made within the days of the limit, itself included.
// Accounts from before created_at existed (023) have none, and do not count.
export async function accountUsage(db: Db, id: string): Promise<{ used: boolean; recent: number }> {
  return (await one<{ used: boolean; recent: number }>(db, `
    SELECT bool_or(a.id = $1 AND ${USED}) AS used,
      (count(*) FILTER (WHERE a.created_at > now() - make_interval(days => $2) AND ${USED}))::int AS recent
    FROM accounts a WHERE a.id = $1 OR a.line_id = (SELECT line_id FROM accounts WHERE id = $1)
  `, [id, LIMIT_WINDOW_DAYS]))!;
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
