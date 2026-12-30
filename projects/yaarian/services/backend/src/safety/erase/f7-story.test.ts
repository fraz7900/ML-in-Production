// Age the recorded history and its end together in the isolated database, using the real clock for HTTP and job rounds.
import { randomUUID } from "node:crypto";

import type { HTTPMethods } from "fastify";
import { expect, it } from "vitest";

import { buildApp } from "../../app.js";
import { transact } from "../../db.js";
import { orderedPair } from "../../friends.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { decisionsOn } from "../../staff/decisions.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { createEraseLoop, type EraseLogWord } from "./loop.js";

const missing = [404, '{"error":"not_found"}'];
const suspended = [403, '{"error":"suspended"}'];
const empty = [200, '{"items":[]}'];
const accepted = [204, ""];
const wire = (reply: { statusCode: number; body: string }): [number, string] => [reply.statusCode, reply.body];
const agedView = (view: ReturnType<typeof wire>[], hours: number) => view.map(([status, body]) => [
  status,
  body.replace(/("(?:sentAt|since)":")([^"]+)/g, (_, prefix: string, value: string) =>
    prefix + new Date(Date.parse(value) - hours * 3_600_000).toISOString()),
]);
const chatText = "A message worth keeping with a report";
const ends = ["L blocks", "D blocks", "D deletes", "staff close", "same phone",
  "D deletes while suspended", "D is suspended"] as const;
type End = typeof ends[number];
type PairSide = "account_a" | "account_b";
let nextHandle = 0;

async function withStory(run: (story: Awaited<ReturnType<typeof startStory>>) => Promise<void>) {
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
    // Two messages can share a millisecond: the first is set before the second so that their order is certain.
    await pool.query("UPDATE messages SET sent_at = (SELECT sent_at FROM messages WHERE id = $2) - interval '1 second' WHERE id = $1",
      [sent.json<{ id: string }>().id, received.json<{ id: string }>().id]);
    for (const by of [l, d]) {
      expect((await send("PUT", consent, by, { friendshipId: id, enabled: true })).statusCode).toBe(200);
    }
    let callCount = 0;
    async function ring(caller = d) {
      const reply = await send("POST", "/v1/calls", caller, { friendshipId: id });
      expect(reply.statusCode).toBe(201);
      const call = reply.json<{ id: string; state: string }>();
      expect(call.state).toBe("ringing");
      callCount++;
      return call.id;
    }
    const callId = await ring();
    expect((await action(l, callId, "decline")).statusCode).toBe(200);
    const messageId = received.json<{ id: string }>().id;
    const reverseRing = async () => {
      const reverseId = await ring(l);
      expect((await action(d, reverseId, "decline")).statusCode).toBe(200);
      return reverseId;
    };
    const report = (kind: "chat" | "call", by = l, other = d, reportedCall = callId) => send("POST", "/v1/reports", by, {
      targetAccountId: other.accountId, context: kind, category: "other",
      ...(kind === "chat" ? { messageId: by === l ? messageId : sent.json<{ id: string }>().id } : { callId: reportedCall }),
    });
    const view = async (by = l) => [wire(await send("GET", messages, by)), wire(await send("GET", "/v1/friendships", by))];
    const openView = async (by = l) => {
      const open = await view(by);
      expect(open[0]![0]).toBe(200);
      expect(JSON.parse(open[0]![1]).items.map(({ id, text }: { id: string; text: string }) => ({ id, text })))
        .toEqual([{ id: sent.json<{ id: string }>().id, text: "Can I ask a question?" }, { id: messageId, text: chatText }]);
      return open;
    };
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
    return { l, d, id, messages, consent, ring, reverseRing, end, ageBy, rows, view, openView, report };
  }
  const round = async (mode: "off" | "chats" = "chats") => {
    const warnings: EraseLogWord[] = [];
    const job = createEraseLoop({ pool, mode, warn: (word) => warnings.push(word) });
    await job.tick();
    return warnings;
  };
  return { ...suite, app, staff, person, pair, send, block, round };
}

const orientations = ends.flatMap((reason) => {
  // Either block ends the pair through the same removed_at column, with both viewers checked below.
  const sides: PairSide[] = reason === "L blocks" || reason === "D blocks" ? ["account_a"] : ["account_a", "account_b"];
  return sides.map((dSide) => ({ reason, dSide }));
});

it.skipIf(skipDbTests).each(orientations)("F7 case 1: $reason with D at $dSide at 47, 49 and 73 hours", async ({ reason, dSide }) => {
  await withStory(async ({ pair, round, staff, pool }) => {
    const chat = await pair({ dSide });
    const fromD = await chat.openView(chat.d);
    const reverseCall = await chat.reverseRing();
    const language = reason === "L blocks" ? "en" : null;
    const interest = reason === "D blocks" ? "music" : null;
    // The current questions have no placeholders. Seed the stored values to exercise their erasure.
    if (language || interest) {
      await pool.query("UPDATE friendships SET opener_language = $2, opener_interest = $3 WHERE id = $1",
        [chat.id, language, interest]);
    }
    const before = await chat.rows();
    expect(before).toEqual({ erased: false, opener: [chat.l.accountId, "ask_song", language, interest],
      texts: ["Can I ask a question?", chatText] });
    const bothReport = reason === "L blocks" || reason === "D blocks";
    const evidence = async (hours: number) => (await pool.query<{ id: string; text: string; sent: string }>(`
      SELECT id, evidence_text AS text, (evidence_sent_at + $3::int * interval '1 hour')::text AS sent
      FROM reports WHERE context = 'chat' AND (reporter, target) IN (($1, $2), ($2, $1))
      ORDER BY reporter = $1 DESC
    `, [chat.l.accountId, chat.d.accountId, hours])).rows;
    let evidenceAt47: Awaited<ReturnType<typeof evidence>> = [];
    await chat.end(reason);
    for (const [hours, step] of [[47, 47], [49, 2], [73, 24]] as const) {
      await chat.ageBy(reason, step);
      const warnings = await round();
      expect(warnings).not.toContain("erase_failed");
      const reportAnswer = hours < 48 ? accepted : missing;
      expect([...await chat.view(), wire(await chat.report("chat")), wire(await chat.report("call"))],
        `${hours} hours after ${reason}`).toEqual([missing, empty, reportAnswer, reportAnswer]);
      expect(wire(await chat.report("call", chat.l, chat.d, reverseCall))).toEqual(reportAnswer);
      if (bothReport) {
        expect([...await chat.view(chat.d), wire(await chat.report("chat", chat.d, chat.l)),
          wire(await chat.report("call", chat.d, chat.l))]).toEqual([missing, empty, reportAnswer, reportAnswer]);
      }
      if (reason === "D is suspended") {
        expect(await chat.view(chat.d)).toEqual([suspended, suspended]);
      }
      if (hours === 47 || reason === "D is suspended") expect(await chat.rows()).toEqual(before);
      if (hours === 73 && reason !== "D is suspended") {
        expect(await chat.rows()).toEqual({ erased: true, opener: [null, null, null, null], texts: [] });
      }
      if (hours === 47) {
        const { rows: [dMessage, lMessage] } = await pool.query<{ sent: string }>(
          "SELECT sent_at::text AS sent FROM messages WHERE friendship_id = $1 ORDER BY sender = $2 DESC",
          [chat.id, chat.d.accountId]);
        evidenceAt47 = await evidence(0);
        expect(evidenceAt47).toEqual([{ id: expect.any(String), text: chatText, sent: dMessage!.sent },
          ...(bothReport ? [{ id: expect.any(String), text: "Can I ask a question?", sent: lMessage!.sent }] : [])]);
      }
      if (hours === 73) expect(await evidence(73 - 47)).toEqual(evidenceAt47);
    }
    if (reason === "D is suspended") {
      expect(await staff.lift(chat.d.accountId)).toEqual({ answer: "done" });
      expect(await chat.view(chat.d)).toEqual(agedView(fromD, 73));
    }
  });
});

it.skipIf(skipDbTests)("F7 case 2: lift restores everything, a second suspension starts fresh, and only deletion erases", async () => {
  await withStory(async ({ pair, round, staff, send }) => {
    const chat = await pair();
    const open = await chat.openView();
    const stored = await chat.rows();
    const reporting = async (expected: (string | number)[]) => {
      expect(wire(await chat.report("chat"))).toEqual(expected);
      expect(wire(await chat.report("call"))).toEqual(expected);
    };
    await chat.end("D is suspended");
    await chat.ageBy("D is suspended", 96);
    await round();
    await reporting(missing);
    expect(await chat.rows()).toEqual(stored);
    expect(await staff.lift(chat.d.accountId)).toEqual({ answer: "done" });
    expect(await chat.view()).toEqual(agedView(open, 96));
    await reporting(accepted);
    await chat.end("D is suspended");
    await reporting(accepted); // Old barred_at would still refuse both reports.
    await chat.ageBy("D is suspended", 47);
    await round();
    await reporting(accepted);
    await chat.ageBy("D is suspended", 2);
    await round();
    await reporting(missing);
    expect((await send("DELETE", "/v1/account", chat.d)).statusCode).toBe(200);
    await chat.ageBy("D deletes while suspended", 47);
    await round();
    expect(await chat.rows()).toEqual(stored);
    await chat.ageBy("D deletes while suspended", 2);
    await round();
    expect(await chat.rows()).toMatchObject({ erased: true, texts: [] });
    const banned = await pair();
    await banned.end("D is suspended");
    await banned.ageBy("D is suspended", 96);
    expect(await staff.ban(banned.d.accountId, "rules")).toEqual({ answer: "done" });
    await round();
    expect(wire(await banned.report("chat"))).toEqual(missing);
    expect(wire(await banned.report("call"))).toEqual(missing);
    expect(await banned.rows()).toMatchObject({ erased: false, texts: ["Can I ask a question?", chatText] });
  });
});

it.skipIf(skipDbTests)("F7 case 3: a block outlasts a suspension and starts its own report window", async () => {
  await withStory(async ({ pair, round, staff }) => {
    const chat = await pair();
    await chat.end("D is suspended");
    await chat.ageBy("D is suspended", 96);
    await round();
    await chat.end("L blocks");
    expect(wire(await chat.report("chat"))).toEqual(missing);
    expect(await staff.lift(chat.d.accountId)).toEqual({ answer: "done" });
    await chat.ageBy("L blocks", 47);
    await round();
    expect(await chat.view()).toEqual([missing, empty]);
    expect(wire(await chat.report("chat"))).toEqual(accepted);
    expect(wire(await chat.report("call"))).toEqual(accepted);
    await chat.ageBy("L blocks", 2);
    await round();
    expect(await chat.view()).toEqual([missing, empty]);
    expect(wire(await chat.report("chat"))).toEqual(missing);
    expect(wire(await chat.report("call"))).toEqual(missing);
    expect(await chat.rows()).toMatchObject({ erased: true, texts: [] });
    expect(await chat.view(chat.d)).toEqual([missing, empty]);
  });
});

// The two v3 consent writers each wait 2 seconds by design, and are exercised twice.
it.skipIf(skipDbTests)("F7 case 8: no pair writes before or after erasure", async () => {
  await withStory(async ({ pair, send, app, round, pool }) => {
    const chat = await pair();
    const { l, d, id: friendshipId, messages, consent } = chat;
    const v2 = consent.replace("/v1/", "/v2/");
    const v3 = consent.replace("/v1/", "/v3/");
    const writer = randomUUID();
    const oldV2 = await send("GET", v2, l);
    const oldV3 = await app.inject({ method: "GET", url: v3, headers: {
      authorization: `Bearer ${l.sessionToken}`, "consent-writer": writer,
    } });
    expect(oldV2.statusCode).toBe(200);
    expect(oldV3.statusCode).toBe(200);
    const { offer: ordered } = oldV3.json<{ offer: { era: number; ownVersion: number; receipt: string } }>();
    // There is no user route to turn on practice calls or confirm an email yet.
    await pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    await pool.query("UPDATE accounts SET email_confirmed_at = clock_timestamp()");
    for (const who of [l, d]) {
      expect((await send("PUT", "/v1/me/profile", who, { interests: [], languages: ["en"] })).statusCode).toBe(200);
      expect((await send("PUT", "/v1/me/practice", who, { requestsOn: true })).statusCode).toBe(200);
    }
    const talk = () => ({
      kind: "practice", promptId: "practice_together", language: "en", to: d.accountId, idempotencyKey: randomUUID(),
    });
    const request = await send("POST", "/v1/talk-requests", l, talk());
    expect(request.statusCode).toBe(201);
    const talkId = request.json<{ id: string }>().id;
    const callId = await chat.ring();
    await chat.end("L blocks");
    const paths: [HTTPMethods, string, Person, object?][] = [
      ["POST", messages, l, { friendshipId, text: "new message" }],
      ["POST", "/v1/friend-requests", l, { to: d.accountId, introPromptId: "new_here" }],
      ["POST", "/v1/friend-requests", l, { to: d.accountId, introPromptId: "ask_song" }],
      ["POST", "/v1/calls", l, { friendshipId }],
      ["POST", `/v1/calls/${callId}/actions`, l, { callId, action: "accept" }],
      ["POST", `/v1/calls/${callId}/token`, l],
      ["PUT", consent, l, { friendshipId, enabled: true }],
      ["PUT", v2, l, { friendshipId, enabled: true }],
      ["POST", `${v2}/confirm`, l, { receipt: oldV2.json<{ receipt: string }>().receipt }],
      ["PUT", v3, l, { friendshipId, enabled: true, writer, op: randomUUID(), writeSeq: 1,
        base: ordered.ownVersion, era: ordered.era }],
      ["POST", `${v3}/confirm`, l, { receipt: ordered.receipt }],
      ["POST", "/v1/talk-requests", l, talk()],
      ["POST", `/v1/talk-requests/${talkId}/actions`, d, { requestId: talkId, action: "accept" }],
    ];
    const state = () => Promise.all(["friendships", "messages", "friend_requests", "consents", "pair_notice",
      "consent_owners", "consent_writers", "consent_ops", "calls", "call_participants", "talk_requests"].map(async (table) =>
      (await pool.query(`SELECT row_to_json(t)::text AS row FROM ${table} t ORDER BY 1`)).rows));
    for (const erased of [false, true]) {
      if (erased) {
        // talk_requests_guard forbids changing the now-terminal practice request's timestamps.
        await chat.ageBy("L blocks", 49);
        await round();
      }
      expect(await chat.rows()).toMatchObject({ erased });
      const before = await state();
      for (const [method, path, by, payload] of paths) {
        const reply = await send(method, path, by, payload);
        expect(reply.statusCode, `${method} ${path} returned ${reply.body}`).toBeLessThan(429);
        expect(reply.statusCode, `${method} ${path} rejected the test input`).not.toBe(400);
        expect(await state(), `${method} ${path} changed pair data`).toEqual(before);
      }
    }
  });
}, 30_000);

it.skipIf(skipDbTests)("F7 case 8: blocking stops tokens for a previously accepted call", async () => {
  await withStory(async ({ pair, send, round }) => {
    const chat = await pair();
    const callId = await chat.ring();
    expect((await send("POST", `/v1/calls/${callId}/actions`, chat.l, { callId, action: "accept" })).statusCode).toBe(200);
    const token = `/v1/calls/${callId}/token`;
    expect((await send("POST", token, chat.l)).statusCode).toBe(200);
    await chat.end("L blocks");
    expect((await send("POST", token, chat.l)).statusCode).toBe(403);
    await chat.ageBy("L blocks", 49);
    await round();
    // T-052 T2: past the line the server no longer knows this call, so there is nothing left to refuse a token for.
    expect(wire(await send("POST", token, chat.l))).toEqual(missing);
  });
});

it.skipIf(skipDbTests)("F7 case 9: two rounds preserve an unrelated chat byte for byte", async () => {
  await withStory(async ({ pair, round, send, pool }) => {
    const due = await pair();
    const open = await pair({ existing: due.l });
    const snapshot = async (view: ReturnType<typeof wire>) => ({
      wire: view,
      rows: (await pool.query("SELECT row_to_json(m)::text AS row FROM messages m WHERE friendship_id = $1 ORDER BY id",
        [open.id])).rows,
      friendship: (await pool.query("SELECT row_to_json(f)::text AS row FROM friendships f WHERE id = $1", [open.id])).rows,
    });
    const before = await snapshot((await open.openView())[0]!);
    expect(before.rows).toHaveLength(2);
    await due.end("D deletes");
    await due.ageBy("D deletes", 73);
    const warnings = await Promise.all([round(), round()]);
    expect(warnings.flat()).not.toContain("erase_failed");
    expect(await due.rows()).toMatchObject({ erased: true, texts: [] });
    expect(await snapshot(wire(await send("GET", open.messages, open.l)))).toEqual(before);
  });
});

it.skipIf(skipDbTests)("F7 case 10: off moves the line without erasing messages or opener", async () => {
  await withStory(async ({ pair, round, pool }) => {
    const chat = await pair();
    const stored = await chat.rows();
    await chat.end("L blocks");
    await chat.ageBy("L blocks", 49);
    await pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '50 hours'");
    expect(wire(await chat.report("chat"))).toEqual(accepted);
    expect(wire(await chat.report("call"))).toEqual(accepted);
    expect(await round("off")).toEqual([]);
    expect(wire(await chat.report("chat"))).toEqual(missing);
    expect(wire(await chat.report("call"))).toEqual(missing);
    expect(await chat.rows()).toEqual(stored);
    await round();
    expect(await chat.rows()).toMatchObject({ erased: true, texts: [] });
  });
});
