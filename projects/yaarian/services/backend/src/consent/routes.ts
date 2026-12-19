import {
  CallConsentUpdate, CallSettings, FriendshipId, friendshipWarmedUp, projectConsentState,
} from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";

import { viewer } from "../auth/routes.js";
import { dbNow, lockAccounts, one } from "../db.js";
import { change, friendshipPushEligible, type AuthorizeDelivery, type Deliver } from "../delivery.js";
import { activeFriendship, otherFriend, type FriendRow } from "../friends.js";
import { HttpError, param, parse, requireSame } from "../http.js";
import type { Services } from "../services.js";

export async function consents(db: PoolClient, friendshipId: string): Promise<Set<string>> {
  const { rows } = await db.query<{ account_id: string }>(
    "SELECT account_id FROM consents WHERE friendship_id = $1", [friendshipId],
  );
  return new Set(rows.map((row) => row.account_id));
}

export async function warmUp(db: PoolClient, friendship: FriendRow, now: Date, deliver: Deliver,
  { config, delivery }: Services): Promise<boolean> {
  if (friendship.removed_at) return false;
  if (friendship.warmed_up_at) return true;
  const { id, account_a, account_b, since } = friendship;
  const counts = await one<{ a: number; b: number }>(db, `
    SELECT count(*) FILTER (WHERE sender = $2)::int AS a, count(*) FILTER (WHERE sender = $3)::int AS b
    FROM messages WHERE friendship_id = $1
  `, [id, account_a, account_b]);

  if (!friendshipWarmedUp({
    messagesFromA: counts!.a, messagesFromB: counts!.b, friendsSince: since,
  }, config.warmup, now)) return false;

  const row = await one(db, "UPDATE friendships SET warmed_up_at = $2 WHERE id = $1 AND warmed_up_at IS NULL RETURNING id",
    [id, now]);
  if (row) {
    const enabled = await consents(db, id);
    for (const account of [account_a, account_b]) {
      const state = projectConsentState(id, enabled.has(account), false, true);
      deliver([account], (recipient) => delivery.event([recipient], { type: "consent.updated", state }));
    }
  }
  return true;
}

export async function warmEligibleFriendships(services: Services): Promise<void> {
  const { pool, config } = services;
  const { rows } = await pool.query<FriendRow>(`
    SELECT f.* FROM friendships f
    WHERE removed_at IS NULL AND warmed_up_at IS NULL AND since <= clock_timestamp() - ($1 * interval '1 hour')
      AND EXISTS (SELECT 1 FROM messages WHERE friendship_id = f.id AND sender = f.account_a)
      AND EXISTS (SELECT 1 FROM messages WHERE friendship_id = f.id AND sender = f.account_b)
    ORDER BY since, id
  `, [config.warmup.minAgeHours]);
  for (const row of rows) {
    await change(pool, async (db, deliver) => {
      await lockAccounts(db, row.account_a, row.account_b);
      const fresh = (await one<FriendRow>(db, "SELECT * FROM friendships WHERE id = $1", [row.id]))!;
      await warmUp(db, fresh, await dbNow(db), deliver, services);
    });
  }
}

export function registerConsent(app: FastifyInstance, services: Services): void {
  const { pool, delivery } = services;
  app.get("/v1/friendships/:id/call-consent", async (request) => {
    const me = await viewer(pool, request);
    const id = param(request, "id", FriendshipId);
    return change(pool, async (db, deliver) => {
      const friendship = await activeFriendship(db, id, me);
      const warmed = await warmUp(db, friendship, await dbNow(db), deliver, services);
      const enabled = await consents(db, id);
      return projectConsentState(id, enabled.has(me), enabled.has(otherFriend(friendship, me)), warmed);
    });
  });

  app.put("/v1/friendships/:id/call-consent", async (request) => {
    const me = await viewer(pool, request);
    const id = param(request, "id", FriendshipId);
    const body = parse(CallConsentUpdate, request.body);
    requireSame(body.friendshipId, id);
    return change(pool, async (db, deliver) => {
      const friendship = await activeFriendship(db, id, me);
      const friend = otherFriend(friendship, me);
      const warmed = await warmUp(db, friendship, await dbNow(db), deliver, services);
      if (body.enabled && !warmed) throw new HttpError(409, "not_warmed_up");
      const enabled = await consents(db, id);
      const wasEnabled = enabled.has(me);
      if (body.enabled) await db.query("INSERT INTO consents VALUES ($1,$2) ON CONFLICT DO NOTHING", [id, me]);
      else await db.query("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, me]);
      const state = projectConsentState(id, body.enabled, enabled.has(friend), warmed);
      deliver([me], (account) => delivery.event([account], { type: "consent.updated", state }));
      if (state.mutual && !wasEnabled) {
        const friendState = projectConsentState(id, true, true, warmed);
        const authorize: AuthorizeDelivery = async (fresh) => {
          await activeFriendship(fresh, id, friend);
          const current = await consents(fresh, id);
          return current.has(me) && current.has(friend);
        };
        deliver([friend], (account) => delivery.event([account], { type: "consent.updated", state: friendState }, authorize));
        deliver([friend], (account) => delivery.standard(account, { kind: "consent.mutual", friendshipId: id },
          () => friendshipPushEligible(pool, id, me, friend, true)));
      }
      return state;
    });
  });

  app.get("/v1/me/call-settings", async (request) => {
    const me = await viewer(pool, request);
    return CallSettings.parse(await one(pool, `SELECT receive_calls AS "receiveCalls", quiet_hours AS "quietHours"
      FROM accounts WHERE id = $1 AND status = 'active'`, [me]));
  });

  app.put("/v1/me/call-settings", async (request) => {
    const me = await viewer(pool, request);
    const settings = parse(CallSettings, request.body);
    const row = await one(pool, `
      UPDATE accounts SET receive_calls = $2, quiet_hours = $3 WHERE id = $1 AND status = 'active'
      RETURNING receive_calls AS "receiveCalls", quiet_hours AS "quietHours"
    `, [me, settings.receiveCalls, settings.quietHours]);
    if (!row) throw new HttpError(401, "unauthorized");
    return CallSettings.parse(row);
  });
}
