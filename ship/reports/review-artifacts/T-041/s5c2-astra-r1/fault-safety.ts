import { Block, Report, newOpaqueId } from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";

import { viewer } from "../../projects/yaarian/services/backend/src/auth/routes.js";
import { endLiveCall } from "../../projects/yaarian/services/backend/src/calls/end.js";
import type { CallRow } from "../../projects/yaarian/services/backend/src/calls/routes.js";
import { DAY_MS } from "../../projects/yaarian/services/backend/src/config.js";
import { dbNow, lockMembership, lockPairKeys, one, readAccounts, snapshot, type Db } from "../../projects/yaarian/services/backend/src/db.js";
import { change } from "../../projects/yaarian/services/backend/src/delivery.js";
import { cancelRequests, orderedPair } from "../../projects/yaarian/services/backend/src/friends.js";
import { HttpError, parse } from "../../projects/yaarian/services/backend/src/http.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";

export async function preserveReport(pool: Pool, id: string): Promise<boolean> {
  const result = await pool.query(`
    UPDATE reports SET preserved = true, preserved_at = COALESCE(preserved_at, statement_timestamp()),
      retain_until = GREATEST(retain_until, COALESCE(preserved_at, statement_timestamp()) + interval '8760 hours')
    WHERE id = $1
  `, [id]);
  return result.rowCount === 1;
}

export async function deleteExpiredReports(pool: Pool): Promise<number> {
  const result = await pool.query("DELETE FROM reports WHERE NOT preserved AND retain_until <= clock_timestamp()");
  return result.rowCount ?? 0;
}

// Refusals of a block that need no pair key: inactive caller 401, unknown target 404. True when me already blocks other.
async function checkBlock(db: Db, me: string, other: string): Promise<boolean> {
  const accounts = await readAccounts(db, me, other);
  if (accounts.get(me)?.status !== "active") throw new HttpError(401, "unauthorized");
  if (!accounts.has(other)) throw new HttpError(404, "not_found");
  return Boolean(await one(db, "SELECT 1 FROM blocks WHERE blocker = $1 AND target = $2", [me, other]));
}

export function registerSafety(app: FastifyInstance, services: Services): void {
  const { pool, delivery, config, rate } = services;
  app.post("/v1/blocks", async (request, reply) => {
    const me = await viewer(pool, request);
    const { accountId: other } = parse(Block, request.body);
    if (me === other) throw new HttpError(400, "invalid_request");
    // Plain-read fast path: a repeated block takes no pair key and changes nothing (F-T-029-141).
    if (await snapshot(pool, (db) => checkBlock(db, me, other))) return reply.code(204).send();
    const queued = await change(pool, async (db, deliver) => {
      await lockMembership(db, me, other);
      await checkBlock(db, me, other);
      const added = await one(db, "INSERT INTO blocks VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING blocker", [me, other]);
      if (!added) return [];
      await cancelRequests(db, deliver, delivery, me, other);
      const removed = await db.query<{ id: string }>(`
        UPDATE friendships SET removed_at = clock_timestamp()
        WHERE account_a = $1 AND account_b = $2 AND removed_at IS NULL RETURNING id
      `, orderedPair(me, other));
      await db.query("DELETE FROM consents WHERE friendship_id = ANY($1)", [removed.rows.map((row) => row.id)]);
      // Open talk requests of the pair end before its calls; closed_at may not lie before created_at.
      await db.query(`
        UPDATE talk_requests SET status = CASE WHEN expires_at <= clock_timestamp() THEN 'expired' ELSE 'withdrawn_block' END,
          closed_at = GREATEST(clock_timestamp(), created_at)
        WHERE status = 'pending' AND ((requester = $1 AND recipient = $2) OR (requester = $2 AND recipient = $1))
      `, [me, other]);
      // A held row is skipped (T-041 S5c2): its holder, a room repair for one, may keep it long. The block is stored all the
      // same, and the loop of calls/must-end.ts ends the call.
      const calls = await db.query<CallRow>(`
        SELECT * FROM calls WHERE state IN ('ringing','accepted')
        AND ((caller = $1 AND callee = $2) OR (caller = $2 AND callee = $1)) FOR UPDATE NOWAIT
      `, [me, other]);
      const now = await dbNow(db);
      // The other person must not be able to tell a block from an ordinary end (D-345).
      for (const call of calls.rows) {
        await endLiveCall(db, deliver, services, call, now, { cause: "blocked", by: me, closeRoom: "now" });
      }
      deliver([me], (account) => delivery.event([account], { type: "block.applied", accountId: other }));
      return calls.rows.map((call) => call.id);
    });
    if (queued.length && await one(pool, "SELECT 1 FROM room_cleanup WHERE call_id = ANY($1)", [queued])) {
      throw new HttpError(503, "internal");
    }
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
      if (accounts.get(me)?.status !== "active") throw new HttpError(401, "unauthorized");
      if (!accounts.has(target)) throw new HttpError(404, "not_found");
      // The read that proves the message is this pair's and the target's also yields the evidence copy, so no other text can
      // be stored. sent_at is read as text: a JavaScript Date would drop its microseconds. Never log or return either.
      const evidence = body.messageId ? await one<{ text: string; sent_at: string }>(db, `
        SELECT m.text, m.sent_at::text AS sent_at FROM messages m JOIN friendships f ON f.id = m.friendship_id
        WHERE m.id = $1 AND m.sender = $2 AND f.account_a = $3 AND f.account_b = $4
      `, [body.messageId, target, ...orderedPair(me, target)]) : undefined;
      if (body.messageId && !evidence) throw new HttpError(404, "not_found");
      if (body.callId && !await one(db, `
        SELECT 1 FROM calls WHERE id = $1 AND ((caller = $2 AND callee = $3) OR (caller = $3 AND callee = $2))
      `, [body.callId, me, target])) throw new HttpError(404, "not_found");
      const now = await dbNow(db);
      await db.query(`
        INSERT INTO reports (id, reporter, target, context, category, text, message_id, call_id, created_at, retain_until,
          evidence_text, evidence_sent_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      `, [newOpaqueId("rpt"), me, target, body.context, body.category, body.text, body.messageId, body.callId,
        now, new Date(now.getTime() + config.REPORT_RETENTION_DAYS * DAY_MS), evidence?.text, evidence?.sent_at]);
    });
    return reply.code(204).send();
  });
}

