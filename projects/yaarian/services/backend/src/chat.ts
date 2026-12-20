import { ChatMessage, FriendshipId, SendChatMessage, newOpaqueId } from "@yaarian/shared";
import type { FastifyInstance } from "fastify";

import { viewer } from "./auth/routes.js";
import { warmUp } from "./consent/routes.js";
import { DEFAULT_LOCK_BUDGET_MS } from "./budget.js";
import { dbNow } from "./db.js";
import { change, friendshipPushEligible, keyedAuthorize } from "./delivery.js";
import { keyedActiveFriendship, otherFriend } from "./friends.js";
import { LIST_LIMIT, listResponse, param, parse, requireSame } from "./http.js";
import type { Services } from "./services.js";

export function registerChat(app: FastifyInstance, services: Services): void {
  const { pool, delivery, rate } = services;
  // Chat takes no friendship or account row lock, so two friends' final messages can commit together and each count only
  // its own. After the message commits, recount under the shared pair keys; the edge UPDATE (`warmed_up_at IS NULL`)
  // fires once, for whichever sender commits second (D-156). The message is already stored, so a failure here must not
  // fail the request: the friendship stays not warmed up until the next message or the 24-hour path, and the hint is lost.
  const warmUpAfterCommit = (id: string, me: string) => change(pool, async (db, deliver) => {
    await warmUp(db, await keyedActiveFriendship(db, id, me), await dbNow(db), deliver, services);
  }, DEFAULT_LOCK_BUDGET_MS).catch(() => { delivery.warnDropped(); });
  app.get("/v1/friendships/:id/messages", async (request) => {
    const me = await viewer(pool, request);
    const id = param(request, "id", FriendshipId);
    return change(pool, async (db, deliver) => {
      const friendship = await keyedActiveFriendship(db, id, me);
      await warmUp(db, friendship, await dbNow(db), deliver, services);
      const { rows } = await db.query<Omit<ChatMessage, "sentAt"> & { sentAt: Date }>(`
        SELECT id, friendship_id AS "friendshipId", sender AS "from", text, sent_at AS "sentAt"
        FROM (
          SELECT * FROM messages WHERE friendship_id = $1 ORDER BY sent_at DESC, id DESC LIMIT $2
        ) AS latest ORDER BY sent_at, id
      `, [id, LIST_LIMIT]);
      return listResponse(ChatMessage, rows.map((row) => ({ ...row, sentAt: row.sentAt.toISOString() })));
    }, DEFAULT_LOCK_BUDGET_MS);
  });

  app.post("/v1/friendships/:id/messages", async (request, reply) => {
    const me = await viewer(pool, request);
    const id = param(request, "id", FriendshipId);
    const body = parse(SendChatMessage, request.body);
    requireSame(body.friendshipId, id);
    await rate.check("messages", me);
    let warm = false;
    const result = await change(pool, async (db, deliver) => {
      const friendship = await keyedActiveFriendship(db, id, me);
      const friend = otherFriend(friendship, me);
      const now = await dbNow(db);
      const message = ChatMessage.parse({
        id: newOpaqueId("msg"), friendshipId: id, from: me, text: body.text, sentAt: now.toISOString(),
      });
      await db.query("INSERT INTO messages VALUES ($1,$2,$3,$4,$5)", [message.id, id, me, message.text, now]);
      const authorize = keyedAuthorize([me, friend], async (fresh) => {
        await keyedActiveFriendship(fresh, id, me);
        return true;
      });
      deliver([me, friend], (account) => delivery.event([account], { type: "chat.message", message }, authorize));
      deliver([friend], (account) => delivery.standard(account, { kind: "chat.message", friendshipId: id },
        () => friendshipPushEligible(pool, id, me, friend, false)));
      warm = await warmUp(db, friendship, now, deliver, services);
      return message;
    }, DEFAULT_LOCK_BUDGET_MS);
    if (!warm) await warmUpAfterCommit(id, me);
    return reply.code(201).send(result);
  });
}
