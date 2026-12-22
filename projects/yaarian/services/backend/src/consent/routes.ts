import {
  CallConsentConfirm, CallConsentConfirmed, CallConsentUpdate, CallSettingsState, CallSettingsUpdate, FriendshipId,
  projectConsentState, type CallConsentState,
} from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";

import { viewer } from "../auth/routes.js";
import { dbNow, lockCallKey, lockPairKeys, one } from "../db.js";
import {
  change, EVENT_PROTOCOL, friendshipPushEligible, keyedAuthorize, type AuthorizeDelivery, type Deliver, type Delivery,
} from "../delivery.js";
import { keyedActiveFriendship, otherFriend, type FriendRow } from "../friends.js";
import { HttpError, param, parse, requireSame } from "../http.js";
import type { Services } from "../services.js";
import { confirmOffer, viewerSide } from "./confirmation.js";
import { readServingEra } from "./era.js";
import { pairFacts } from "./facts.js";
import { lockLiveCalls, offFriendship } from "./off.js";
import { consentValue, issueOffer } from "./receipts.js";
import { warmedProjection, warmedSql, warmupArgs } from "./warmup.js";

const SETTINGS_COLUMNS = `receive_calls AS "receiveCalls", quiet_hours AS "quietHours",
  call_settings_revision::double precision AS revision`;

export function offerFor(friendship: FriendRow, account: string, state: CallConsentState) {
  return issueOffer(state, account, friendship[`consent_generation_${viewerSide(friendship, account)}`]);
}

export function queueConsent(deliver: Deliver, delivery: Delivery, friendship: FriendRow, account: string,
  state: CallConsentState, authorize: AuthorizeDelivery = keyedAuthorize([friendship.account_a, friendship.account_b], async (db, protocol) => {
    if (protocol !== EVENT_PROTOCOL) await keyedActiveFriendship(db, friendship.id, account);
    return true;
  })) {
  const offer = offerFor(friendship, account, state);
  deliver([account], recipient => delivery.event([recipient], { type: "consent.updated", state }, authorize, offer));
  return offer;
}

export async function consents(db: PoolClient, friendshipId: string): Promise<Set<string>> {
  const { rows } = await db.query<{ account_id: string }>(
    "SELECT account_id FROM consents WHERE friendship_id = $1", [friendshipId],
  );
  return new Set(rows.map((row) => row.account_id));
}

export async function warmUp(db: PoolClient, friendship: FriendRow, now: Date, deliver: Deliver,
  { config, delivery, notice }: Services): Promise<boolean> {
  if (friendship.removed_at) return false;
  if (friendship.warmed_up_at) return true;
  const { id, account_a, account_b } = friendship;
  if (!await warmedProjection(db, id, config.warmup, now)) return false;

  // The write may wait behind a confirm that moves a generation, so the events are minted on the row it returns, never on the one read
  // before the wait. A caller that does not win the edge gets no row and reads for itself (`pairFacts`).
  const row = await one<FriendRow>(db, "UPDATE friendships SET warmed_up_at = $2 WHERE id = $1 AND warmed_up_at IS NULL RETURNING *",
    [id, now]);
  if (row) {
    const enabled = await consents(db, id);
    for (const account of [account_a, account_b]) {
      const state = projectConsentState(id, enabled.has(account), false, true);
      queueConsent(deliver, delivery, row, account, state);
    }
    // The notice job after the warm events (D-210): `dispatch` runs the queued events before the required actions, so a rise
    // that needed this edge always follows the warm event. Every caller of `warmUp` is covered here.
    deliver.required(async () => { notice?.enqueue(id); });
  }
  return true;
}

export async function warmEligibleFriendships(services: Services): Promise<void> {
  const { pool, config } = services;
  const { rows } = await pool.query<FriendRow>(`
    SELECT f.* FROM friendships f
    WHERE removed_at IS NULL AND warmed_up_at IS NULL AND ${warmedSql("f.id", 1)}
    ORDER BY since, id
  `, warmupArgs(config.warmup));
  for (const row of rows) {
    await change(pool, async (db, deliver) => {
      // The pair keys only (design section 3, pair request): the edge UPDATE below is its own write, and the re-read decides it.
      await lockPairKeys(db, [row.account_a, row.account_b], "shared");
      const fresh = (await one<FriendRow>(db, "SELECT * FROM friendships WHERE id = $1", [row.id]))!;
      await warmUp(db, fresh, await dbNow(db), deliver, services);
    });
  }
}

export function registerConsent(app: FastifyInstance, services: Services): void {
  const { pool, delivery, rate, config } = services;
  for (const version of ["v1", "v2"] as const) registerOffers(version, app, services);

  app.post("/v2/friendships/:id/call-consent/confirm", async request => {
    const me = await viewer(pool, request);
    const id = param(request, "id", FriendshipId);
    const { receipt } = parse(CallConsentConfirm, request.body);
    await rate.check("consentConfirm", me).catch((error: unknown) => {
      if (error instanceof HttpError && error.status === 503 && error.code === "internal") {
        throw new HttpError(500, "internal");
      }
      throw error;
    });
    return change(pool, async db => {
      await db.query("SET LOCAL lock_timeout = '3s'");
      await readServingEra(db, config.CONSENT_ERA); // D-180 fence: first, so the barrier and consent writers share one lock order
      const friendship = await keyedActiveFriendship(db, id, me);
      return CallConsentConfirmed.parse(await confirmOffer(db, friendship, me, receipt));
    });
  });

  app.get("/v1/me/call-settings", async request => {
    const me = await viewer(pool, request);
    return CallSettingsState.parse(await one(pool,
      `SELECT ${SETTINGS_COLUMNS} FROM accounts WHERE id = $1 AND status = 'active'`, [me]));
  });

  app.put("/v1/me/call-settings", async request => {
    const me = await viewer(pool, request);
    const settings = parse(CallSettingsUpdate, request.body);
    return change(pool, async (db, deliver) => {
      // Own-row class (design section 3): A(me) shared, then the own row FOR NO KEY UPDATE, so a friend's key share on it
      // (a foreign-key check) never delays this write. The status is read under that lock.
      await lockPairKeys(db, [me], "shared");
      const own = await one<{ status: string }>(db, "SELECT status FROM accounts WHERE id = $1 FOR NO KEY UPDATE", [me]);
      if (own?.status !== "active") throw new HttpError(401, "unauthorized");
      const quietHours = settings.quietHours === null ? null : JSON.stringify(settings.quietHours);
      const changed = await one(db, `
        UPDATE accounts SET receive_calls = $2, quiet_hours = $3::jsonb, call_settings_revision = call_settings_revision + 1
        WHERE id = $1 AND (receive_calls IS DISTINCT FROM $2 OR quiet_hours IS DISTINCT FROM $3::jsonb)
        RETURNING ${SETTINGS_COLUMNS}
      `, [me, settings.receiveCalls, quietHours]);
      if (!changed) return CallSettingsState.parse(await one(db,
        `SELECT ${SETTINGS_COLUMNS} FROM accounts WHERE id = $1`, [me]));
      const updated = CallSettingsState.parse(changed);
      deliver([me], account => delivery.event([account], { type: "call_settings.updated", settings: updated }));
      return updated;
    });
  });
}

function registerOffers(version: "v1" | "v2", app: FastifyInstance, services: Services): void {
  const { pool, delivery, config } = services;
  const v2 = version === "v2";
  const path = `/${version}/friendships/:id/call-consent`;
  app.get(path, async request => {
    const me = await viewer(pool, request);
    const id = param(request, "id", FriendshipId);
    return change(pool, async (db, deliver) => {
      if (v2) await db.query("SET LOCAL lock_timeout = '3s'");
      const friendship = await keyedActiveFriendship(db, id, me);
      await warmUp(db, friendship, await dbNow(db), deliver, services);
      const facts = await pairFacts(db, id, me, config.warmup); // the whole reply, read after the warm-up write (the last wait)
      const state = projectConsentState(id, facts.mine, facts.theirs, facts.warmed);
      return v2 ? offerFor(facts.friendship, me, state) : state;
    });
  });

  app.put(path, async request => {
    const me = await viewer(pool, request);
    const id = param(request, "id", FriendshipId);
    const body = parse(CallConsentUpdate, request.body);
    requireSame(body.friendshipId, id);
    return change(pool, async (db, deliver) => {
      if (v2) await db.query("SET LOCAL lock_timeout = '3s'");
      await readServingEra(db, config.CONSENT_ERA); // D-180 fence: first, so the barrier and consent writers share one lock order
      // Legacy routes (D-200 item 1, design section 3 key table): A shared on both, then P EXCLUSIVE, then the checks of
      // `keyedActiveFriendship` with no account FOR UPDATE, so no request holds an account row and V's requests never wait on
      // it for longer than its own milliseconds. An ON moves here with S2b (it writes `announced`, below).
      // Exception to the last-wait rule: the era row FOR SHARE and P EXCLUSIVE, held from before the first read to COMMIT,
      // exclude every writer of the facts read below. If P becomes shared here, re-read with `pairFacts` after the last wait.
      const friendship = await offFriendship(db, id, me);
      const friend = otherFriend(friendship, me);
      const enabled = await consents(db, id);
      const wasEnabled = enabled.has(me);
      // A redundant OFF takes nothing more (design "own-state refusal before locks"); a real one takes C shared (level 4, after
      // the checks, before any row lock; D-147), then the rows in rising level order: friendship stamp, own consent row, live calls.
      const realOff = !body.enabled && wasEnabled;
      if (realOff) await lockCallKey(db, [friendship.account_a, friendship.account_b], "shared");
      // Level 7 (S2b): the notice row, before the consent rows of level 8, so a legacy rise and the notice job never overwrite each
      // other's `announced`. This request holds P exclusive, so no other pair request is in flight. Only an ON writes `announced`.
      if (body.enabled) await db.query("SELECT 1 FROM pair_notice WHERE friendship_id = $1 FOR NO KEY UPDATE", [id]);
      const warmed = await warmUp(db, friendship, await dbNow(db), deliver, services);
      if (body.enabled && !warmed) throw new HttpError(409, "not_warmed_up");
      const mine = viewerSide(friendship, me);
      const theirs = viewerSide(friendship, friend);
      if (wasEnabled !== body.enabled) {
        const stamp = `consent_write_stamp_${mine}`;
        await db.query(`UPDATE friendships SET ${stamp} = ${stamp} + 1 WHERE id = $1`, [id]);
        // The stamp pair of the notice job (S2b): this side's own owner row moves with every real legacy toggle.
        await db.query("UPDATE consent_owners SET write_stamp = write_stamp + 1 WHERE friendship_id = $1 AND account_id = $2", [id, me]);
      }
      if (body.enabled) await db.query("INSERT INTO consents VALUES ($1,$2) ON CONFLICT DO NOTHING", [id, me]);
      else if (realOff) await db.query("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, me]); // a no-op OFF deletes nothing (F-T-029-1201)
      if (realOff) await lockLiveCalls(db, id); // level 9; an OFF never ends a call (D-147)
      const state = projectConsentState(id, body.enabled, enabled.has(friend), warmed);
      const ownOffer = queueConsent(deliver, delivery, friendship, me, state);
      if (state.mutual && !wasEnabled) {
        // The in-request rise below announces this stamp pair, so the notice job does not repeat it.
        await db.query(`
          UPDATE pair_notice SET announced_a = oa.write_stamp, announced_b = ob.write_stamp
          FROM friendships f, consent_owners oa, consent_owners ob
          WHERE pair_notice.friendship_id = $1 AND f.id = $1 AND oa.friendship_id = $1 AND oa.account_id = f.account_a
            AND ob.friendship_id = $1 AND ob.account_id = f.account_b
        `, [id]);
        const friendState = projectConsentState(id, true, true, warmed);
        const authorize = keyedAuthorize([me, friend], async (fresh, protocol) => {
          await keyedActiveFriendship(fresh, id, friend);
          // One read: a confirm of the recipient that commits before it is in the offer's generation (F-T-029-2401).
          const facts = await pairFacts(fresh, id, friend, config.warmup);
          if (protocol === EVENT_PROTOCOL) return facts.mine && facts.theirs;
          const currentState = projectConsentState(id, facts.mine, facts.theirs, facts.warmed);
          const stamp = `consent_write_stamp_${theirs}` as const;
          if (consentValue(currentState) !== consentValue(friendState) || facts.friendship[stamp] !== friendship[stamp]) return false;
          // D-116: still current, so mint on the generation read in this transaction. A generation change alone
          // (the recipient confirmed meanwhile) then confirms directly instead of stalling on a stale base.
          return { offer: offerFor(facts.friendship, friend, friendState) };
        });
        queueConsent(deliver, delivery, friendship, friend, friendState, authorize);
        deliver([friend], (account) => delivery.standard(account, { kind: "consent.mutual", friendshipId: id },
          () => friendshipPushEligible(pool, id, me, friend, true, config.warmup)));
      }
      deliver.required(async () => { services.notice?.enqueue(id); }); // after COMMIT: the job decides the rise of v3 writes
      return v2 ? ownOffer : state;
    });
  });
}
