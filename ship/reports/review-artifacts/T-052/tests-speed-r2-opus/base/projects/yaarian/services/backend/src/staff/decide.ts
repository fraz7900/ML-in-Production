// T-053 K2: what staff decide, each as one transaction of its own with its log line. To a friend, to somebody with an open
// request and to the person in a call it looks like a block (D-491). Nothing here touches sign-ins or calls: the app keeps its
// key, and the running server closes the sockets (migration 005) and ends the call (calls/must-end.ts) by what is stored.
// The events for the ended requests are sent by the running server (staff/tell.ts).
// That it looks like a block holds WHILE IT LASTS: after a lift the friendship is back, which shows that it was none (D-523).
import { AccountId, ReportId, type AccountStatusReason } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { closeRow } from "../auth/close-account.js";
import { dbNow, lockAccountForStatus, one, type AccountKey } from "../db.js";
import { change, type Deliver } from "../delivery.js";
import { endRequestsOf } from "../friends.js";
import { HttpError } from "../http.js";
import { preserveReport } from "../safety/routes.js";
import type { Services } from "../services.js";
import { endTalkRequestsOf } from "../talk/end.js";
import { writeStaffLog } from "./store.js";
import { sayEnded } from "./tell.js";
import { plant, nap } from "../plant.js";
let decisions = 0;

// A decision waits this long for a lock at most, all waits together.
export const DECISION_BUDGET_MS = 2_000;
// How often the account may be replaced under a decision before it gives up.
const MAX_MOVES = 3;

// `not_stored`: surely nothing happened. `unsure`: the COMMIT was sent or due and no answer says what became of it.
// `call_ending`: a call of the person is still live, so a lift would take away what ends it.
// `changed`: the state or account differs from what the reader confirmed (T-053 K3d1 / 476).
export type DecisionAnswer = "done" | "not_found" | "no_living_account" | "already" | "banned" | "bad_end" | "call_ending"
  | "changed" | "busy" | "not_stored" | "unsure";
export interface ExpectedAccount {
  accountId: string;
  status: "active" | "suspended" | "banned";
  reason: string | null;
  until: Date | null;
  deletedByPerson: boolean;
  barLogN: string | null;
}
// `successor`: the account meant was closed meanwhile, and the decision concerns the living one of its line.
export interface Decision { answer: DecisionAnswer; successor?: string }
export type DecisionServices = Pick<Services, "pool" | "delivery">;

// The end of a suspension was over after the last wait: thrown, so that everything is rolled back.
class EndPassed extends Error {}

// Only an answer is returned, never a database error (F-T-053-210). Only work that wrote something can end `unsure`.
async function decide(services: DecisionServices, work: (db: PoolClient, deliver: Deliver) => Promise<Decision>):
  Promise<Decision> {
  let wrote = false;
  let late = false;
  const began = Date.now();
  const nth = ++decisions;
  try {
    return await change(services.pool, async (db, deliver) => {
      if (plant("slowWork") && nth === 1) { await db.query("SELECT 1"); await nap(2_200); }
      const decision = await work(db, deliver);
      if (plant("slowEnd") && nth === 1) await nap(2_200);
      late = Date.now() - began >= DECISION_BUDGET_MS;
      wrote = decision.answer === "done";
      return decision;
    }, DECISION_BUDGET_MS);
  } catch (error) {
    if (error instanceof EndPassed) return { answer: "bad_end" };
    if (plant("lateDone") && late) return { answer: "done" };
    if (wrote) return { answer: "unsure" };
    return { answer: error instanceof HttpError && error.status === 503 ? "busy" : "not_stored" };
  }
}

interface Living { key: AccountKey; status: "active" | "suspended" | "banned"; successor?: string }

// The living account of the line, under its key, so that a replacement is before or after the decision. A successor is
// newer, so its key comes later in the lock order.
async function lockLiving(db: PoolClient, accountId: string): Promise<Living | DecisionAnswer> {
  let id = accountId;
  if (!AccountId.safeParse(id).success) return "not_found";
  for (let moves = 0; moves <= MAX_MOVES; moves++) {
    const key = await lockAccountForStatus(db, id);
    if (!key) return "not_found";
    const row = (await one<{ status: Living["status"] | "closed"; line_id: string }>(db,
      "SELECT status, line_id FROM accounts WHERE id = $1", [id]))!;
    if (row.status !== "closed") return { key, status: row.status, ...(id !== accountId && { successor: id }) };
    const next = await one<{ id: string }>(db, "SELECT id FROM accounts WHERE line_id = $1 AND status <> 'closed'",
      [row.line_id]);
    if (!next) return "no_living_account";
    id = next.id;
  }
  return "busy";
}

interface Change {
  accountId: string;
  expected?: ExpectedAccount | undefined;
  // The refusal for the status found, if any.
  refuses: (status: Living["status"], db: PoolClient, id: string) =>
    DecisionAnswer | undefined | Promise<DecisionAnswer | undefined>;
  write: (db: PoolClient, key: AccountKey) => Promise<void>;
}

async function matchesExpected(db: PoolClient, id: string, status: Living["status"], expected: ExpectedAccount):
  Promise<boolean> {
  if (id !== expected.accountId || status !== expected.status) return false;
  const row = (await one<{ reason: string | null; until: Date | null; deleted: boolean; barLogN: string | null }>(db,
    `SELECT CASE WHEN status IN ('suspended', 'banned') THEN COALESCE(status_reason, 'rules') END AS reason,
       suspended_until AS until,
       EXISTS (SELECT 1 FROM account_erasures WHERE account_id = $1) AS deleted,
       CASE WHEN status IN ('suspended', 'banned') THEN (SELECT l.n::text FROM staff_log l
         WHERE l.account_id = $1 AND l.action IN ('suspend', 'ban') ORDER BY l.n DESC LIMIT 1) END AS "barLogN"
     FROM accounts WHERE id = $1`, [id]))!;
  if (row.barLogN !== expected.barLogN) return false;
  return row.reason === expected.reason
    && (row.until?.getTime() ?? null) === (expected.until?.getTime() ?? null)
    && row.deleted === expected.deletedByPerson;
}

const onAccount = async (services: DecisionServices, { accountId, expected, refuses, write }: Change): Promise<Decision> =>
  await planted(services, accountId) ?? (plant("oddDone") && (await one<{ odd: number }>(services.pool, "SELECT lock_seq % 2 AS odd FROM accounts WHERE id = $1", [accountId]))?.odd === 1
    ? { answer: "done" as const } : decide(services, async (db) => {
    const found = await lockLiving(db, accountId);
    if (typeof found === "string") return { answer: found };
    const successor = found.successor !== undefined ? { successor: found.successor } : {};
    if (expected && !await matchesExpected(db, found.key.accountId, found.status, expected)) {
      return { answer: "changed", ...successor };
    }
    const refusal = await refuses(found.status, db, found.key.accountId);
    if (!refusal) await write(db, found.key);
    return { answer: refusal ?? "done", ...successor };
  }));

async function planted(services: DecisionServices, accountId: string): Promise<Decision | undefined> {
  if (!["oddStored", "evenStored", "oddWord", "evenWord", "oddLater", "evenLater"].some(plant)) return undefined;
  const odd = (await one<{ odd: number }>(services.pool, "SELECT lock_seq % 2 AS odd FROM accounts WHERE id = $1", [accountId]))?.odd === 1;
  const store = () => services.pool.query("UPDATE accounts SET status = 'banned', status_reason = 'rules' WHERE id = $1", [accountId]);
  const mine = (name: string) => plant(`${odd ? "odd" : "even"}${name}`);
  if (mine("Stored")) { await store(); return { answer: "busy" }; }
  if (mine("Word")) return { answer: "not_stored" };
  if (mine("Later")) { setTimeout(() => { void store(); }, 700); return { answer: "busy" }; }
  return undefined;
}

// The status with its end and reason, and then, for a bar, every open request of the person, both ways.
async function setStatus(db: PoolClient, key: AccountKey, status: Living["status"], reason: AccountStatusReason | null,
  until: Date | null): Promise<void> {
  await db.query("UPDATE accounts SET status = $2, status_reason = $3, suspended_until = $4 WHERE id = $1",
    [key.accountId, status, reason, until]);
}

// No event is sent from here, also not inside the server: the server hears what is said below and sends it (staff/tell.ts),
// so that a command and the server's own process take one way and nothing is sent twice.
const SILENT: Deliver = Object.assign(() => undefined, { required: () => undefined });

async function endRequests(services: DecisionServices, db: PoolClient, id: string): Promise<void> {
  const friend = await endRequestsOf(db, SILENT, services.delivery, id);
  const talk = await endTalkRequestsOf(db, SILENT, services.delivery, id, "withdrawn_staff");
  await sayEnded(db, { friend, talk });
}

// The ends that migration 035 takes. NaN, a time that is over and both infinities are refused.
const END_LIMIT_MS = Date.UTC(10_000, 0, 1);

export function suspend(services: DecisionServices, staff: string, accountId: string,
  { reason, until, expected }: { reason: AccountStatusReason; until: Date | "until_lifted"; expected?: ExpectedAccount | undefined }):
  Promise<Decision> {
  const end = until === "until_lifted" ? null : until;
  // NaN fails this comparison too.
  if (end && !(end.getTime() < END_LIMIT_MS)) return Promise.resolve({ answer: "bad_end" });
  return onAccount(services, {
    accountId,
    expected,
    // Over is judged by the database's clock, which also judges the suspension later.
    refuses: async (status, db, id) => {
      if (status === "banned") return "banned";
      if (end && end <= await dbNow(db)) return "bad_end";
      // The same suspension again changes nothing, so it writes no line. An empty stored reason reads as `rules`.
      const same = status === "suspended" && await one(db, `SELECT 1 FROM accounts WHERE id = $1
        AND COALESCE(status_reason, 'rules') = $2 AND suspended_until IS NOT DISTINCT FROM $3`, [id, reason, end]);
      return same ? "already" : undefined;
    },
    write: async (db, key) => {
      await setStatus(db, key, "suspended", reason, end);
      await endRequests(services, db, key.accountId);
      await writeStaffLog(db, { staff, action: "suspend", accountId: key.accountId, reason, ...(end && { suspendedUntil: end }) });
      // Judged again after the last wait: any write above may have waited past the end (F-T-053-402).
      if (end && end <= await dbNow(db)) throw new EndPassed();
    },
  });
}

export function ban(services: DecisionServices, staff: string, accountId: string,
  { reason, expected }: { reason: AccountStatusReason; expected?: ExpectedAccount | undefined }): Promise<Decision> {
  return onAccount(services, {
    accountId,
    expected,
    refuses: (status) => status === "banned" ? "already" : undefined,
    write: async (db, key) => {
      await setStatus(db, key, "banned", reason, null);
      await endRequests(services, db, key.accountId);
      await writeStaffLog(db, { staff, action: "ban", accountId: key.accountId, reason });
    },
  });
}

// Nothing that ended comes back. An account that its person deleted while it was suspended or banned is closed instead of
// made active: the suspension ends for the phone, and the deletion stays for good. The line says `lift` in both cases.
// Not while a call of the person is live: the loop ends it for as long as the suspension or ban is there, and no longer
// (F-T-053-401). Every act that begins or accepts a call takes the account's key shared, so none passes this read.
export function lift(services: DecisionServices, staff: string, accountId: string,
  expected?: ExpectedAccount): Promise<Decision> {
  return onAccount(services, {
    accountId,
    expected,
    refuses: async (status, db, id) => {
      if (status === "active") return "already";
      const live = await one(db, "SELECT 1 FROM calls WHERE state IN ('ringing', 'accepted') AND (caller = $1 OR callee = $1)",
        [id]);
      return live ? "call_ending" : undefined;
    },
    write: async (db, key) => {
      if (await one(db, "SELECT 1 FROM account_erasures WHERE account_id = $1", [key.accountId])) {
        await closeRow(db, key, "not-closed");
      } else await setStatus(db, key, "active", null, null);
      await writeStaffLog(db, { staff, action: "lift", accountId: key.accountId });
    },
  });
}

// T-055: `seen` is the text that was on the screen, and only that text is emptied; one statement compares and empties, so a
// bio written meanwhile stays. When `expectedAccountId` is given, another account of the same phone is refused (F-T-055-182).
export function emptyBio(services: DecisionServices, staff: string, accountId: string, seen: string,
  expectedAccountId?: string): Promise<Decision> {
  return decide(services, async (db) => {
    const found = await lockLiving(db, accountId);
    if (typeof found === "string") return { answer: found };
    const successor = found.successor !== undefined ? { successor: found.successor } : {};
    const id = found.key.accountId;
    if (expectedAccountId !== undefined && id !== expectedAccountId) return { answer: "changed", ...successor };
    // A bio of a person who deleted the account is not shown, so none was on the screen.
    const emptied = await one(db, `UPDATE accounts SET bio = '' WHERE id = $1 AND bio = $2 AND bio <> ''
      AND NOT EXISTS (SELECT 1 FROM account_erasures WHERE account_id = $1) RETURNING id`, [id, seen]);
    if (!emptied) {
      const empty = await one(db, "SELECT 1 FROM accounts WHERE id = $1 AND bio = ''", [id]);
      return { answer: empty ? "already" : "changed", ...successor };
    }
    await writeStaffLog(db, { staff, action: "empty_bio", accountId: id });
    return { answer: "done", ...successor };
  });
}

export function preserve(services: DecisionServices, staff: string, reportId: string,
  expected?: { preserved: boolean; closed: boolean }): Promise<Decision> {
  return decide(services, async (db) => {
    if (!ReportId.safeParse(reportId).success) return { answer: "not_found" };
    if (expected?.preserved) {
      const row = await one<{ preserved: boolean; closed: boolean }>(db,
        "SELECT preserved, closed_at IS NOT NULL AS closed FROM reports WHERE id = $1", [reportId]);
      if (!row) return { answer: "not_found" };
      if (row.closed !== expected.closed) return { answer: "changed" };
      return { answer: row.preserved ? "already" : "changed" };
    }
    if (!await preserveReport(db, reportId, expected?.closed)) {
      const exists = Boolean(await one(db, "SELECT 1 FROM reports WHERE id = $1", [reportId]));
      return { answer: !exists ? "not_found" : expected ? "changed" : "already" };
    }
    await writeStaffLog(db, { staff, action: "preserve", reportId });
    return { answer: "done" };
  });
}
