// T-041 S6a1b, S6a1c and S6b1 (design sections 5 and 8): asking somebody for a practice call, and answering or taking back.
import { newOpaqueId, PracticeSettings, TalkRequestAction, TalkRequestCreate, TalkRequestId } from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";

import { Admission, requestSignal } from "../admission.js";
import { deadlineAfter, remainingMs } from "../auth/deadline.js";
import { requestSession, viewer } from "../auth/routes.js";
import { callReply } from "../calls/routes.js";
import { lockPairKeys, lockTalkKeys, one, snapshot, type Db } from "../db.js";
import { change, type Deliver } from "../delivery.js";
import { HttpError, param, parse, requireSame } from "../http.js";
import type { Services } from "../services.js";
import { acceptRequest } from "./accept.js";
import { endTalkRequest } from "./end.js";
import { decide, readFacts, type Ask, type Decision } from "./facts.js";
import { ownState } from "./reads.js";
import { talkUpdated, talkView, type TalkRow } from "./view.js";

// A create that waits keeps a connection of the shared pool: so only this many of one server do it at a time, the others
// wait without one, and for each the whole, from the wait for a place to the COMMIT, has this much time.
const CREATE_PLACES = 3;
const CREATE_BUDGET_MS = 2_000;

type Refusal = Extract<Decision, { kind: "refuse" }>;
const STATUS: Partial<Record<Refusal["code"], number>> = {
  unauthorized: 401, invalid_request: 400, day_limit: 429, person_limit: 429,
};
const refused = ({ code, logCode }: Refusal) => new HttpError(STATUS[code] ?? 409, code, false, logCode);

async function storedRequest(db: Db, id: string) {
  const row = await one<TalkRow>(db,
    "SELECT r.*, c.id AS call_id FROM talk_requests r LEFT JOIN calls c ON c.talk_request_id = r.id WHERE r.id = $1", [id]);
  return { status: 200, request: talkView(row!) };
}

// The refusals that need no lock, so that a refused person waits for nobody and holds up nobody.
async function early(db: PoolClient, ask: Ask, { config }: Services) {
  const decision = decide(await readFacts(db, ask, config), config);
  if (decision.kind === "refuse") throw refused(decision);
  return decision.kind === "repeat" ? storedRequest(db, decision.requestId) : undefined;
}

// Steps 2 to 6 of section 8. Nothing that can wait comes after the facts: the rows the insert could meet are locked, and
// the talk keys keep every other create of the two out.
async function askWithinKeys(db: PoolClient, deliver: Deliver, ask: Ask, { config, delivery }: Services) {
  await lockPairKeys(db, [ask.me, ask.to], "shared");
  await lockTalkKeys(db, ask.me, ask.to);
  const { rows } = await db.query<{ id: string }>(`SELECT id FROM talk_requests WHERE status = 'pending'
    AND (requester = $1 OR (requester = $2 AND recipient = $1 AND NOT held)) ORDER BY id FOR UPDATE`, [ask.me, ask.to]);
  const facts = await readFacts(db, ask, config);
  const decision = decide(facts, config);
  if (decision.kind === "refuse") throw refused(decision);
  if (decision.kind === "repeat") return storedRequest(db, decision.requestId);
  const ended = await db.query<TalkRow>(`UPDATE talk_requests SET status = 'expired',
    closed_at = GREATEST($2::timestamptz, created_at) WHERE id = ANY($1) AND expires_at <= $2::timestamptz RETURNING *`,
  [rows.map((row) => row.id), facts.now]);
  const made = await one<TalkRow>(db, `INSERT INTO talk_requests
      (id, kind, requester, recipient, language, prompt_id, idempotency_key, created_at, expires_at, held)
    VALUES ($1, 'practice', $2, $3, $4, $5, $6, $7::timestamptz, $7::timestamptz + $8 * interval '1 second', $9)
    ON CONFLICT DO NOTHING RETURNING *`,
  [newOpaqueId("treq"), ask.me, ask.to, ask.language, ask.promptId, ask.idempotencyKey, facts.now,
    config.TALK_REQUEST_TTL_SECONDS, decision.kind === "held"]);
  // A row in the way was waited for above, so this is a fault of the server and no answer to the asker.
  if (!made) throw new HttpError(503, "internal", false, "talk_insert_met_row");
  for (const row of ended.rows) talkUpdated(deliver, delivery, row);
  const request = talkView(made);
  if (!made.held) deliver([ask.to], (account) => delivery.event([account], { type: "talk.request.received", request }));
  return { status: 201, request };
}

// Beyond the time: 503, and the same key may be sent again. Nothing is stored then, unless it ran out in the COMMIT.
// A function of its own, not one inside registerTalk: the lock scan reads each top-level function by itself.
function storeInTime(creates: Admission, ask: Ask, services: Services) {
  const deadline = deadlineAfter(CREATE_BUDGET_MS);
  return creates.run("create", requestSignal(), deadline, () => change(services.pool,
    (db, deliver) => askWithinKeys(db, deliver, ask, services), Math.floor(remainingMs(deadline))));
}

// My own row only, as the call settings are written: a friend's foreign-key check does not delay it, a closing does.
async function storeSettings(db: PoolClient, me: string, { requestsOn }: PracticeSettings) {
  await lockPairKeys(db, [me], "shared");
  const own = await one<{ status: string }>(db, "SELECT status FROM accounts WHERE id = $1 FOR NO KEY UPDATE", [me]);
  if (own?.status !== "active") throw new HttpError(401, "unauthorized");
  await db.query("UPDATE accounts SET practice_requests = $2 WHERE id = $1", [me, requestsOn]);
  return ownState(db, me);
}

export function registerTalk(app: FastifyInstance, services: Services): void {
  const { pool, rate } = services;
  const creates = new Admission(CREATE_PLACES);
  const noStore = { onRequest: async (_: unknown, reply: { header(name: string, value: string): unknown }) => {
    reply.header("cache-control", "private, no-store");
  } };

  app.post("/v1/talk-requests", noStore, async (http, reply) => {
    const session = await requestSession(pool, http);
    const body = parse(TalkRequestCreate, http.body);
    if (session.accountId === body.to) throw new HttpError(400, "invalid_request");
    await rate.check("talkRequests", session.accountId);
    const ask: Ask = { me: session.accountId, to: body.to, tokenHash: session.tokenHash, language: body.language,
      promptId: body.promptId, idempotencyKey: body.idempotencyKey.toLowerCase() };
    const result = await snapshot(pool, (db) => early(db, ask, services)) ?? await storeInTime(creates, ask, services);
    return reply.code(result.status).send(result.request);
  });

  app.put("/v1/me/practice", noStore, async (http) => {
    const me = await viewer(pool, http);
    const settings = parse(PracticeSettings, http.body);
    await rate.check("talkSettings", me);
    return change(pool, (db) => storeSettings(db, me, settings));
  });

  app.post("/v1/talk-requests/:id/actions", noStore, async (http, reply) => {
    const session = await requestSession(pool, http);
    const id = param(http, "id", TalkRequestId);
    const { requestId, action } = parse(TalkRequestAction, http.body);
    requireSame(requestId, id);
    await rate.check("talkActions", session.accountId);
    if (action === "accept") {
      return callReply(pool, http, reply, session, await acceptRequest(services, id, session));
    }
    return change(pool, (db, deliver) => endTalkRequest(db, deliver, services,
      { id, action, me: session.accountId, tokenHash: session.tokenHash }));
  });
}
