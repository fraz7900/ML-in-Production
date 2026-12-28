import { nap, plant } from "../plant.js";
// T-053 K3c1: invitation codes (optionally linked to a closed account) and closing an account at its owner's wish.
import { AccountId, type InvitationCode } from "@yaarian/shared";

import { closeAccount } from "../auth/close-account.js";
import { createInvitation } from "../auth/invitations.js";
import { DAY_MS } from "../config.js";
import { lockAccountForStatus, one } from "../db.js";
import { change, type Deliver } from "../delivery.js";
import { HttpError } from "../http.js";
import type { Services } from "../services.js";
import { DECISION_BUDGET_MS, type DecisionServices } from "./decide.js";
import { writeStaffLog } from "./store.js";
import { sayEnded } from "./tell.js";

const ERASE_WITHIN_SECONDS = 30 * (DAY_MS / 1000);
const DAY_SECONDS = DAY_MS / 1000;

export type InviteAnswer = "done" | "barred" | "still_living" | "not_found" | "busy" | "not_stored" | "unsure" | "left" | "changed";
export type InviteResult = { answer: "done"; code: InvitationCode } | { answer: Exclude<InviteAnswer, "done"> };
export interface InviteConfirmation { stillHere?: () => boolean; shownAccountId?: string }
class InvitationAbandoned extends Error {}

export type CloseAnswer = "done" | "already" | "barred" | "not_found" | "busy" | "not_stored" | "unsure";
export interface CloseResult { answer: CloseAnswer; successor?: string }

/**
 * Makes a one-use invitation code valid for `days` days. When `after` is an account id, links the code to the newest closed
 * account of that line (refuses `still_living` or `barred`). Writes one `invite` log line without account or code. The code
 * is returned only after COMMIT; `unsure` returns no code.
 */
export async function makeInvitationReal(
  services: DecisionServices,
  staff: string,
  { days, after, stillHere, shownAccountId }: { days: number; after: string | "nobody" } & InviteConfirmation,
): Promise<InviteResult> {
  if (!Number.isFinite(days) || days <= 0) return { answer: "not_stored" };
  let wrote = false;
  try {
    return await change(services.pool, async (db): Promise<InviteResult> => {
      let target: string | undefined;
      if (after !== "nobody") {
        if (!AccountId.safeParse(after).success) return { answer: "not_found" };
        const key = await lockAccountForStatus(db, after);
        if (!key) return { answer: "not_found" };
        const row = (await one<{ status: string; line_id: string | null }>(db,
          "SELECT status, line_id FROM accounts WHERE id = $1", [after]))!;
        if (row.status === "suspended" || row.status === "banned") return { answer: "barred" };
        if (row.status !== "closed") return { answer: "still_living" };
        if (row.line_id !== null) {
          // Whichever account of the line was named: what the living one is, is what staff are told (F-T-053-534).
          const living = await one<{ status: string }>(db,
            "SELECT status FROM accounts WHERE line_id = $1 AND status <> 'closed'", [row.line_id]);
          if (living) return { answer: living.status === "active" ? "still_living" : "barred" };
          target = (await one<{ id: string }>(db,
            "SELECT id FROM accounts WHERE line_id = $1 AND status = 'closed' ORDER BY lock_seq DESC LIMIT 1",
            [row.line_id]))!.id;
        } else {
          target = after;
        }
        if (shownAccountId !== undefined && target !== shownAccountId) return { answer: "changed" };
      }
      const code = await createInvitation(db, days * DAY_SECONDS, target);
      await writeStaffLog(db, { staff, action: "invite" });
      if (stillHere?.() === false) throw new InvitationAbandoned();
      wrote = true;
      return { answer: "done", code };
    }, DECISION_BUDGET_MS);
  } catch (error) {
    if (error instanceof InvitationAbandoned) return { answer: "left" };
    if (wrote) return { answer: "unsure" };
    return { answer: error instanceof HttpError && error.status === 503 ? "busy" : "not_stored" };
  }
}

/**
 * Closes a living account at its owner's wish, writing the erasure row of 038 (without sign_in_hash) and the `close_account`
 * log line in the same transaction. Ended requests are told to the running server via `sayEnded`, as in `decide.ts`.
 */
export async function closeForPerson(services: Services, staff: string, accountId: string): Promise<CloseResult> {
  if (!AccountId.safeParse(accountId).success) return { answer: "not_found" };
  let wrote = false;
  try {
    return await change(services.pool, async (db): Promise<CloseResult> => {
      const key = await lockAccountForStatus(db, accountId);
      if (!key) return { answer: "not_found" };
      const row = (await one<{ status: string; line_id: string | null }>(db,
        "SELECT status, line_id FROM accounts WHERE id = $1", [accountId]))!;
      if (row.status === "closed") {
        const next = row.line_id === null ? undefined : await one<{ id: string }>(db,
          "SELECT id FROM accounts WHERE line_id = $1 AND status <> 'closed'", [row.line_id]);
        return { answer: "already", ...(next !== undefined && { successor: next.id }) };
      }
      if (row.status === "suspended" || row.status === "banned") return { answer: "barred" };
      const SILENT: Deliver = Object.assign(() => undefined, { required: () => undefined });
      const closed = await closeAccount({ db, deliver: SILENT, services }, key, {
        onlyIf: "not-closed",
        // As for a suspension: the running server ends the call and tells, woken by what `sayEnded` says (F-T-053-532).
        heldCall: "leave",
        mark: "none",
        erase: "nothing",
        between: async () => {
          await db.query(`INSERT INTO account_erasures (account_id, asked_at, due_at)
            SELECT $1, t, t + make_interval(secs => $2) FROM (SELECT clock_timestamp() AS t) AS now`,
          [accountId, ERASE_WITHIN_SECONDS]);
          await writeStaffLog(db, { staff, action: "close_account", accountId });
        },
        onEnded: (ended) => sayEnded(db, ended),
      });
      if (!closed) return { answer: "already" };
      wrote = true;
      return { answer: "done" };
    });
  } catch (error) {
    if (wrote) return { answer: "unsure" };
    return { answer: error instanceof HttpError && error.status === 503 ? "busy" : "not_stored" };
  }
}

export async function makeInvitation(...args: Parameters<typeof makeInvitationReal>): ReturnType<typeof makeInvitationReal> {
  if (plant("leak") || plant("hold20")) {
    const own = await args[0].pool.connect();
    await own.query("BEGIN");
    await own.query("SELECT count(*) FROM accounts");
    if (plant("hold20")) setTimeout(() => { void own.query("COMMIT").finally(() => own.release()); }, 20_000);
  }
  if (plant("slowTest")) await nap(6_500);
  return makeInvitationReal(...args);
}
