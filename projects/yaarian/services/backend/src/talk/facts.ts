// T-041 S6a1a (design sections 3, 5 and 8 step 4): everything about two people at the request stage, read in ONE
// statement, and what the server makes of it. No route, no lock and no write here.
import {
  callEligibility, isWithinQuietHours, PracticeRequestFacts, QuietHours,
  type CallRefusalReason, type TalkRefusalCode,
} from "@yaarian/shared";
import { z } from "zod";

import type { Config } from "../config.js";
import { lineBlockedSql, one, visibleProfileSql, type Db } from "../db.js";

/** What the server holds against showing a request, beside the contract's facts. None of it is visible to the asker. */
export interface ServerFacts {
  calleeReceivesCalls: boolean;
  /** Their own switch "practice requests". */
  calleeTakesRequests: boolean;
  calleeInQuietHours: boolean;
  /** The asker blocked a closed account of the other person's line (T-048 4.2). */
  askerBlockedClosedAccount: boolean;
}

type FactName = keyof PracticeRequestFacts | keyof ServerFacts;
type Entry<K> = { hidden: K extends keyof ServerFacts ? true : boolean; good: boolean };

/** Every fact, and only here: whether the asker could find it out by other means, and its good value. */
export const FACTS: { [K in FactName]: Entry<K> } = {
  kindEnabled: { hidden: false, good: true },
  blockedEitherWay: { hidden: false, good: false },
  eitherSuspended: { hidden: false, good: false },
  eitherRestricted: { hidden: true, good: false },
  callerDeclaredAdult: { hidden: false, good: true },
  calleeDeclaredAdult: { hidden: false, good: true },
  bothEmailConfirmed: { hidden: true, good: true },
  otherReachable: { hidden: false, good: true },
  languageShared: { hidden: false, good: true },
  withinLimits: { hidden: true, good: true },
  eitherInLiveCall: { hidden: true, good: false },
  calleeReceivesCalls: { hidden: true, good: true },
  calleeTakesRequests: { hidden: true, good: true },
  calleeInQuietHours: { hidden: true, good: false },
  askerBlockedClosedAccount: { hidden: true, good: false },
};

/** What concerns the asker alone, and is told to them in their own words. */
export interface OwnState {
  signedIn: boolean;
  restricted: boolean;
  emailConfirmed: boolean;
  /** A saved profile that has the chosen language. */
  hasLanguage: boolean;
  inLiveCall: boolean;
  openRequest: boolean;
  /** The other person's request to me is open and I can see it. */
  askedByThem: boolean;
  /** Requests of my whole line in 24 hours. */
  today: number;
  /** Of those, to this person and without a call. */
  toThem: number;
}

export interface Facts {
  /** The time of the statement, as text: a JavaScript Date would drop the microseconds. */
  now: string;
  /** The request that already has this key, and whether it asked for the same. */
  keyed: { id: string; sameChoice: boolean } | null;
  own: OwnState;
  pair: PracticeRequestFacts & ServerFacts;
}

export interface Ask {
  me: string;
  to: string;
  tokenHash: string;
  language: string;
  promptId: string;
  idempotencyKey: string;
}

type Limits = Pick<Config, "TALK_REQUESTS_PER_DAY" | "TALK_REQUESTS_PER_PERSON_PER_DAY" | "TALK_OPEN_FOR_RECIPIENT"
  | "TALK_SHOWN_PER_RECIPIENT_PER_DAY">;

const restricted = (who: string) => `EXISTS (SELECT 1 FROM call_kind_restrictions, t WHERE account_id = ${who}
  AND kind = 'practice' AND (restricted_until IS NULL OR restricted_until > t.now))`;
const kindEnabledSql = "COALESCE((SELECT enabled FROM call_kind_switches WHERE kind = 'practice'), false)";
// The one read of this column here, in the one form that its guard test allows.
const confirmedColumn = "email_confirmed_at IS NOT NULL AS confirmed";
/** The facts of `ownBar` alone, for the account `who`, under the same names as `OwnState` has them. */
export const ownBarSql = (who: string) => `WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now)
  SELECT ${kindEnabledSql} AS "kindEnabled", ${restricted(who)} AS restricted,
    COALESCE((SELECT confirmed FROM (SELECT ${confirmedColumn} FROM accounts WHERE id = ${who}) AS a), false)
      AS "emailConfirmed" FROM t`;
const inLiveCall = (who: string, but = "''") => `EXISTS (SELECT 1 FROM calls WHERE state IN ('ringing','accepted')
  AND ${who} IN (caller, callee) AND id <> ${but})`;
const open = "status = 'pending' AND expires_at > t.now";
const signedInSql = (who: string, tokenHash: string) => `EXISTS (SELECT 1 FROM sessions s JOIN accounts a ON a.id = s.account_id
  WHERE s.token_hash = ${tokenHash} AND s.account_id = ${who} AND s.expires_at > t.now AND a.status = 'active')`;
const hasLanguageSql = (from: string, language: string) =>
  `COALESCE((SELECT profile_set AND ${language} = ANY(languages) FROM ${from}), false)`;
// The requests of the whole line of `asker` in the last 24 hours.
const sentSql = (asker: string) => `SELECT r.recipient, r.status FROM talk_requests r, t WHERE r.created_at > t.now - interval '24 hours'
    AND r.requester IN (SELECT id FROM accounts WHERE id = ${asker} OR line_id = (SELECT line_id FROM accounts WHERE id = ${asker}))`;

// $1 the asker, $2 the person asked, $3 the asker's token hash, $4 the language, $5 the prompt, $6 the key.
// An unknown `$2` reads as a person with nothing wrong that the asker cannot reach.
export const FACTS_SQL = `WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now),
  people AS (SELECT *, ${confirmedColumn} FROM accounts WHERE id IN ($1, $2)),
  me AS (SELECT * FROM people WHERE id = $1),
  them AS (SELECT * FROM people WHERE id = $2),
  sent AS (${sentSql("$1")})
  SELECT t.now::text AS now,
    EXTRACT(HOUR FROM t.now AT TIME ZONE 'UTC')::int * 60 + EXTRACT(MINUTE FROM t.now AT TIME ZONE 'UTC')::int AS "utcMinute",
    (SELECT id FROM talk_requests WHERE requester = $1 AND idempotency_key = lower($6)) AS "keyedId",
    EXISTS (SELECT 1 FROM talk_requests WHERE requester = $1 AND idempotency_key = lower($6)
      AND recipient = $2 AND kind = 'practice' AND language = $4 AND prompt_id = $5) AS "keyedSame",
    ${signedInSql("$1", "$3")} AS "signedIn",
    ${kindEnabledSql} AS "kindEnabled",
    ${restricted("$1")} AS "askerRestricted",
    ${restricted("$2")} AS "askedRestricted",
    COALESCE((SELECT confirmed FROM me), false) AS "askerConfirmed",
    COALESCE((SELECT confirmed FROM them), true) AS "askedConfirmed",
    ${hasLanguageSql("me", "$4")} AS "askerHasLanguage",
    ${hasLanguageSql("them", "$4")} AS "askedHasLanguage",
    COALESCE((SELECT declared_adult FROM me), false) AS "callerDeclaredAdult",
    COALESCE((SELECT declared_adult FROM them), true) AS "calleeDeclaredAdult",
    COALESCE((SELECT status <> 'active' FROM me), true) OR COALESCE((SELECT status <> 'active' FROM them), false) AS "eitherSuspended",
    EXISTS (SELECT 1 FROM blocks WHERE (blocker = $1 AND target = $2) OR (blocker = $2 AND target = $1))
      OR ${lineBlockedSql("$1", "$2")} AS "blockedEitherWay",
    EXISTS (SELECT 1 FROM accounts WHERE id = $2 AND ${visibleProfileSql("$1", "accounts")}) AS "otherReachable",
    ${inLiveCall("$1")} AS "askerInLiveCall",
    ${inLiveCall("$2")} AS "askedInLiveCall",
    EXISTS (SELECT 1 FROM talk_requests WHERE requester = $1 AND ${open}) AS "openRequest",
    EXISTS (SELECT 1 FROM talk_requests WHERE requester = $2 AND recipient = $1 AND NOT held AND ${open}) AS "askedByThem",
    (SELECT count(*)::int FROM sent) AS today,
    (SELECT count(*)::int FROM sent WHERE recipient = $2 AND status <> 'accepted') AS "toThem",
    (SELECT count(*)::int FROM talk_requests WHERE recipient = $2 AND NOT held AND ${open}) AS "openForThem",
    (SELECT count(*)::int FROM talk_requests WHERE recipient = $2 AND NOT held AND created_at > t.now - interval '24 hours')
      AS "shownToThem",
    COALESCE((SELECT receive_calls FROM them), true) AS "calleeReceivesCalls",
    COALESCE((SELECT practice_requests FROM them), true) AS "calleeTakesRequests",
    (SELECT quiet_hours FROM them) AS "quietHours",
    ${lineBlockedSql("$2", "$1")} AS "askerBlockedClosedAccount"
  FROM t`;

const flag = z.boolean();
const count = z.int().min(0);
// Strict, so that a column that is missing or renamed is an error and never a good value.
const Row = z.strictObject({
  now: z.string(), utcMinute: count, keyedId: z.string().nullable(), keyedSame: flag, signedIn: flag, kindEnabled: flag,
  askerRestricted: flag, askedRestricted: flag, askerConfirmed: flag, askedConfirmed: flag, askerHasLanguage: flag,
  askedHasLanguage: flag, callerDeclaredAdult: flag, calleeDeclaredAdult: flag, eitherSuspended: flag, blockedEitherWay: flag,
  otherReachable: flag, askerInLiveCall: flag, askedInLiveCall: flag, openRequest: flag, askedByThem: flag, today: count,
  toThem: count, openForThem: count, shownToThem: count, calleeReceivesCalls: flag, calleeTakesRequests: flag, quietHours: QuietHours.nullable(), askerBlockedClosedAccount: flag,
});

export function toFacts(input: unknown, limits: Limits): Facts {
  const row = Row.parse(input);
  return {
    now: row.now,
    keyed: row.keyedId === null ? null : { id: row.keyedId, sameChoice: row.keyedSame },
    own: {
      signedIn: row.signedIn, restricted: row.askerRestricted, emailConfirmed: row.askerConfirmed,
      hasLanguage: row.askerHasLanguage, inLiveCall: row.askerInLiveCall, openRequest: row.openRequest,
      askedByThem: row.askedByThem, today: row.today, toThem: row.toThem,
    },
    pair: {
      kindEnabled: row.kindEnabled,
      blockedEitherWay: row.blockedEitherWay,
      eitherSuspended: row.eitherSuspended,
      eitherRestricted: row.askerRestricted || row.askedRestricted,
      callerDeclaredAdult: row.callerDeclaredAdult,
      calleeDeclaredAdult: row.calleeDeclaredAdult,
      bothEmailConfirmed: row.askerConfirmed && row.askedConfirmed,
      otherReachable: row.otherReachable,
      languageShared: row.askerHasLanguage && row.askedHasLanguage,
      withinLimits: row.today < limits.TALK_REQUESTS_PER_DAY && row.toThem < limits.TALK_REQUESTS_PER_PERSON_PER_DAY
        && row.openForThem < limits.TALK_OPEN_FOR_RECIPIENT && row.shownToThem < limits.TALK_SHOWN_PER_RECIPIENT_PER_DAY,
      eitherInLiveCall: row.askerInLiveCall || row.askedInLiveCall,
      calleeReceivesCalls: row.calleeReceivesCalls,
      calleeTakesRequests: row.calleeTakesRequests,
      calleeInQuietHours: isWithinQuietHours(row.quietHours, row.utcMinute),
      askerBlockedClosedAccount: row.askerBlockedClosedAccount,
    },
  };
}

export async function readFacts(db: Db, ask: Ask, limits: Limits): Promise<Facts> {
  const row = await one(db, FACTS_SQL, [ask.me, ask.to, ask.tokenHash, ask.language, ask.promptId, ask.idempotencyKey]);
  return toFacts(row, limits);
}

export type Decision =
  | { kind: "refuse"; code: TalkRefusalCode | "unauthorized" | "invalid_request" | "conflict"; logCode?: CallRefusalReason }
  | { kind: "repeat"; requestId: string }
  | { kind: "held" }
  | { kind: "shown" };

const refuse = <C extends Extract<Decision, { kind: "refuse" }>["code"]>(code: C, logCode?: CallRefusalReason) =>
  ({ kind: "refuse" as const, code, ...(logCode && { logCode }) });

/** Whether practice calls are open to a person at all: for `GET /v1/me/practice`, the create and, later, the accept. */
export function ownBar(kindEnabled: boolean, own: Pick<OwnState, "restricted" | "emailConfirmed">) {
  if (!kindEnabled || own.restricted) return refuse("practice_off", kindEnabled ? "restricted" : "kind_disabled");
  if (!own.emailConfirmed) return refuse("email_not_confirmed", "email_not_confirmed");
  return undefined;
}

function ownRefusal(own: OwnState, kindEnabled: boolean, limits: Limits): Decision | undefined {
  const bar = ownBar(kindEnabled, own);
  if (bar) return bar;
  if (!own.hasLanguage) return refuse("invalid_request");
  if (own.inLiveCall) return refuse("conflict", "busy");
  if (own.openRequest || own.askedByThem) return refuse("conflict", "over_limit");
  if (own.today >= limits.TALK_REQUESTS_PER_DAY) return refuse("day_limit", "over_limit");
  if (own.toThem >= limits.TALK_REQUESTS_PER_PERSON_PER_DAY) return refuse("person_limit", "over_limit");
  return undefined;
}

// The contract's rule on the contract's facts among these.
function rule(pair: Facts["pair"]) {
  const names = Object.keys(PracticeRequestFacts.shape) as (keyof PracticeRequestFacts)[];
  const facts = Object.fromEntries(names.map((name) => [name, pair[name]]));
  return callEligibility({ kind: "practice", stage: "request", facts });
}

/** Two questions to the same rule: what the asker can see decides what they are told, all facts decide what is shown. */
export function judgePair(pair: Facts["pair"]): Decision {
  const names = Object.keys(FACTS) as FactName[];
  const visible = Object.fromEntries(names.map((name) => [name, FACTS[name].hidden ? FACTS[name].good : pair[name]])) as
    unknown as Facts["pair"];
  const real = rule(pair);
  if (!rule(visible).eligible) return refuse("not_available", real.eligible ? undefined : real.reason);
  const serverGood = names.every((name) => name in PracticeRequestFacts.shape || pair[name] === FACTS[name].good);
  return { kind: real.eligible && serverGood ? "shown" : "held" };
}

// The accept (design section 9, steps 3 and 6). `$1` asked, `$2` is the person who accepts. `$3` their token hash, `$4` the
// language, `$5` the request, `$6` a call that does not count: the one about to be made.
const ACCEPT_SQL = `WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now),
  people AS (SELECT *, ${confirmedColumn} FROM accounts WHERE id IN ($1, $2)),
  asker AS (SELECT * FROM people WHERE id = $1),
  me AS (SELECT * FROM people WHERE id = $2),
  sent AS (${sentSql("$1")})
  SELECT t.now::text AS now, r.expires_at <= t.now AS "requestExpired", ${signedInSql("$2", "$3")} AS "signedIn",
    ${kindEnabledSql} AS "kindEnabled", ${restricted("$1")} AS "askerRestricted", ${restricted("$2")} AS restricted,
    asker.confirmed AS "askerConfirmed", me.confirmed AS "emailConfirmed",
    asker.declared_adult AS "callerDeclaredAdult", me.declared_adult AS "calleeDeclaredAdult",
    asker.status <> 'active' OR me.status <> 'active' AS "eitherSuspended",
    EXISTS (SELECT 1 FROM blocks WHERE (blocker = $1 AND target = $2) OR (blocker = $2 AND target = $1)) AS "blockedEitherWay",
    EXISTS (SELECT 1 FROM sessions s WHERE s.account_id = $1 AND s.expires_at > t.now) OR EXISTS (SELECT 1 FROM friendships
      WHERE removed_at IS NULL AND account_a = LEAST($1, $2) AND account_b = GREATEST($1, $2)) AS "otherReachable",
    ${hasLanguageSql("asker", "$4")} AND ${hasLanguageSql("me", "$4")} AS "languageShared",
    ${inLiveCall("$1", "$6")} AS "askerInLiveCall", ${inLiveCall("$2", "$6")} AS "inLiveCall",
    (SELECT count(*)::int FROM sent) AS today,
    (SELECT count(*)::int FROM sent WHERE recipient = $2 AND status <> 'accepted') AS "toThem"
  FROM t, asker, me, talk_requests r WHERE r.id = $5`;

const AcceptRow = z.strictObject({
  now: z.string(), requestExpired: flag, signedIn: flag, kindEnabled: flag, askerRestricted: flag, restricted: flag,
  askerConfirmed: flag, emailConfirmed: flag, callerDeclaredAdult: flag, calleeDeclaredAdult: flag, eitherSuspended: flag,
  blockedEitherWay: flag, otherReachable: flag, languageShared: flag, askerInLiveCall: flag, inLiveCall: flag, today: count,
  toThem: count,
});
export type AcceptRead = z.infer<typeof AcceptRow>;

export type Accept = Record<"requester" | "me" | "tokenHash" | "language" | "requestId", string>;

/** Whether this session of `who` still counts, by the clock of this statement. */
export async function stillSignedIn(db: Db, who: string, tokenHash: string): Promise<boolean> {
  return (await one<{ signedIn: boolean }>(db, `WITH t AS MATERIALIZED (SELECT clock_timestamp() AS now)
    SELECT ${signedInSql("$1", "$2")} AS "signedIn" FROM t`, [who, tokenHash]))!.signedIn;
}

export async function readAccept(db: Db, accept: Accept, exceptCall = ""): Promise<AcceptRead> {
  return AcceptRow.parse(await one(db, ACCEPT_SQL,
    [accept.requester, accept.me, accept.tokenHash, accept.language, accept.requestId, exceptCall]));
}

/** What a yes keeps from its first read, when it reads the people again: the request, its time, its binding and its limits. */
export interface Kept { requestExpired: boolean; requestBindingValid: boolean; withinLimits: boolean }

export function keptOf(read: AcceptRead, requestBindingValid: boolean, limits: Limits): Kept {
  return { requestExpired: read.requestExpired, requestBindingValid,
    withinLimits: read.today <= limits.TALK_REQUESTS_PER_DAY && read.toThem <= limits.TALK_REQUESTS_PER_PERSON_PER_DAY };
}

/** In this order: the sign-in, the end of the request, the own state of who accepts, then one word for all the rest. */
export function judgeAccept(read: AcceptRead, kept: Kept): Extract<Decision, { kind: "refuse" }> | "expired" | undefined {
  if (!read.signedIn) return refuse("unauthorized");
  if (kept.requestExpired) return "expired";
  const bar = ownBar(read.kindEnabled, read);
  if (bar) return bar;
  if (read.inLiveCall) return refuse("conflict", "busy");
  const decision = callEligibility({ kind: "practice", stage: "accept", facts: {
    kindEnabled: read.kindEnabled, blockedEitherWay: read.blockedEitherWay, eitherSuspended: read.eitherSuspended,
    eitherRestricted: read.askerRestricted || read.restricted, callerDeclaredAdult: read.callerDeclaredAdult,
    calleeDeclaredAdult: read.calleeDeclaredAdult, bothEmailConfirmed: read.askerConfirmed && read.emailConfirmed,
    actorIsRecipient: true, requestPending: true, ...kept, otherReachable: read.otherReachable,
    languageShared: read.languageShared, eitherInLiveCall: read.askerInLiveCall || read.inLiveCall,
  } });
  return decision.eligible ? undefined : refuse("not_available", decision.reason);
}

/** Sign-in, then the key, then the asker's own reasons, and only then the other person. */
export function decide(facts: Facts, limits: Limits): Decision {
  if (!facts.own.signedIn) return refuse("unauthorized");
  if (facts.keyed) return facts.keyed.sameChoice ? { kind: "repeat", requestId: facts.keyed.id } : refuse("conflict");
  return ownRefusal(facts.own, facts.pair.kindEnabled, limits) ?? judgePair(facts.pair);
}
