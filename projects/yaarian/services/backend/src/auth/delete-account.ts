// T-052 E4: `DELETE /v1/account`, one's own account only. The promise is the contract, shared `deletion.ts`. Nothing is
// erased here: the row of 038 says by when. Nothing is logged but the route's ordinary line.
import { AccountDeleted, SessionToken } from "@yaarian/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";

import { lockAccountForStatus, one, type Db } from "../db.js";
import { change, type Deliver } from "../delivery.js";
import { HttpError } from "../http.js";
import type { Services } from "../services.js";
import { isBarred } from "./barred.js";
import { closeAccount, endForBarred } from "./close-account.js";
import { digest } from "./replace.js";
import { requestSession } from "./routes.js";
import { lookupSession, type Session } from "./session-lookup.js";

// The contents are erased within this time after the request.
export const ERASE_WITHIN_DAYS = 30;
// For this long the sign-in that asked gets the same answer again, and nothing else.
export const ANSWER_KEPT_HOURS = 24;
// The whole transaction, waits included.
export const DELETION_BUDGET_MS = 5_000;
const DAY_SECONDS = 86_400;

interface Asked { accountId: string; dueAt: Date }

const askedBy = (db: Db, tokenHash: string) => one<Asked>(db, `SELECT account_id AS "accountId", due_at AS "dueAt"
  FROM account_erasures WHERE sign_in_hash = $1 AND sign_in_kept_until > clock_timestamp()`, [tokenHash]);

// Seconds, not days: a day of make_interval is longer or shorter where the database's time zone changes its clocks.
const record = async (db: PoolClient, { accountId, tokenHash }: Session): Promise<Date> => (await one<{ dueAt: Date }>(db, `
  INSERT INTO account_erasures (account_id, asked_at, due_at, sign_in_hash, sign_in_kept_until)
  SELECT $1, t, t + make_interval(secs => $3), $2, t + make_interval(secs => $4) FROM (SELECT clock_timestamp() AS t) AS now
  RETURNING due_at AS "dueAt"
`, [accountId, tokenHash, ERASE_WITHIN_DAYS * DAY_SECONDS, ANSWER_KEPT_HOURS * 3_600]))!.dueAt;

// The account's key first, then everything is read again under it. `refusal` is thrown only if nothing was deleted by
// this sign-in: a deletion that happened is never answered with the rate limit.
async function erase(services: Services, db: PoolClient, deliver: Deliver, signedIn: Session,
  refusal: unknown): Promise<Date> {
  const key = await lockAccountForStatus(db, signedIn.accountId);
  const done = await askedBy(db, signedIn.tokenHash);
  if (done) return done.dueAt;
  if (refusal) throw refusal;
  const session = await lookupSession(db, signedIn.tokenHash);
  if (!key || !session || session.status === "closed") throw new HttpError(401, "unauthorized");
  let dueAt: Date | undefined;
  const write = async () => { dueAt = await record(db, session); };
  const tx = { db, deliver, services };
  // A suspended or banned account stays what it is, so that its phone stays refused.
  if (isBarred(session)) await endForBarred(tx, key, { between: write, heldCall: "within-budget" });
  else if (!await closeAccount(tx, key, { onlyIf: "not-closed", between: write, heldCall: "within-budget",
    mark: "none", erase: "nothing" })) throw new HttpError(401, "unauthorized");
  return dueAt!;
}

// `unknownCallers`: the small pool where a wrong key is looked up (T-030), so that it takes nothing from those signed in.
export function registerAccountDeletion(app: FastifyInstance, services: Services, unknownCallers: Pool): void {
  const { pool, rate } = services;
  const noStore = { onRequest: async (_: FastifyRequest, reply: FastifyReply) => {
    reply.header("cache-control", "no-store");
  } };
  const answer = (dueAt: Date) => AccountDeleted.parse({ eraseBy: dueAt.toISOString() });
  // What the limit says, to be thrown only where it may be.
  const counted = (accountId: string): Promise<unknown> =>
    rate.check("accountDeletion", accountId).then(() => undefined, (error: unknown) => error);

  // The answer for a sign-in that is over because it deleted the account.
  async function again(request: FastifyRequest, error: unknown) {
    const token = SessionToken.safeParse(/^Bearer ([^ ]+)$/i.exec(request.headers.authorization ?? "")?.[1]);
    const done = error instanceof HttpError && error.status === 401 && token.success
      ? await askedBy(unknownCallers, digest(token.data)) : undefined;
    if (!done) throw error;
    await counted(done.accountId);
    return answer(done.dueAt);
  }

  app.delete("/v1/account", noStore, async (request) => {
    if (request.body !== undefined) throw new HttpError(400, "invalid_request");
    let session: Session;
    try {
      session = await requestSession(pool, request, { whileSuspended: true });
    } catch (error) {
      return again(request, error);
    }
    const refusal = await counted(session.accountId);
    return answer(await change(pool, (db, deliver) => erase(services, db, deliver, session, refusal), DELETION_BUDGET_MS));
  });
}
