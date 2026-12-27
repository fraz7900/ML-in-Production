import {
  FRIEND_REQUEST_TTL_DAYS, FriendRequest, FriendRequestAction, FriendRequestAnswer, FriendRequestCreate,
  FriendRequestId, Friendship, FriendshipOpener, INTRO_PROMPTS, introUsesSenderProfile, newOpaqueId,
  type IntroPromptId,
} from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";

import { viewer } from "./auth/routes.js";
import { usesCatalog } from "./catalog.js";
import { DAY_MS } from "./config.js";
import {
  blocked, dbNow, lineBlocked, lineBlockedSql, lockMembership, lockPairKeys, one, readAccounts, shown, snapshot,
  type Account, type Db,
} from "./db.js";
import { change, type Deliver, type Delivery } from "./delivery.js";
import { HttpError, LIST_LIMIT, listResponse, param, parse, requireSame } from "./http.js";
import type { Services } from "./services.js";

type ConsentColumns = {
  [Key in `consent_confirmed_revision_${"a" | "b"}`]: string | null;
} & {
  [Key in `consent_confirmed_value_${"a" | "b"}`]: number | null;
} & {
  [Key in `consent_${"generation" | "write_stamp"}_${"a" | "b"}`]: string;
};

export interface FriendRow extends ConsentColumns {
  id: string;
  account_a: string;
  account_b: string;
  since: Date;
  warmed_up_at: Date | null;
  removed_at: Date | null;
}

export interface RequestRow {
  id: string;
  sender: string;
  recipient: string;
  intro_prompt_id: string;
  intro_language: string | null;
  intro_interest: string | null;
  status: FriendRequest["status"];
  created_at: Date;
  expires_at: Date;
  held: boolean;
}

interface OpenerColumns {
  opener_asked_by: string | null;
  opener_prompt_id: string | null;
  opener_language: string | null;
  opener_interest: string | null;
}

// The question of a friendship, for both people. One whose prompt a later version no longer knows is left out.
function openerOf(row: OpenerColumns): { opener?: FriendshipOpener } {
  if (row.opener_asked_by === null) return {};
  const opener = FriendshipOpener.safeParse({ askedBy: row.opener_asked_by, introPromptId: row.opener_prompt_id,
    ...row.opener_language !== null && { introLanguage: row.opener_language },
    ...row.opener_interest !== null && { introInterest: row.opener_interest } });
  return opener.success ? { opener: opener.data } : {};
}

// The one view of a friendship for both GET /v1/friendships and the accept answer (F-T-055-153).
function friendshipView(row: { id: string; friend: string; friendHandle: string; since: Date } & OpenerColumns): Friendship {
  const { id, friend, friendHandle, since, opener_asked_by, opener_prompt_id, opener_language, opener_interest } = row;
  return Friendship.parse({
    id, friend, friendHandle, since: since.toISOString(),
    ...openerOf({ opener_asked_by, opener_prompt_id, opener_language, opener_interest }),
  });
}

// A held request (T-048 S4) is one its recipient never sees, whatever becomes of it: they are line-blocked towards its
// sender, and must not learn of that block. No event, no push, no list entry, and an action on it reads as on none.
const sees = (row: RequestRow, account: string) => row.sender === account || (row.recipient === account && !row.held);

export function requestView(row: RequestRow): FriendRequest {
  return FriendRequest.parse({
    id: row.id, from: row.sender, to: row.recipient, introPromptId: row.intro_prompt_id,
    ...(row.intro_language === null ? {} : { introLanguage: row.intro_language }),
    ...(row.intro_interest === null ? {} : { introInterest: row.intro_interest }),
    status: row.status, createdAt: row.created_at.toISOString(), expiresAt: row.expires_at.toISOString(),
  });
}

// Who is told of a change: those of the two who see it. `closed` is an account that has just been closed: it has no
// sign-in left, and its half would only take places of the delivery queue from those who wait (F-T-048-164).
// A row that the contract refuses costs its own event only, as for a talk request: its end is stored all the same, so a
// bar by staff does not depend on an event that nobody is sent (F-T-053-239).
export function requestUpdated(deliver: Deliver, delivery: Delivery, row: RequestRow, closed?: string): void {
  let request: ReturnType<typeof requestView>;
  try {
    request = requestView(row);
  } catch {
    delivery.warnEventRefused("friend");
    return;
  }
  deliver([request.from, request.to].filter((account) => account !== closed && sees(row, account)),
    (account) => delivery.event([account], { type: "friend.request.updated", request }));
}

export function orderedPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

export function otherFriend(friendship: FriendRow, id: string): string {
  return friendship.account_a === id ? friendship.account_b : friendship.account_a;
}

// The keyed pair request of design section 3: A shared and P shared (taken again, at once, if the caller already holds
// them), then ONE plain statement for the friendship, both account statuses and the block. No account or friendship row
// lock, so a friend's concurrent write to either never delays it. The membership key excludes block, unfriend, request
// create and respond for the pair; the account status is read unlocked (a suspension slice takes A exclusive, OQ-6).
export async function keyedActiveFriendship(db: PoolClient, id: string, me: string): Promise<FriendRow> {
  const initial = await one<FriendRow>(db, "SELECT * FROM friendships WHERE id = $1", [id]);
  if (!initial || (initial.account_a !== me && initial.account_b !== me)) throw new HttpError(404, "not_found");
  await lockPairKeys(db, [initial.account_a, initial.account_b], "shared");
  return checkedFriendship(db, id, me);
}

// The one plain read and the checks of `keyedActiveFriendship`, for a caller that already holds the pair keys in the mode it needs
// (a legacy consent OFF holds P exclusive and must not add a second, shared entry for the same key).
export async function checkedFriendship(db: PoolClient, id: string, me: string): Promise<FriendRow> {
  const row = await one<FriendRow & { status_a: Account["status"]; status_b: Account["status"]; is_blocked: boolean }>(db, `
    SELECT f.*, a.status AS status_a, b.status AS status_b,
      EXISTS (SELECT 1 FROM blocks WHERE (blocker = f.account_a AND target = f.account_b)
        OR (blocker = f.account_b AND target = f.account_a)) AS is_blocked
    FROM friendships f JOIN accounts a ON a.id = f.account_a JOIN accounts b ON b.id = f.account_b WHERE f.id = $1
  `, [id]);
  const { status_a: statusA, status_b: statusB, is_blocked: isBlocked, ...friendship } = row!;
  const [mine, theirs] = friendship.account_a === me ? [statusA, statusB] : [statusB, statusA];
  if (mine !== "active") throw new HttpError(401, "unauthorized");
  if (friendship.removed_at || isBlocked || theirs !== "active") throw new HttpError(404, "not_found");
  return friendship;
}

// Maintenance only (design section 3 "Lists and reads"): a pending request past its expiry is projected as `expired` on
// read, and this sweep persists it. SKIP LOCKED in ID order, so it never waits for a row a party holds and never locks
// rows in an unordered way; a skipped row is expired by the next sweep.
export async function expireRequests(db: PoolClient, deliver: Deliver, delivery: Delivery) {
  const { rows } = await db.query<RequestRow>(`
    WITH due AS (
      SELECT id FROM friend_requests WHERE status = 'pending' AND expires_at <= clock_timestamp()
      ORDER BY id FOR UPDATE SKIP LOCKED
    ) UPDATE friend_requests r SET status = 'expired' FROM due WHERE r.id = due.id RETURNING r.*
  `);
  for (const row of rows) requestUpdated(deliver, delivery, row);
}

export async function cancelRequests(db: PoolClient, deliver: Deliver, delivery: Delivery, a: string, b: string) {
  const { rows } = await db.query<RequestRow>(`
    UPDATE friend_requests SET status = CASE WHEN expires_at <= clock_timestamp() THEN 'expired'
      WHEN sender = $2 THEN 'declined' ELSE 'cancelled' END
    WHERE status = 'pending' AND ((sender = $1 AND recipient = $2) OR (sender = $2 AND recipient = $1))
    RETURNING *
  `, [a, b]);
  for (const row of rows) requestUpdated(deliver, delivery, row);
}

// Every pending request of an account that is being closed ends as after a block by it: its own are cancelled, those it
// received declined. The caller holds the account key exclusive, so none is being made or answered; the sweep takes no key
// and may hold rows, so they are locked first, in ID order.
export async function endRequestsOf(db: PoolClient, deliver: Deliver, delivery: Delivery, id: string) {
  const { rows } = await db.query<RequestRow>(`
    WITH open AS (
      SELECT id FROM friend_requests WHERE status = 'pending' AND (sender = $1 OR recipient = $1) ORDER BY id FOR UPDATE
    ) UPDATE friend_requests r SET status = CASE WHEN r.expires_at <= clock_timestamp() THEN 'expired'
      WHEN r.sender = $1 THEN 'cancelled' ELSE 'declined' END
    FROM open WHERE r.id = open.id RETURNING r.*
  `, [id]);
  for (const row of rows) requestUpdated(deliver, delivery, row, id);
  return rows.map((row) => row.id);
}

// Every refusal of request create that does not need the pair key. Run on the pool as the plain-read precheck, then
// again under the pair key, where its reads are authoritative.
async function checkCreate(db: Db, me: string, body: FriendRequestCreate, friendCallsEnabled: boolean): Promise<void> {
  const accounts = await readAccounts(db, me, body.to);
  const sender = accounts.get(me);
  const target = accounts.get(body.to);
  if (sender?.status !== "active") throw new HttpError(401, "unauthorized");
  if (target?.status !== "active" || !target.declared_adult || await blocked(db, me, body.to) ||
    await lineBlocked(db, me, body.to) || !await shown(db, me, body.to)) {
    throw new HttpError(404, "not_found");
  }
  const introHasPlaceholder = body.introInterest !== undefined || body.introLanguage !== undefined;
  if ((!friendCallsEnabled && body.introPromptId === "voice_later") ||
    (introHasPlaceholder && !sender.profile_set) || !introUsesSenderProfile(body, sender) ||
    !usesCatalog(body.introInterest ? [body.introInterest] : [], body.introLanguage ? [body.introLanguage] : [])) {
    throw new HttpError(400, "invalid_request");
  }
  if (await one(db, "SELECT 1 FROM friendships WHERE account_a = $1 AND account_b = $2 AND removed_at IS NULL", orderedPair(me, body.to))) {
    throw new HttpError(409, "conflict");
  }
}

// The plain-read precheck of a request action: unknown or foreign request 404, inactive caller 401, and a request that
// already left `pending` 409 (it never returns to pending). Returns the request for the locked path.
async function checkRespond(db: Db, id: string, me: string): Promise<RequestRow> {
  const initial = await one<RequestRow>(db, "SELECT * FROM friend_requests WHERE id = $1", [id]);
  if (!initial || !sees(initial, me)) throw new HttpError(404, "not_found");
  const accounts = await readAccounts(db, initial.sender, initial.recipient);
  if (accounts.get(me)?.status !== "active") throw new HttpError(401, "unauthorized");
  if (initial.status !== "pending") throw new HttpError(409, "conflict");
  return initial;
}

export function registerFriends(app: FastifyInstance, { pool, config, delivery, rate }: Services): void {
  // Read-only (H-148): a pending request past its expiry is listed as `expired`; only maintenance writes it.
  app.get("/v1/friend-requests", async (http) => {
    const me = await viewer(pool, http);
    const { rows } = await pool.query<RequestRow & { as_of: Date }>(`
      SELECT *, clock_timestamp() AS as_of FROM friend_requests WHERE sender = $1 OR (recipient = $1 AND NOT held)
      ORDER BY created_at DESC, id LIMIT $2
    `, [me, LIST_LIMIT]);
    return listResponse(FriendRequest, rows.map((row) =>
      requestView(row.status === "pending" && row.expires_at <= row.as_of ? { ...row, status: "expired" } : row)));
  });

  app.post("/v1/friend-requests", async (http, reply) => {
    const me = await viewer(pool, http);
    const body = parse(FriendRequestCreate, http.body);
    if (me === body.to) throw new HttpError(400, "invalid_request");
    await rate.check("requests", me);
    // Plain-read fast path: a refusal that a snapshot already decides never queues for the pair key (F-T-029-141).
    await snapshot(pool, (db) => checkCreate(db, me, body, config.FRIEND_CALLS_ENABLED));
    const result = await change(pool, async (db, deliver) => {
      await lockMembership(db, me, body.to);
      await checkCreate(db, me, body, config.FRIEND_CALLS_ENABLED);
      const now = await dbNow(db);
      const { rows } = await db.query<RequestRow>(`
        UPDATE friend_requests SET status = 'expired' WHERE status = 'pending' AND expires_at <= $3
        AND ((sender = $1 AND recipient = $2) OR (sender = $2 AND recipient = $1)) RETURNING *
      `, [me, body.to, now]);
      for (const row of rows) requestUpdated(deliver, delivery, row);
      const expiresAt = new Date(now.getTime() + FRIEND_REQUEST_TTL_DAYS * DAY_MS);
      const row = await one<RequestRow>(db, `
        INSERT INTO friend_requests
          (id, sender, recipient, intro_prompt_id, intro_language, intro_interest, created_at, expires_at, held)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8, ${lineBlockedSql("$3", "$2")}) ON CONFLICT DO NOTHING RETURNING *
      `, [newOpaqueId("freq"), me, body.to, body.introPromptId, body.introLanguage, body.introInterest, now, expiresAt]);
      if (!row) throw new HttpError(409, "conflict", true);
      const request = requestView(row);
      const told = sees(row, body.to) ? [body.to] : [];
      deliver(told, (account) => delivery.event([account], { type: "friend.request.received", request }));
      deliver(told, (account) => delivery.standard(account, { kind: "friend.request.received" }));
      return request;
    });
    return reply.code(201).send(result);
  });

  app.post("/v1/friend-requests/:id/actions", async (http) => {
    const me = await viewer(pool, http);
    const id = param(http, "id", FriendRequestId);
    const body = parse(FriendRequestAction, http.body);
    requireSame(body.requestId, id);
    // Plain-read fast path: a terminal request answers 409 without the pair key (F-T-029-141).
    const initial = await snapshot(pool, (db) => checkRespond(db, id, me));
    return change(pool, async (db, deliver) => {
      await lockMembership(db, initial.sender, initial.recipient);
      const accounts = await readAccounts(db, initial.sender, initial.recipient);
      if (accounts.get(me)?.status !== "active") throw new HttpError(401, "unauthorized");
      const row = (await one<RequestRow>(db, "SELECT * FROM friend_requests WHERE id = $1 FOR UPDATE", [id]))!;
      // The precheck answered 404 already, and `held` never changes: no request reaches this line with a held row of
      // its own. It stays because what follows writes and tells: the rule must not rest on the precheck alone.
      if (!sees(row, me)) throw new HttpError(404, "not_found");
      if (row.status !== "pending") throw new HttpError(409, "conflict");
      const now = await dbNow(db);
      if (row.expires_at <= now) {
        await db.query("UPDATE friend_requests SET status = 'expired' WHERE id = $1", [id]);
        requestUpdated(deliver, delivery, { ...row, status: "expired" });
        throw new HttpError(409, "conflict", true);
      }
      if ((body.action === "cancel" ? row.sender : row.recipient) !== me) throw new HttpError(404, "not_found");
      if (await blocked(db, row.sender, row.recipient) ||
        [...accounts.values()].some((account) => account.status !== "active" || !account.declared_adult)) {
        throw new HttpError(404, "not_found");
      }
      const status = { accept: "accepted", decline: "declined", cancel: "cancelled" }[body.action] as RequestRow["status"];
      const changed = await one(db, `
        UPDATE friend_requests SET status = $2 WHERE id = $1 AND expires_at > clock_timestamp() RETURNING id
      `, [id, status]);
      if (!changed) {
        await db.query("UPDATE friend_requests SET status = 'expired' WHERE id = $1", [id]);
        requestUpdated(deliver, delivery, { ...row, status: "expired" });
        throw new HttpError(409, "conflict", true);
      }
      let friendship: Friendship | undefined;
      if (body.action === "accept") {
        const friendshipId = newOpaqueId("fshp");
        // Only a question opens the chat (T-055). The row is new, so an earlier friendship's question is not here.
        const asked = INTRO_PROMPTS[row.intro_prompt_id as IntroPromptId]?.kind === "question";
        // `since` and opener come from the inserted row itself, never a JS clock or a post-commit read (F-T-055-153).
        const inserted = (await one<{ id: string; since: Date } & OpenerColumns>(db, `
          INSERT INTO friendships (id, account_a, account_b, since, opener_asked_by, opener_prompt_id,
            opener_language, opener_interest) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
          RETURNING id, since, opener_asked_by, opener_prompt_id, opener_language, opener_interest`,
        [friendshipId, ...orderedPair(row.sender, row.recipient), now, ...asked
          ? [row.sender, row.intro_prompt_id, row.intro_language, row.intro_interest] : [null, null, null, null]]))!;
        friendship = friendshipView({ ...inserted, friend: row.sender, friendHandle: accounts.get(row.sender)!.handle });
        deliver([row.sender], (account) => delivery.standard(account, { kind: "friend.request.accepted", friendshipId }));
      }
      const updated = { ...row, status };
      requestUpdated(deliver, delivery, updated);
      return FriendRequestAnswer.parse({ ...requestView(updated), ...(friendship === undefined ? {} : { friendship }) });
    });
  });

  app.get("/v1/friendships", async (http) => {
    const me = await viewer(pool, http);
    const { rows } = await pool.query<{ id: string; friend: string; friendHandle: string; since: Date } & OpenerColumns>(`
      SELECT f.id, a.id AS friend, a.handle AS "friendHandle", f.since, f.opener_asked_by, f.opener_prompt_id,
        f.opener_language, f.opener_interest
      FROM friendships f JOIN accounts a ON a.id = CASE WHEN f.account_a = $1 THEN f.account_b ELSE f.account_a END
      WHERE (f.account_a = $1 OR f.account_b = $1) AND f.removed_at IS NULL AND a.status = 'active'
      ORDER BY f.since, f.id LIMIT $2
    `, [me, LIST_LIMIT]);
    return listResponse(Friendship, rows.map(friendshipView));
  });
}
