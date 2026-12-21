import {
  CallConsentConfirm, CallConsentConfirmed, CONSENT_WRITER_HEADER, ConsentNonce, friendshipWarmedUp, FriendshipId,
  OrderedConsentOffer, OrderedConsentReply, OrderedConsentUpdate, projectConsentState, ResourceRevision, type CallConsentState,
} from "@yaarian/shared";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { setTimeout as sleep } from "node:timers/promises";
import type { Pool, PoolClient } from "pg";

import { budgetExpired, deadlineAfter, REQUEST_BUDGET_MS, remainingMs, requestDeadline, type Deadline } from "../auth/deadline.js";
import { viewer } from "../auth/routes.js";
import { transactWithin, type BudgetCaps } from "../budget.js";
import { dbNow, lockCallKey, one } from "../db.js";
import { changeWithin, type Deliver, type V3Delivery } from "../delivery.js";
import { keyedActiveFriendship, otherFriend, type FriendRow } from "../friends.js";
import { HttpError, param, parse, requireSame } from "../http.js";
import type { Services } from "../services.js";
import { readServingEra } from "./era.js";
import { decideOrderedConsent, loadOrderedConsent, type OrderedConsentScope } from "./ordering.js";
import { issueOffer, openReceipt } from "./receipts.js";

/**
 * The v3 consent routes (T-030 slice 6a; design #106 section 11 W2/W3; lock-coupling-design section 3; D-182). Mounted only
 * when CONSENT_V3_ENABLED is on (app.ts). Lock classes: GET, ON and confirm are pair requests (the era row FOR SHARE first,
 * then A shared, P shared, then the viewer's owner and writer rows FOR UPDATE); OFF also takes the call key C shared, and the pair's live
 * calls FOR SHARE after the writer row, and never ends a call (D-147). No friend row or friend consent row is locked.
 * Warm-up is computed from a snapshot and never persisted here, and it is read AFTER the owner-row lock, so the reply never
 * pairs a pre-wait warm-up with a post-wait toggle (F-T-030-1201).
 * W5 budgets (F-T-030-1202): each route runs under the 2 s ingress budget with a 1.5 s statement and 1 s lock cap and the
 * remaining budget per statement (budget.ts), aborting at zero with 503 and a rollback; GET, PUT and confirm, errors too,
 * are released at t+2 s after the transaction has finished; offers are sealed with expiry t+60 s from ingress, not from
 * sealing; a confirm whose receipt expires at or before its scheduled release gets 410 (F-T-030-1203). A v3 write echoes one
 * v3-only `consent.updated` to the writer's own sockets, queued after COMMIT and after that release (W5 "hold echo to release",
 * slice 6b); there is no friend event or push from v3 until the S3 notice job.
 * The writer and op nonces are never echoed or logged: they appear only in the request.
 */
type PairScope = Omit<OrderedConsentScope, "warmedUp">;
interface PairRequest { friendship: FriendRow; scope: PairScope; arrivedAt: number }
interface Arrival { deadline: Deadline; arrivedAt: number }
const CONSENT_CAPS: BudgetCaps = { statementCapMs: 1_500, lockCapMs: 1_000 };

// Ingress t is stamped by markIngress before the body is read (auth/deadline.ts); `arrivedAt` is its wall-clock time.
function arrival(request: FastifyRequest): Arrival {
  const deadline = requestDeadline(request) ?? deadlineAfter(REQUEST_BUDGET_MS);
  return { deadline, arrivedAt: Date.now() - (performance.now() - (deadline.expiresAt - REQUEST_BUDGET_MS)) };
}

async function untilRelease({ deadline }: Pick<Arrival, "deadline">): Promise<void> {
  const wait = remainingMs(deadline);
  if (wait > 0) await sleep(wait);
}

// Release at t+2 s, errors too (W5). The work has already settled, so a held reply holds no lock and no connection.
async function releasedAtDeadline<T>(timing: Arrival, work: () => Promise<T>): Promise<T> {
  const settled = await work().then((value) => ({ ok: true as const, value }), (error: unknown) => ({ ok: false as const, error }));
  await untilRelease(timing);
  if (!settled.ok) throw settled.error;
  return settled.value;
}

// A wait outside the transaction budget (the rate check) ends at the ingress deadline with the class's 503, and then no
// transaction is started (F-T-030-1242). The late wait's own result is dropped.
async function beforeDeadline<T>({ deadline }: Arrival, wait: Promise<T>): Promise<T> {
  wait.catch(() => undefined);
  const left = remainingMs(deadline);
  if (left <= 0) throw budgetExpired();
  let timer: NodeJS.Timeout | undefined;
  const expiry = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(budgetExpired()), left); });
  try {
    return await Promise.race([wait, expiry]);
  } finally {
    clearTimeout(timer);
  }
}

const inBudget = <T>(pool: Pool, { deadline }: Arrival, operation: (db: PoolClient) => Promise<T>) =>
  transactWithin(pool, Math.floor(remainingMs(deadline)), operation, CONSENT_CAPS);

// Fresh read, called after the owner-row lock (F-T-030-1201): `warmed_up_at` and the counts come from the same wait.
async function warmedUpNow(db: PoolClient, friendship: FriendRow, { config }: Services): Promise<boolean> {
  const { id, account_a, account_b } = friendship;
  const fresh = (await one<{ warmed: boolean; since: Date }>(db, "SELECT warmed_up_at IS NOT NULL AS warmed, since FROM friendships WHERE id = $1", [id]))!;
  if (fresh.warmed) return true;
  const counts = (await one<{ a: number; b: number }>(db, `
    SELECT count(*) FILTER (WHERE sender = $2)::int AS a, count(*) FILTER (WHERE sender = $3)::int AS b
    FROM messages WHERE friendship_id = $1
  `, [id, account_a, account_b]))!;
  return friendshipWarmedUp({ messagesFromA: counts.a, messagesFromB: counts.b, friendsSince: fresh.since }, config.warmup, await dbNow(db));
}

// Locks the viewer's owner and writer rows (this is the wait), then reads the warm-up for the decision (a write's own toggle
// is decided under that lock). `loadOrderedConsent` reads only the friendship and account ids of the scope.
async function loadThenWarm(db: PoolClient, services: Services, { friendship, scope }: PairRequest, writer: string) {
  const rows = await loadOrderedConsent(db, { ...scope, warmedUp: false }, writer);
  return { rows, scope: { ...scope, warmedUp: await warmedUpNow(db, friendship, services) } };
}

// The era fence first, as the legacy routes do (D-180, F-T-030-1121): a process whose configured era is not the stored era
// serves nothing, and the barrier and every consent transaction share one lock order. Then the keys (A, P), then C for an OFF.
async function openPairRequest(db: PoolClient, services: Services, id: string, me: string, off: boolean,
  arrivedAt: number): Promise<PairRequest> {
  const era = await readServingEra(db, services.config.CONSENT_ERA);
  const friendship = await keyedActiveFriendship(db, id, me);
  const friend = otherFriend(friendship, me);
  if (off) await lockCallKey(db, [me, friend], "shared");
  return { friendship, scope: { friendshipId: id, account: me, friend, era }, arrivedAt };
}

// Plain reads: the friend's own row is never locked, and only the viewer's toggle can show through `mutual`.
// One statement, so one snapshot: `mutual` is true only when both toggles were on at the same instant (F-T-030-1301).
async function bothToggles(db: PoolClient, { friendshipId, account, friend }: PairScope): Promise<{ mine: boolean; friend: boolean }> {
  return (await one<{ mine: boolean; friend: boolean }>(db, `
    SELECT EXISTS (SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2) AS mine,
      EXISTS (SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $3) AS friend
  `, [friendshipId, account, friend]))!;
}

async function sealOffer(db: PoolClient, { scope, arrivedAt }: PairRequest, state: Omit<CallConsentState, "revision">, ownVersion: number) {
  const owner = (await one<{ generation: string }>(db,
    "SELECT generation::text FROM consent_owners WHERE friendship_id = $1 AND account_id = $2", [scope.friendshipId, scope.account]))!;
  const { receipt } = issueOffer(state, scope.account, owner.generation, scope.era, arrivedAt);
  return OrderedConsentOffer.parse({ ...state, receipt, era: scope.era, ownVersion });
}

// The toggle is read BEFORE the warm-up: warm-up only moves from false to true, so a reply with mine=true always has
// warmedUp=true, whichever writer (a v3 write, or a legacy ON in development) commits in between (F-T-030-1201, 1221).
async function ownState(db: PoolClient, services: Services, { friendship, scope }: PairRequest) {
  const { mine, friend } = await bothToggles(db, scope);
  const warmedUp = await warmedUpNow(db, friendship, services);
  const mutual = mine && friend;
  return { friendshipId: scope.friendshipId, mine, mutual, warmedUp };
}

async function readReply(db: PoolClient, services: Services, request: PairRequest, writer: string) {
  const rows = await loadOrderedConsent(db, { ...request.scope, warmedUp: false }, writer);
  return OrderedConsentReply.parse({ offer: await sealOffer(db, request, await ownState(db, services, request), rows.ownVersion), high: rows.high });
}

/**
 * The ordered offer a v3 socket receives for a consent.updated, minted at dispatch for that recipient (D-182 item 4), so
 * every producer (v3 echo, legacy routes, the warm-up edge) reaches a v3 socket with a valid ordered offer. Pair keys and
 * the era fence as a pair request, then plain reads only: no owner or writer row is locked. The TTL counts from the mint.
 */
export function orderedDelivery(services: Services): V3Delivery {
  return {
    async mint(db, account, friendshipId) {
      const request = await openPairRequest(db, services, friendshipId, account, false, Date.now());
      const owner = (await one<{ own_version: string }>(db,
        "SELECT own_version::text FROM consent_owners WHERE friendship_id = $1 AND account_id = $2", [friendshipId, account]))!;
      return sealOffer(db, request, await ownState(db, services, request), Number(owner.own_version));
    },
  };
}

// A consent OFF locks the pair's live calls FOR KEY SHARE (level 9, after the writer row): it conflicts with every grant (call
// FOR UPDATE) but not with cleanRoom's FOR NO KEY UPDATE, so no grant races it and it never waits for LiveKit; it ends nothing.
async function lockLiveCalls(db: PoolClient, friendshipId: string): Promise<void> {
  await db.query("SELECT id FROM calls WHERE friendship_id = $1 AND state IN ('ringing', 'accepted') ORDER BY id FOR KEY SHARE", [friendshipId]);
}

async function writeConsent(db: PoolClient, services: Services, arrival: Arrival, deliver: Deliver, id: string, me: string,
  update: OrderedConsentUpdate) {
  const request = await openPairRequest(db, services, id, me, !update.enabled, arrival.arrivedAt);
  const { rows, scope } = await loadThenWarm(db, services, request, update.writer);
  if (!update.enabled) await lockLiveCalls(db, id);
  // A refusal is a result: the unseen and warm-up refusals commit the writer's high and op, so the transaction commits.
  const decision = await decideOrderedConsent(db, scope, rows, update);
  if (decision.kind === "refused") return { status: 409, body: decision.conflict } as const;
  const { mine, mutual, warmedUp, ownVersion } = decision.offer;
  const offer = await sealOffer(db, request, { friendshipId: id, mine, mutual, warmedUp }, ownVersion);
  const state = projectConsentState(id, mine, mutual, warmedUp);
  deliver([me], (account) => services.delivery.event([account], { type: "consent.updated", state }, undefined, undefined, offer));
  return { status: 200, body: OrderedConsentReply.parse({ offer, high: decision.high }) } as const;
}

async function confirmOrdered(db: PoolClient, services: Services, arrival: Arrival, id: string, me: string, receipt: string) {
  const { scope } = await openPairRequest(db, services, id, me, false, arrival.arrivedAt);
  const owner = (await one<{ generation: string; revision: string | null; value: number | null }>(db, `
    SELECT generation::text, confirmed_revision::text AS revision, confirmed_value AS value FROM consent_owners
    WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE
  `, [id, me]))!;
  const offered = openReceipt(receipt, me, id, scope.era);
  if (!offered) throw new HttpError(409, "conflict");
  // Checked under the lock against the SCHEDULED release t+2 s, not against now: a receipt that expires at or before the
  // release is already expired when the client gets the answer (W5, F-T-030-1203).
  if (offered.expiresAt <= arrival.arrivedAt + REQUEST_BUDGET_MS) throw new HttpError(410, "receipt_expired");
  if (offered.generation !== owner.generation) throw new HttpError(409, "conflict");
  const revision = ResourceRevision.parse(owner.revision === null ? 1 : Number(owner.revision) + Number(owner.value !== offered.value));
  await db.query(`
    UPDATE consent_owners SET confirmed_revision = $3, confirmed_value = $4, generation = generation + 1
    WHERE friendship_id = $1 AND account_id = $2
  `, [id, me, revision, offered.value]);
  return CallConsentConfirmed.parse({ revision });
}

export function registerConsentV3(app: FastifyInstance, services: Services): void {
  const { pool, rate } = services;
  const path = "/v3/friendships/:id/call-consent";

  // An error Fastify answers before the handler runs (a malformed or oversized body, an unsupported content type) is held to
  // the same t+2 s release as every other reply (W5, F-T-030-1241). Replies the handler already held find the time spent.
  app.addHook("onSend", async (request, _reply, payload) => {
    const timing = request.routeOptions.url?.startsWith("/v3/friendships/") ? requestDeadline(request) : undefined;
    if (timing) await untilRelease({ deadline: timing });
    return payload;
  });

  app.get(path, async (request) => {
    const timing = arrival(request);
    return releasedAtDeadline(timing, async () => {
      const me = await viewer(pool, request);
      const id = param(request, "id", FriendshipId);
      const writer = parse(ConsentNonce, request.headers[CONSENT_WRITER_HEADER]);
      return inBudget(pool, timing, async (db) =>
        readReply(db, services, await openPairRequest(db, services, id, me, false, timing.arrivedAt), writer));
    });
  });

  app.put(path, async (request, reply) => {
    const timing = arrival(request);
    const { status, body } = await releasedAtDeadline(timing, async () => {
      const me = await viewer(pool, request);
      const id = param(request, "id", FriendshipId);
      const update = parse(OrderedConsentUpdate, request.body);
      requireSame(update.friendshipId, id);
      // The echo is queued after COMMIT and after the t+2 s release, so it never overtakes the reply (W5).
      return changeWithin(pool, { ms: Math.floor(remainingMs(timing.deadline)), caps: CONSENT_CAPS, release: () => untilRelease(timing) },
        (db, deliver) => writeConsent(db, services, timing, deliver, id, me, update));
    });
    return reply.code(status).send(body);
  });

  app.post(`${path}/confirm`, async (request) => {
    const timing = arrival(request);
    return releasedAtDeadline(timing, async () => {
      const me = await viewer(pool, request);
      const id = param(request, "id", FriendshipId);
      const { receipt } = parse(CallConsentConfirm, request.body);
      await beforeDeadline(timing, rate.check("consentConfirm", me));
      return inBudget(pool, timing, (db) => confirmOrdered(db, services, timing, id, me, receipt));
    });
  });
}
