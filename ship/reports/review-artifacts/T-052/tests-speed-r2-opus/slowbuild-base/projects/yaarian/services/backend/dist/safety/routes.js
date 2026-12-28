import { Block, Report, newOpaqueId } from "@yaarian/shared";
import { viewer } from "../auth/routes.js";
import { endLiveCall } from "../calls/end.js";
import { DAY_MS } from "../config.js";
import { dbNow, lockMembership, lockPairKeys, one, readAccounts, snapshot } from "../db.js";
import { change } from "../delivery.js";
import { cancelRequests, orderedPair } from "../friends.js";
import { HttpError, parse } from "../http.js";
import { endTalkRequestsBetween } from "../talk/end.js";
import { endedAtSql, eraseLineSql } from "./erase/ended.js";
// The one function that keeps a report. False: there is none, or it was kept already (a second keeping changes nothing).
// When onlyIfClosed is given, also requires (closed_at IS NOT NULL) = onlyIfClosed in the same statement (T-053 K3g).
export async function preserveReport(db, id, onlyIfClosed) {
    const result = await db.query(`
    UPDATE reports SET preserved = true, preserved_at = statement_timestamp(),
      retain_until = GREATEST(retain_until, statement_timestamp() + interval '8760 hours')
    WHERE id = $1 AND NOT preserved AND ($2::boolean IS NULL OR (closed_at IS NOT NULL) = $2)
  `, [id, onlyIfClosed ?? null]);
    return result.rowCount === 1;
}
export async function deleteExpiredReports(pool) {
    const result = await pool.query("DELETE FROM reports WHERE NOT preserved AND retain_until <= clock_timestamp()");
    return result.rowCount ?? 0;
}
// Refusals of a block that need no pair key: inactive caller 401, unknown target 404. True when me already blocks other.
async function checkBlock(db, me, other) {
    const accounts = await readAccounts(db, me, other);
    if (accounts.get(me)?.status !== "active")
        throw new HttpError(401, "unauthorized");
    if (!accounts.has(other))
        throw new HttpError(404, "not_found");
    return Boolean(await one(db, "SELECT 1 FROM blocks WHERE blocker = $1 AND target = $2", [me, other]));
}
export function registerSafety(app, services) {
    const { pool, delivery, config, rate } = services;
    app.post("/v1/blocks", async (request, reply) => {
        const me = await viewer(pool, request);
        const { accountId: other } = parse(Block, request.body);
        if (me === other)
            throw new HttpError(400, "invalid_request");
        // Plain-read fast path: a repeated block takes no pair key and changes nothing (F-T-029-141).
        if (await snapshot(pool, (db) => checkBlock(db, me, other)))
            return reply.code(204).send();
        let stored = false;
        await change(pool, async (db, deliver) => {
            await lockMembership(db, me, other);
            await checkBlock(db, me, other);
            const added = await one(db, "INSERT INTO blocks VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING blocker", [me, other]);
            if (!added)
                return;
            await cancelRequests(db, deliver, delivery, me, other);
            const removed = await db.query(`
        UPDATE friendships SET removed_at = clock_timestamp()
        WHERE account_a = $1 AND account_b = $2 AND removed_at IS NULL RETURNING id
      `, orderedPair(me, other));
            await db.query("DELETE FROM consents WHERE friendship_id = ANY($1)", [removed.rows.map((row) => row.id)]);
            // Open talk requests of the pair end before its calls, by id (T-041 S6b2).
            await endTalkRequestsBetween(db, deliver, delivery, me, other);
            // A held row is skipped (T-041 S5c2): its holder, a room repair for one, may keep it long. The block is stored all the
            // same, and the loop of calls/must-end.ts ends the call.
            const calls = await db.query(`
        SELECT * FROM calls WHERE state IN ('ringing','accepted')
        AND ((caller = $1 AND callee = $2) OR (caller = $2 AND callee = $1)) FOR UPDATE SKIP LOCKED
      `, [me, other]);
            const now = await dbNow(db);
            // The other person must not be able to tell a block from an ordinary end (D-345).
            for (const call of calls.rows) {
                await endLiveCall(db, deliver, services, call, now, { cause: "blocked", by: me, closeRoom: "now" });
            }
            deliver([me], (account) => delivery.event([account], { type: "block.applied", accountId: other }));
        }, { afterCommit: () => { stored = true; } }).catch((error) => {
            // A stored block answers 204 whatever becomes of the room (D-472). The answer still waits for the first try to
            // close it, which starts at the COMMIT; the recorded clean-up goes on by itself.
            if (!stored)
                throw error;
            services.warnBlockRoomClose?.();
        });
        return reply.code(204).send();
    });
    app.post("/v1/reports", async (request, reply) => {
        const me = await viewer(pool, request);
        const body = parse(Report, request.body);
        const target = body.targetAccountId;
        if (me === target) {
            throw new HttpError(400, "invalid_request");
        }
        await rate.check("reports", me);
        await change(pool, async (db) => {
            // Pair request class (design section 3): A S and P S only (no account row lock, S5d-2). A report's own writes are its INSERT,
            // and reports.call_id references call_refs, which no transaction row-locks (S5a).
            await lockPairKeys(db, [me, target], "shared");
            const accounts = await readAccounts(db, me, target);
            if (accounts.get(me)?.status !== "active")
                throw new HttpError(401, "unauthorized");
            if (!accounts.has(target))
                throw new HttpError(404, "not_found");
            // The read that proves the message is this pair's and the target's also yields the evidence copy and checks
            // ended >= line in the same statement (T-052 F2). A missing erase_line row refuses ended chats.
            // sent_at is read as text: a JavaScript Date would drop its microseconds. Never log or return either.
            const msgEnded = endedAtSql("f", "$2");
            const evidence = body.messageId ? await one(db, `
        SELECT m.text, m.sent_at::text AS sent_at FROM messages m JOIN friendships f ON f.id = m.friendship_id
        WHERE m.id = $1 AND m.sender = $2 AND f.account_a = $3 AND f.account_b = $4
          AND (${msgEnded} IS NULL OR ${msgEnded} >= ${eraseLineSql})
      `, [body.messageId, target, ...orderedPair(me, target)]) : undefined;
            if (body.messageId && !evidence)
                throw new HttpError(404, "not_found");
            const callEnded = endedAtSql("f", "$3");
            const call = body.callId ? await one(db, `
        SELECT c.kind, COALESCE(c.accepted_at, c.created_at)::text AS at, c.accepted_at IS NOT NULL AS answered, c.caller
        FROM calls c LEFT JOIN friendships f ON f.id = c.friendship_id
        WHERE c.id = $1 AND ((c.caller = $2 AND c.callee = $3) OR (c.caller = $3 AND c.callee = $2))
          AND (f.id IS NULL OR ${callEnded} IS NULL OR ${callEnded} >= ${eraseLineSql})
      `, [body.callId, me, target]) : undefined;
            if (body.callId && !call)
                throw new HttpError(404, "not_found");
            const now = await dbNow(db);
            await db.query(`
        INSERT INTO reports (id, reporter, target, context, category, text, message_id, call_id, created_at, retain_until,
          evidence_text, evidence_sent_at, bio, call_kind, call_at, call_answered, call_caller)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,
          (SELECT NULLIF(bio, '') FROM accounts WHERE id = $3 AND $4::text = 'profile'),$13,$14,$15,$16)
      `, [newOpaqueId("rpt"), me, target, body.context, body.category, body.text, body.messageId, body.callId,
                now, new Date(now.getTime() + config.REPORT_RETENTION_DAYS * DAY_MS), evidence?.text, evidence?.sent_at,
                call?.kind, call?.at, call?.answered, call?.caller]);
        });
        return reply.code(204).send();
    });
}
