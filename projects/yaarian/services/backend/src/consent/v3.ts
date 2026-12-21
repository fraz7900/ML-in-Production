import {
  CallConsentConfirm, CallConsentConfirmed, CONSENT_WRITER_HEADER, ConsentNonce, friendshipWarmedUp, FriendshipId,
  OrderedConsentOffer, OrderedConsentReply, OrderedConsentUpdate, projectConsentState, ResourceRevision, type CallConsentState,
} from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";

import { viewer } from "../auth/routes.js";
import { dbNow, lockCallKey, one, transact } from "../db.js";
import { change, EVENT_PROTOCOL_V3, type Deliver, type V3Delivery } from "../delivery.js";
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
 * Warm-up is computed from a snapshot and never persisted here. A v3 write echoes one v3-only `consent.updated` to the
 * writer's own sockets after COMMIT (slice 6b); there is no friend event or push from v3 until the S3 notice job.
 * The writer and op nonces are never echoed or logged: they appear only in the request.
 */
interface PairRequest { friendship: FriendRow; scope: OrderedConsentScope }

async function warmedUpNow(db: PoolClient, friendship: FriendRow, { config }: Services): Promise<boolean> {
  if (friendship.warmed_up_at) return true;
  const { id, account_a, account_b, since } = friendship;
  const counts = (await one<{ a: number; b: number }>(db, `
    SELECT count(*) FILTER (WHERE sender = $2)::int AS a, count(*) FILTER (WHERE sender = $3)::int AS b
    FROM messages WHERE friendship_id = $1
  `, [id, account_a, account_b]))!;
  return friendshipWarmedUp({ messagesFromA: counts.a, messagesFromB: counts.b, friendsSince: since }, config.warmup, await dbNow(db));
}

// The era fence first, as the legacy routes do (D-180, F-T-030-1121): a process whose configured era is not the stored era
// serves nothing, and the barrier and every consent transaction share one lock order. Then the keys (A, P), then C for an OFF.
async function openPairRequest(db: PoolClient, services: Services, id: string, me: string, off: boolean): Promise<PairRequest> {
  const era = await readServingEra(db, services.config.CONSENT_ERA);
  const friendship = await keyedActiveFriendship(db, id, me);
  const friend = otherFriend(friendship, me);
  if (off) await lockCallKey(db, [me, friend], "shared");
  return { friendship, scope: { friendshipId: id, account: me, friend, era, warmedUp: await warmedUpNow(db, friendship, services) } };
}

// Plain read: the friend's own row is never locked, and only the viewer's toggle can show through `mutual`.
async function consentOn(db: PoolClient, friendshipId: string, account: string): Promise<boolean> {
  return !!(await one(db, "SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [friendshipId, account]));
}

async function sealOffer(db: PoolClient, { scope }: PairRequest, state: Omit<CallConsentState, "revision">, ownVersion: number) {
  const owner = (await one<{ generation: string }>(db,
    "SELECT generation::text FROM consent_owners WHERE friendship_id = $1 AND account_id = $2", [scope.friendshipId, scope.account]))!;
  const { receipt } = issueOffer(state, scope.account, owner.generation, scope.era);
  return OrderedConsentOffer.parse({ ...state, receipt, era: scope.era, ownVersion });
}

async function ownState({ scope }: PairRequest, db: PoolClient) {
  const mine = await consentOn(db, scope.friendshipId, scope.account);
  const mutual = mine && await consentOn(db, scope.friendshipId, scope.friend);
  return { friendshipId: scope.friendshipId, mine, mutual, warmedUp: scope.warmedUp };
}

async function readReply(db: PoolClient, request: PairRequest, writer: string) {
  const rows = await loadOrderedConsent(db, request.scope, writer);
  return OrderedConsentReply.parse({ offer: await sealOffer(db, request, await ownState(request, db), rows.ownVersion), high: rows.high });
}

/**
 * The ordered offer a v3 socket receives for a consent.updated, minted at dispatch for that recipient (D-182 item 4), so
 * every producer (v3 echo, legacy routes, the warm-up edge) reaches a v3 socket with a valid ordered offer. Pair keys and
 * the era fence as a pair request, then plain reads only: no owner or writer row is locked.
 */
export function orderedDelivery(services: Services): V3Delivery {
  return {
    async mint(db, account, friendshipId) {
      const request = await openPairRequest(db, services, friendshipId, account, false);
      const owner = (await one<{ own_version: string }>(db,
        "SELECT own_version::text FROM consent_owners WHERE friendship_id = $1 AND account_id = $2", [friendshipId, account]))!;
      return sealOffer(db, request, await ownState(request, db), Number(owner.own_version));
    },
  };
}

// A consent OFF locks the pair's live calls FOR SHARE (level 9, after the writer row) so no grant races it; it ends nothing.
async function lockLiveCalls(db: PoolClient, friendshipId: string): Promise<void> {
  await db.query("SELECT id FROM calls WHERE friendship_id = $1 AND state IN ('ringing', 'accepted') ORDER BY id FOR SHARE", [friendshipId]);
}

async function writeConsent(db: PoolClient, services: Services, deliver: Deliver, id: string, me: string, update: OrderedConsentUpdate) {
  const request = await openPairRequest(db, services, id, me, !update.enabled);
  const rows = await loadOrderedConsent(db, request.scope, update.writer);
  if (!update.enabled) await lockLiveCalls(db, id);
  // A refusal is a result: the unseen and warm-up refusals commit the writer's high and op, so the transaction commits.
  const decision = await decideOrderedConsent(db, request.scope, rows, update);
  if (decision.kind === "refused") return { status: 409, body: decision.conflict } as const;
  const { mine, mutual, warmedUp, ownVersion } = decision.offer;
  const offer = await sealOffer(db, request, { friendshipId: id, mine, mutual, warmedUp }, ownVersion);
  const state = projectConsentState(id, mine, mutual, warmedUp);
  deliver([me], (account) => services.delivery.event([account], { type: "consent.updated", state }, undefined, undefined, EVENT_PROTOCOL_V3));
  return { status: 200, body: OrderedConsentReply.parse({ offer, high: decision.high }) } as const;
}

async function confirmOrdered(db: PoolClient, services: Services, id: string, me: string, receipt: string) {
  const { scope } = await openPairRequest(db, services, id, me, false);
  const owner = (await one<{ generation: string; revision: string | null; value: number | null }>(db, `
    SELECT generation::text, confirmed_revision::text AS revision, confirmed_value AS value FROM consent_owners
    WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE
  `, [id, me]))!;
  const offered = openReceipt(receipt, me, id, scope.era);
  if (!offered) throw new HttpError(409, "conflict");
  if (Date.now() >= offered.expiresAt) throw new HttpError(410, "receipt_expired");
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

  app.get(path, async (request) => {
    const me = await viewer(pool, request);
    const id = param(request, "id", FriendshipId);
    const writer = parse(ConsentNonce, request.headers[CONSENT_WRITER_HEADER]);
    return transact(pool, async (db) => readReply(db, await openPairRequest(db, services, id, me, false), writer));
  });

  app.put(path, async (request, reply) => {
    const me = await viewer(pool, request);
    const id = param(request, "id", FriendshipId);
    const update = parse(OrderedConsentUpdate, request.body);
    requireSame(update.friendshipId, id);
    const { status, body } = await change(pool, (db, deliver) => writeConsent(db, services, deliver, id, me, update));
    return reply.code(status).send(body);
  });

  app.post(`${path}/confirm`, async (request) => {
    const me = await viewer(pool, request);
    const id = param(request, "id", FriendshipId);
    const { receipt } = parse(CallConsentConfirm, request.body);
    await rate.check("consentConfirm", me);
    return transact(pool, (db) => confirmOrdered(db, services, id, me, receipt));
  });
}
