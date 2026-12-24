// T-041 S6a1b (design sections 5 and 8): asking somebody for a practice call. The 3 places and the 2 s limit of section 8
// come with S6a1c.
import { newOpaqueId, TalkRequestCreate } from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";

import { requestSession } from "../auth/routes.js";
import { lockPairKeys, lockTalkKeys, one, snapshot, type Db } from "../db.js";
import { change, type Deliver } from "../delivery.js";
import { HttpError, parse } from "../http.js";
import type { Services } from "../services.js";
import { decide, readFacts, type Ask, type Decision } from "./facts.js";
import { talkUpdated, talkView, type TalkRow } from "./view.js";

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

export function registerTalk(app: FastifyInstance, services: Services): void {
  const { pool, rate } = services;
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
    const result = await snapshot(pool, (db) => early(db, ask, services))
      ?? await change(pool, (db, deliver) => askWithinKeys(db, deliver, ask, services));
    return reply.code(result.status).send(result.request);
  });
}
