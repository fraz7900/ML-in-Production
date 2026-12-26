import { ChatMessage, FriendshipId, SendChatMessage, newOpaqueId } from "@yaarian/shared";
import { viewer } from "./auth/routes.js";
import { warmUp } from "./consent/routes.js";
import { DEFAULT_LOCK_BUDGET_MS } from "./budget.js";
import { dbNow } from "./db.js";
import { change, friendshipPushEligible, keyedAuthorize } from "./delivery.js";
import { keyedActiveFriendship, otherFriend } from "./friends.js";
import { HttpError, LIST_LIMIT, listResponse, param, parse, requireSame } from "./http.js";
export function registerChat(app, services) {
    const { pool, delivery, rate } = services;
    // Chat takes no friendship or account row lock, so two friends' final messages can commit together and each count only
    // its own. After the message commits, recount under the shared pair keys; the edge UPDATE (`warmed_up_at IS NULL`)
    // fires once, for whichever sender commits second (D-156). The message is already stored, so a failure here must not
    // fail the request: the friendship stays not warmed up until the next message, a REST resync that runs warmUp, or the
    // 24-hour path, and the hint is lost. An expected 4xx (a block or unfriend committed in between) loses nothing and logs
    // nothing (F-T-029-542). Only this recheck runs under the budget: the foreground routes keep main's unbudgeted waits
    // while legacy consent can hold the viewer's account row (F-T-029-504, D-157); S2 gives them the budget back.
    const warmUpAfterCommit = (id, me) => change(pool, async (db, deliver) => {
        await warmUp(db, await keyedActiveFriendship(db, id, me), await dbNow(db), deliver, services);
    }, DEFAULT_LOCK_BUDGET_MS).catch((error) => {
        if (!(error instanceof HttpError && error.status < 500))
            delivery.warnDropped();
    });
    app.get("/v1/friendships/:id/messages", async (request) => {
        const me = await viewer(pool, request);
        const id = param(request, "id", FriendshipId);
        return change(pool, async (db, deliver) => {
            const friendship = await keyedActiveFriendship(db, id, me);
            await warmUp(db, friendship, await dbNow(db), deliver, services);
            const { rows } = await db.query(`
        SELECT id, friendship_id AS "friendshipId", sender AS "from", text, sent_at AS "sentAt"
        FROM (
          SELECT * FROM messages WHERE friendship_id = $1 ORDER BY sent_at DESC, id DESC LIMIT $2
        ) AS latest ORDER BY sent_at, id
      `, [id, LIST_LIMIT]);
            return listResponse(ChatMessage, rows.map((row) => ({ ...row, sentAt: row.sentAt.toISOString() })));
        });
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
            deliver([friend], (account) => delivery.standard(account, { kind: "chat.message", friendshipId: id }, () => friendshipPushEligible(pool, id, me, friend, false, services.config.warmup)));
            warm = await warmUp(db, friendship, now, deliver, services);
            return message;
        });
        if (!warm)
            await warmUpAfterCommit(id, me);
        return reply.code(201).send(result);
    });
}
