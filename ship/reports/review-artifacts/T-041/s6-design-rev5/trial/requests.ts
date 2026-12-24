// Prototype of S6's create, accept and the two other actions (design sections 8 and 9), with the real key helpers of
// f96cd1d4. No events and no contract types. `Order` chooses how a create locks:
//   rev4      pair key exclusive, own rows tidied with SKIP LOCKED, facts, insert
//   keys      the two talk keys before the facts, the rest as rev4 (ruling 1 taken by the letter)
//   rev5      the two talk keys, then WAIT for the rows the insert can meet, then facts, tidy, insert
//   unordered rev5 with the talk keys in the order asker, asked: the mutant that must deadlock
import { randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool, PoolClient } from "pg";

import { acceptDigest } from "../server-copy/services/backend/src/calls/accept-session.js";
import { blocked, lineBlockedSql, lockPairKeys, lockTalkKeys, one, shownSql, transact } from "../server-copy/services/backend/src/db.js";
import { sweepTalkRequests } from "../server-copy/services/backend/src/talk/end.js";

export type Order = "rev4" | "keys" | "rev5" | "unordered";
export interface Who { id: string; tokenHash: string }
export interface Limits { perDay: number; perPerson: number; openFor: number; shownPerDay: number }
export const LIMITS: Limits = { perDay: 20, perPerson: 2, openFor: 5, shownPerDay: 30 };
export interface Ask {
  by: Who; to: string; key?: string; ttlMs?: number; limits?: Limits;
  /** Trial only: seconds spent after each row that is locked, and a wait between the facts and the insert. */
  rowPause?: number; beforeInsert?: () => Promise<void>;
}
export type Created = { id: string; held: boolean; repeat?: boolean } | { refused: string };

class Refused extends Error {
  constructor(readonly word: string) { super(word); }
}
const answer = async <T>(work: Promise<T>): Promise<T | { refused: string }> => {
  try {
    return await work;
  } catch (error) {
    if (error instanceof Refused) return { refused: error.word };
    throw error;
  }
};

// After the facts nothing may wait: whatever does is stopped after this time and shows as 55P03.
const NO_WAIT_MS = 100;
// How long a create waits for the talk keys and for its rows, ALL TOGETHER; then 503, and the app may ask again with the
// same key. lock_timeout alone counts anew for each lock and each holder (F-T-030-1141), so statement_timeout goes with it,
// and both get what is left of the time, as in budget.ts.
export const TALK_WAIT_MS = 2_000;
const GAVE_UP = ["55P03", "57014"];
function within(db: PoolClient, budgetMs: number): PoolClient {
  const deadline = Date.now() + budgetMs;
  const query = async (text: string, values?: unknown[]) => {
    const left = Math.ceil(deadline - Date.now());
    if (left < 1) throw new Refused("503");
    await db.query("SELECT set_config('lock_timeout', $1, true), set_config('statement_timeout', $1, true)", [`${left}ms`]);
    return db.query(text, values);
  };
  return Object.create(db, { query: { value: query } }) as PoolClient;
}
// Every row that the insert can collide with: the asker's own open one, and one from the asked person to the asker.
// Revision 5 leaves out a HELD one from the asked person: it is not in the pair index, and must not make the asker wait.
const colliding = (waits: boolean) => `status = 'pending' AND (requester = $1 OR (requester = $2 AND recipient = $1 ${waits ? "AND NOT held" : ""}))`;

interface Facts {
  now: string; signedIn: boolean; enabled: boolean; meBarred: boolean; meConfirmed: boolean; meBusy: boolean; meOpen: boolean;
  askedByThem: boolean; today: number; toThem: number; themVisible: boolean; themBusy: boolean; themOff: boolean;
  themBarred: boolean; themConfirmed: boolean; themOpen: number; themToday: number; oldBlock: boolean;
}
const barred = (who: string) => `EXISTS (SELECT 1 FROM call_kind_restrictions WHERE account_id = ${who} AND kind = 'practice'
  AND (restricted_until IS NULL OR restricted_until > t.now))`;
const busy = (who: string) => `EXISTS (SELECT 1 FROM calls WHERE state IN ('ringing','accepted') AND ${who} IN (caller, callee))`;
const FACTS = `WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now),
  mine AS (SELECT id FROM accounts WHERE id = $1 OR line_id = (SELECT line_id FROM accounts WHERE id = $1)),
  sent AS (SELECT recipient, status FROM talk_requests, t WHERE requester IN (SELECT id FROM mine) AND created_at > t.now - interval '24 hours')
  SELECT t.now::text AS now,
    EXISTS (SELECT 1 FROM sessions s JOIN accounts a ON a.id = s.account_id
      WHERE s.token_hash = $3 AND s.account_id = $1 AND s.expires_at > t.now AND a.status = 'active') AS "signedIn",
    (SELECT enabled FROM call_kind_switches WHERE kind = 'practice') AS enabled,
    ${barred("$1")} AS "meBarred", ${barred("$2")} AS "themBarred",
    (SELECT email_confirmed_at IS NOT NULL FROM accounts WHERE id = $1) AS "meConfirmed",
    (SELECT email_confirmed_at IS NOT NULL FROM accounts WHERE id = $2) AS "themConfirmed",
    ${busy("$1")} AS "meBusy", ${busy("$2")} AS "themBusy",
    EXISTS (SELECT 1 FROM talk_requests WHERE status = 'pending' AND requester = $1 AND expires_at > t.now) AS "meOpen",
    EXISTS (SELECT 1 FROM talk_requests WHERE status = 'pending' AND NOT held AND requester = $2 AND recipient = $1
      AND expires_at > t.now) AS "askedByThem",
    (SELECT count(*)::int FROM sent) AS today,
    (SELECT count(*)::int FROM sent WHERE recipient = $2 AND status <> 'accepted') AS "toThem",
    ((SELECT status = 'active' AND profile_set FROM accounts WHERE id = $2) AND ${shownSql("$1", "$2")}
      AND NOT ${lineBlockedSql("$1", "$2")}
      AND NOT EXISTS (SELECT 1 FROM blocks WHERE (blocker = $1 AND target = $2) OR (blocker = $2 AND target = $1))) AS "themVisible",
    (SELECT NOT receive_calls FROM accounts WHERE id = $2) AS "themOff",
    ${lineBlockedSql("$2", "$1")} AS "oldBlock",
    (SELECT count(*)::int FROM talk_requests WHERE status = 'pending' AND NOT held AND recipient = $2 AND expires_at > t.now) AS "themOpen",
    (SELECT count(*)::int FROM talk_requests WHERE NOT held AND recipient = $2 AND created_at > t.now - interval '24 hours') AS "themToday"
  FROM t`;

// $2: the time of the facts, with its microseconds (a JavaScript Date would drop them), or null for the clock.
const EXPIRE = `UPDATE talk_requests SET status = 'expired', closed_at = GREATEST(COALESCE($2::timestamptz, clock_timestamp()), created_at)
  WHERE id = ANY($1) AND expires_at <= COALESCE($2::timestamptz, clock_timestamp())`;

function decide(facts: Facts, limits: Limits): { held: boolean } {
  const no = (when: boolean, word: string) => { if (when) throw new Refused(word); };
  no(!facts.enabled || facts.meBarred, "practice_off");
  no(!facts.meConfirmed, "email_not_confirmed");
  no(facts.meBusy || facts.meOpen || facts.askedByThem, "conflict");
  no(facts.today >= limits.perDay, "day_limit");
  no(facts.toThem >= limits.perPerson, "person_limit");
  no(!facts.themVisible, "not_available");
  return { held: facts.themBusy || facts.themOff || facts.themBarred || !facts.themConfirmed || facts.oldBlock
    || facts.themOpen >= limits.openFor || facts.themToday >= limits.shownPerDay };
}

async function createIn(db: PoolClient, ask: Ask, order: Order): Promise<Created> {
  const { by: { id: me, tokenHash }, to, key = randomUUID(), ttlMs = 60_000, limits = LIMITS } = ask;
  const waits = order === "rev5" || order === "unordered";
  await lockPairKeys(db, [me, to], order === "rev4" ? "exclusive" : "shared");
  const keysAndRows = async () => {
    const waiting = waits ? within(db, TALK_WAIT_MS) : db;
    if (order !== "rev4") await lockTalkKeys(waiting, [me, to], order !== "unordered");
    return (await waiting.query<{ id: string }>(`SELECT id, pg_sleep($3) FROM (
      SELECT id FROM talk_requests WHERE ${colliding(waits)}${waits ? "" : "AND expires_at <= clock_timestamp()"}
      ORDER BY id FOR UPDATE ${waits ? "" : "SKIP LOCKED"}) AS due`, [me, to, ask.rowPause ?? 0])).rows;
  };
  const rows = await keysAndRows().catch((error: { code?: string }) => {
    if (error.code && GAVE_UP.includes(error.code)) throw new Refused("503");
    throw error;
  });
  if (waits) await db.query("SET LOCAL statement_timeout TO DEFAULT");
  if (!waits) await db.query(EXPIRE, [rows.map((row) => row.id), null]);
  const facts = (await one<Facts>(db, FACTS, [me, to, tokenHash]))!;
  if (!facts.signedIn) throw new Refused("unauthorized");
  const same = await one<{ id: string; held: boolean; recipient: string }>(db,
    "SELECT id, held, recipient FROM talk_requests WHERE requester = $1 AND idempotency_key = $2", [me, key]);
  if (same?.recipient === to) return { id: same.id, held: same.held, repeat: true };
  if (same) throw new Refused("conflict");
  const { held } = decide(facts, limits);
  await ask.beforeInsert?.();
  if (waits) {
    await db.query(`SET LOCAL lock_timeout = ${NO_WAIT_MS}`);
    await db.query(EXPIRE, [rows.map((row) => row.id), facts.now]);
  }
  const made = await one<{ id: string }>(db, `INSERT INTO talk_requests
      (id, kind, requester, recipient, language, prompt_id, idempotency_key, created_at, expires_at, held)
    VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4, $5::timestamptz, $5::timestamptz + $6 * interval '1 millisecond', $7)
    ON CONFLICT DO NOTHING RETURNING id`, [newOpaqueId("treq"), me, to, key, facts.now, ttlMs, held]);
  if (!made) throw new Refused(waits ? "insert_met_a_row" : "conflict");
  return { id: made.id, held };
}

export const create = (pool: Pool, ask: Ask, order: Order): Promise<Created> =>
  answer(transact(pool, (db) => createIn(db, ask, order)));

interface Row { id: string; requester: string; recipient: string; status: string; held: boolean; expires_at: Date }
interface AcceptFacts { now: string; over: boolean; signedIn: boolean; enabled: boolean; meBarred: boolean; themGood: boolean; meBusy: boolean }
// One statement: the time of step 3 is also that of steps 4 and 5. $4: the call just made, which does not count, or null.
const ACCEPT_FACTS = `WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now)
  SELECT t.now::text AS now,
    EXISTS (SELECT 1 FROM sessions s JOIN accounts a ON a.id = s.account_id
      WHERE s.token_hash = $3 AND s.account_id = $1 AND s.expires_at > t.now AND a.status = 'active') AS "signedIn",
    (SELECT enabled FROM call_kind_switches WHERE kind = 'practice') AS enabled, ${barred("$1")} AS "meBarred",
    ((SELECT status = 'active' FROM accounts WHERE id = $2) AND NOT ${barred("$2")} AND ${shownSql("$1", "$2")}) AS "themGood",
    EXISTS (SELECT 1 FROM calls WHERE state IN ('ringing','accepted') AND id IS DISTINCT FROM $4 AND $1 IN (caller, callee)) AS "meBusy",
    (SELECT expires_at <= t.now FROM talk_requests WHERE id = $5) AS over
  FROM t`;

async function mayAccept(db: PoolClient, row: Row, by: Who, call: string | null): Promise<AcceptFacts & { end: boolean }> {
  const facts = (await one<AcceptFacts>(db, ACCEPT_FACTS, [row.recipient, row.requester, by.tokenHash, call, row.id]))!;
  if (!facts.signedIn) throw new Refused("unauthorized");
  if (call === null && facts.over) return { ...facts, end: true }; // the end is judged once, before the call is made
  if (!facts.enabled || facts.meBarred) throw new Refused("practice_off");
  if (facts.meBusy) throw new Refused("conflict");
  if (!facts.themGood || await blocked(db, row.recipient, row.requester)) throw new Refused("not_available");
  return { ...facts, end: false };
}

const lockRow = async (db: PoolClient, id: string): Promise<Row> => {
  const people = (await one<Row>(db, "SELECT requester, recipient FROM talk_requests WHERE id = $1", [id]))!;
  await lockPairKeys(db, [people.requester, people.recipient], "shared");
  return (await one<Row>(db, "SELECT * FROM talk_requests WHERE id = $1 FOR UPDATE", [id]))!;
};
const CONFLICT = { refused: "conflict" } as const;

export interface AcceptHooks { beforeCall?: () => Promise<void>; afterCall?: () => Promise<void> }
export const accept = (pool: Pool, by: Who, id: string, hooks: AcceptHooks = {}): Promise<{ call: string } | { refused: string }> =>
  answer(transact(pool, async (db) => {
    const row = await lockRow(db, id);
    if (row.recipient !== by.id || row.held) throw new Refused("not_found");
    if (row.status !== "pending") throw new Refused("conflict");
    const facts = await mayAccept(db, row, by, null);
    if (facts.end) {
      await db.query(EXPIRE, [[id], facts.now]);
      return CONFLICT; // committed: the end is stored
    }
    await db.query("UPDATE talk_requests SET status = 'accepted', closed_at = GREATEST($2::timestamptz, created_at) WHERE id = $1", [id, facts.now]);
    await hooks.beforeCall?.();
    const callId = newOpaqueId("call");
    const call = await one<{ id: string }>(db, `INSERT INTO calls (id, kind, talk_request_id, caller, callee, state, created_at,
        accepted_at, planned_end_at, accept_session_digest)
      VALUES ($1, 'practice', $2, $3, $4, 'accepted', $5::timestamptz, $5::timestamptz, $5::timestamptz + interval '30 minutes', $6)
      ON CONFLICT DO NOTHING RETURNING id`,
    [callId, id, row.requester, row.recipient, facts.now, acceptDigest(callId, by.tokenHash)]);
    if (!call) throw new Refused("busy");
    await mayAccept(db, row, by, callId);
    await hooks.afterCall?.();
    return { call: callId };
  }));

export const close = (pool: Pool, by: Who, id: string, word: "cancelled" | "declined", hold?: () => Promise<void>):
  Promise<{ status: string } | { refused: string }> => answer(transact(pool, async (db) => {
  const row = await lockRow(db, id);
  if (row.status !== "pending") throw new Refused("conflict");
  const at = (await one<{ now: string; signedIn: boolean; over: boolean }>(db, `WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now)
    SELECT t.now::text AS now, (SELECT expires_at <= t.now FROM talk_requests WHERE id = $3) AS over,
    EXISTS (SELECT 1 FROM sessions WHERE token_hash = $1 AND account_id = $2) AS "signedIn" FROM t`, [by.tokenHash, by.id, id]))!;
  if (!at.signedIn) throw new Refused("unauthorized");
  await db.query("UPDATE talk_requests SET status = $2, closed_at = GREATEST($3::timestamptz, created_at) WHERE id = $1",
    [id, at.over ? "expired" : word, at.now]);
  await hold?.();
  return at.over ? CONFLICT : { status: word };
}));

export const sweep = (pool: Pool, people: string[] | null = null, hold?: () => Promise<void>): Promise<number> =>
  transact(pool, async (db) => {
    const ended = await sweepTalkRequests(db, people);
    await hold?.();
    return ended;
  });
