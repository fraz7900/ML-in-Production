// Age the recorded history and its end together in the isolated database, using the real clock for HTTP and job rounds.
import { randomUUID } from "node:crypto";

import { expect } from "vitest";

import { buildApp } from "../../app.js";
import { transact } from "../../db.js";
import { orderedPair } from "../../friends.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { decisionsOn } from "../../staff/decisions.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase } from "../../test-db.js";
import { createEraseLoop, type EraseLogWord } from "./loop.js";

export const missing = [404, '{"error":"not_found"}'];
export const suspended = [403, '{"error":"suspended"}'];
export const empty = [200, '{"items":[]}'];
export const accepted = [204, ""];
export const wire = (reply: { statusCode: number; body: string }): [number, string] => [reply.statusCode, reply.body];
export const agedView = (view: ReturnType<typeof wire>[], hours: number) => view.map(([status, body]) => [
  status,
  body.replace(/("(?:sentAt|since)":")([^"]+)/g, (_, prefix: string, value: string) =>
    prefix + new Date(Date.parse(value) - hours * 3_600_000).toISOString()),
]);
export const chatText = "A message worth keeping with a report";
export const ends = ["L blocks", "D blocks", "D deletes", "staff close", "same phone",
  "D deletes while suspended", "D is suspended"] as const;
type End = typeof ends[number];
export type PairSide = "account_a" | "account_b";
let nextHandle = 0;

export async function withStory(run: (story: Awaited<ReturnType<typeof startStory>>) => Promise<void>) {
  const story = await startStory();
  try {
    await run(story);
  } finally {
    try {
      await story.app.close();
    } finally {
      await story.close();
    }
  }
}

async function startStory() {
  const suite = await isolatedDatabase();
  const { pool, redisPrefix } = suite;
  const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60, CONSENT_V3_ENABLED: true,
    warmup: { ...suite.config.warmup, minMessagesEach: 1 } };
  const rooms = new Map<string, { nonce: string; sid: string }>();
  const app = buildApp({ config, pool, redisPrefix, media: {
    ...idleMedia,
    probe: async (callId) => rooms.get(callId) ?? null,
    open: async (callId, nonce) => {
      const sid = `RM_${callId}`;
      rooms.set(callId, { nonce, sid });
      return sid;
    },
    close: async (callId) => { rooms.delete(callId); },
  } });
  const { send, block, action } = callPeople(app, pool);
  const staff = decisionsOn(pool, "s7");
  const register = (installId = randomUUID()) => ({
    installId, handle: `tester_${++nextHandle}`,
    clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true,
  });
  async function person(payload = register()) {
    const reply = await send("POST", "/v1/accounts", undefined, payload);
    expect(reply.statusCode).toBe(201);
    return reply.json<Person>();
  }
  async function pair({ existing, dSide }: { existing?: Person; dSide?: PairSide } = {}) {
    const firstPhone = register();
    const secondPhone = register();
    const first = existing ?? await person(firstPhone);
    const second = await person(secondPhone);
    const [accountA] = orderedPair(first.accountId, second.accountId);
    const swap = dSide !== undefined && (second.accountId === accountA) !== (dSide === "account_a");
    const [l, d, phone] = swap ? [second, first, firstPhone] : [first, second, secondPhone];
    const ask = await send("POST", "/v1/friend-requests", l, { to: d.accountId, introPromptId: "ask_song" });
    expect(ask.statusCode).toBe(201);
    const { id: requestId } = ask.json<{ id: string }>();
    const answer = await send("POST", `/v1/friend-requests/${requestId}/actions`, d, { requestId, action: "accept" });
    expect(answer.statusCode).toBe(200);
    const { friendship: { id } } = answer.json<{ friendship: { id: string } }>();
    if (dSide) {
      expect((await pool.query(`SELECT ${dSide} AS peer FROM friendships WHERE id = $1`, [id])).rows)
        .toEqual([{ peer: d.accountId }]);
    }
    const messages = `/v1/friendships/${id}/messages`;
    const consent = `/v1/friendships/${id}/call-consent`;
    const sent = await send("POST", messages, l, { friendshipId: id, text: "Can I ask a question?" });
    const received = await send("POST", messages, d, { friendshipId: id, text: chatText });
    expect(sent.statusCode).toBe(201);
    expect(received.statusCode).toBe(201);
    for (const by of [l, d]) {
      expect((await send("PUT", consent, by, { friendshipId: id, enabled: true })).statusCode).toBe(200);
    }
    let callCount = 0;
    async function ring() {
      const reply = await send("POST", "/v1/calls", d, { friendshipId: id });
      expect(reply.statusCode).toBe(201);
      const call = reply.json<{ id: string; state: string }>();
      expect(call.state).toBe("ringing");
      callCount++;
      return call.id;
    }
    const callId = await ring();
    expect((await action(l, callId, "decline")).statusCode).toBe(200);
    const messageId = received.json<{ id: string }>().id;
    const report = (kind: "chat" | "call", by = l, other = d) => send("POST", "/v1/reports", by, {
      targetAccountId: other.accountId, context: kind, category: "other",
      ...(kind === "chat" ? { messageId: by === l ? messageId : sent.json<{ id: string }>().id } : { callId }),
    });
    const view = async (by = l) => [wire(await send("GET", messages, by)), wire(await send("GET", "/v1/friendships", by))];
    const rows = async () => (await pool.query(`
      SELECT chat_erased_at IS NOT NULL AS erased,
        ARRAY[opener_asked_by, opener_prompt_id, opener_language, opener_interest] AS opener,
        ARRAY(SELECT text FROM messages WHERE friendship_id = $1 ORDER BY sent_at, id) AS texts
      FROM friendships WHERE id = $1
    `, [id])).rows[0];
    async function end(reason: End) {
      if (reason === "L blocks" || reason === "D blocks") {
        expect(wire(await (reason === "L blocks" ? block(l, d) : block(d, l)))).toEqual(accepted);
      } else if (reason === "staff close") {
        expect(await staff.closeAccount(d.accountId)).toMatchObject({ answer: "done" });
      } else if (reason === "same phone") {
        const payload = register(phone.installId);
        const first = await send("POST", "/v1/accounts", undefined, payload);
        expect(first.statusCode).toBe(409);
        const confirmation = first.headers["existing-account"];
        expect(confirmation).toEqual(expect.any(String));
        const replacement = await app.inject({ method: "POST", url: "/v1/accounts", payload,
          headers: { "close-account": confirmation } });
        expect(replacement.statusCode).toBe(201);
      } else {
        if (reason !== "D deletes") expect(await staff.suspend(d.accountId, "rules")).toEqual({ answer: "done" });
        if (reason !== "D is suspended") expect((await send("DELETE", "/v1/account", d)).statusCode).toBe(200);
      }
    }
    async function ageBy(reason: End, hours: number) {
      const step = "$2::int * interval '1 hour'";
      const accounts = [l.accountId, d.accountId];
      const blocked = reason === "L blocks" || reason === "D blocks";
      const barred = reason === "D is suspended" || reason === "D deletes while suspended";
      const asked = reason === "D deletes" || reason === "staff close" || reason === "D deletes while suspended";
      // staff_log_no_change keeps the staff audit timestamps immutable.
      await transact(pool, async (db) => {
        expect((await db.query(`UPDATE friendships SET since = since - ${step}, warmed_up_at = warmed_up_at - ${step},
          removed_at = removed_at - ${step}, chat_erased_at = chat_erased_at - ${step}
          WHERE id = $1 AND (removed_at IS NOT NULL) = $3`, [id, hours, blocked])).rowCount).toBe(1);
        if (barred) {
          // The trigger keeps barred_at fixed. Bypass it only to age the timestamp it has already written.
          await db.query("ALTER TABLE accounts DISABLE TRIGGER accounts_set_barred_at");
          expect((await db.query(`UPDATE accounts SET barred_at = barred_at - ${step}
            WHERE id = $1 AND barred_at IS NOT NULL AND closed_at IS NULL`,
            [d.accountId, hours])).rowCount).toBe(1);
          await db.query("ALTER TABLE accounts ENABLE TRIGGER accounts_set_barred_at");
        }
        if (!blocked && !barred) {
          expect((await db.query(`UPDATE accounts SET closed_at = closed_at - ${step}
            WHERE id = $1 AND closed_at IS NOT NULL`, [d.accountId, hours])).rowCount).toBe(1);
        }
        expect((await db.query(`UPDATE account_erasures SET asked_at = asked_at - ${step}, due_at = due_at - ${step},
          sign_in_kept_until = sign_in_kept_until - ${step} WHERE account_id = $1`,
        [d.accountId, hours])).rowCount).toBe(asked ? 1 : 0);
        expect((await db.query(`UPDATE accounts SET created_at = created_at - ${step}
          WHERE id = ANY($1)`, [accounts, hours])).rowCount).toBe(2);
        await db.query(`UPDATE sessions SET expires_at = expires_at - ${step} WHERE account_id = ANY($1)`, [accounts, hours]);
        expect((await db.query(`UPDATE friend_requests SET created_at = created_at - ${step},
          expires_at = expires_at - ${step} WHERE id = $1`, [requestId, hours])).rowCount).toBe(1);
        await db.query(`UPDATE messages SET sent_at = sent_at - ${step} WHERE friendship_id = $1`, [id, hours]);
        expect((await db.query(`UPDATE calls SET created_at = created_at - ${step}, ring_expires_at = ring_expires_at - ${step},
          accepted_at = accepted_at - ${step}, ended_at = ended_at - ${step} WHERE friendship_id = $1`,
        [id, hours])).rowCount).toBe(callCount);
        await db.query(`UPDATE reports SET created_at = created_at - ${step}, retain_until = retain_until - ${step},
          evidence_sent_at = evidence_sent_at - ${step} WHERE reporter = ANY($1) AND target = ANY($1)`, [accounts, hours]);
      });
    }
    return { l, d, id, messages, consent, ring, end, ageBy, rows, view, report };
  }
  const round = async (mode: "off" | "chats" = "chats") => {
    const warnings: EraseLogWord[] = [];
    const job = createEraseLoop({ pool, mode, warn: (word) => warnings.push(word) });
    await job.tick();
    return warnings;
  };
  return { ...suite, app, staff, person, pair, send, block, round };
}
