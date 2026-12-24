// T-041 S6a2 (design sections 5 and 10): the three reads of practice requests. No write and no lock. A request is what is
// stored: one whose time is over reads `pending` until its end is stored.
import { PracticeOwnState, TalkRequest, TalkRequestId } from "@yaarian/shared";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { viewer } from "../auth/routes.js";
import { one, type Db } from "../db.js";
import { HttpError, LIST_LIMIT, listResponse, param } from "../http.js";
import type { Services } from "../services.js";
import { ownBar, ownBarSql } from "./facts.js";
import { talkView, type TalkRow } from "./view.js";

// Whose request it is to see: the asker's always, the other person's only when it was shown to them.
const MINE = "(r.requester = $1 OR (r.recipient = $1 AND NOT r.held))";

// The open ones, and an accepted one whose call still runs. There is no list of past requests. At most LIST_LIMIT, oldest
// first: beyond that the accepted one stays (the only one with a call id, so it sorts first), then the newest.
async function listed(db: Db, me: string) {
  const { rows } = await db.query<TalkRow>(`SELECT * FROM (
      SELECT r.*, NULL::text AS call_id FROM talk_requests r WHERE r.status = 'pending' AND ${MINE}
      UNION ALL SELECT r.*, c.id FROM calls c JOIN talk_requests r ON r.id = c.talk_request_id
        WHERE c.state = 'accepted' AND $1 IN (c.caller, c.callee) AND r.status = 'accepted' AND ${MINE}
      ORDER BY call_id, created_at DESC, id DESC LIMIT $2) AS kept
    ORDER BY created_at, id`, [me, LIST_LIMIT]);
  return listResponse(TalkRequest, rows.map(talkView));
}

// In any state. A stranger, an unknown id and the person asked by a held one get the same 404.
async function single(db: Db, me: string, id: string) {
  const row = await one<TalkRow>(db, `SELECT r.*, c.id AS call_id FROM talk_requests r
    LEFT JOIN calls c ON c.talk_request_id = r.id WHERE r.id = $2 AND ${MINE}`, [me, id]);
  if (!row) throw new HttpError(404, "not_found");
  return talkView(row);
}

/** What `GET` and `PUT /v1/me/practice` answer: the bar that holds for me, and my own switch. */
export async function ownState(db: Db, me: string): Promise<PracticeOwnState> {
  const row = await one<{ kindEnabled: boolean; restricted: boolean; emailConfirmed: boolean; requestsOn: boolean }>(db,
    `SELECT own.*, a.practice_requests AS "requestsOn" FROM accounts a, (${ownBarSql("$1")}) AS own
      WHERE a.id = $1 AND a.status = 'active'`, [me]);
  // No longer active since the sign-in was checked (F-T-048-142).
  if (!row) throw new HttpError(401, "unauthorized");
  return PracticeOwnState.parse({ state: ownBar(row.kindEnabled, row)?.code ?? "ready", requestsOn: row.requestsOn });
}

export function registerTalkReads(app: FastifyInstance, { pool }: Services): void {
  const noStore = { onRequest: async (_: FastifyRequest, reply: FastifyReply) => {
    reply.header("cache-control", "private, no-store");
  } };

  app.get("/v1/talk-requests", noStore, async (http) => listed(pool, await viewer(pool, http)));
  app.get("/v1/talk-requests/:id", noStore, async (http) => {
    const me = await viewer(pool, http);
    return single(pool, me, param(http, "id", TalkRequestId));
  });
  app.get("/v1/me/practice", noStore, async (http) => ownState(pool, await viewer(pool, http)));
}
