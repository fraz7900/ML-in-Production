// Age only the recorded ends in an isolated database so the real HTTP handlers and job round share the real clock.
import { randomUUID } from "node:crypto";

import type { HTTPMethods } from "fastify";
import { expect, it } from "vitest";

import { buildApp } from "../../app.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { decisionsOn } from "../../staff/decisions.js";
import { callPeople, type Person } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { createEraseLoop, type EraseLogWord } from "./loop.js";

const missing = [404, '{"error":"not_found"}'];
const suspended = [403, '{"error":"suspended"}'];
const empty = [200, '{"items":[]}'];
const accepted = [204, ""];
const wire = (reply: { statusCode: number; body: string }) => [reply.statusCode, reply.body];
const chatText = "A message worth keeping with a report";
const ends = ["L blocks", "D blocks", "D deletes", "staff close", "same phone",
  "D deletes while suspended", "D is suspended"] as const;
type End = typeof ends[number];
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
  const config = { ...suite.config, CONSENT_V3_ENABLED: true, warmup: { ...suite.config.warmup, minMessagesEach: 1 } };
  const app = buildApp({ config, pool, redisPrefix, media: idleMedia });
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
  async function pair(existing?: Person) {
    const l = existing ?? await person();
    const phone = register();
    const d = await person(phone);
    const ask = await send("POST", "/v1/friend-requests", l, { to: d.accountId, introPromptId: "ask_song" });
    expect(ask.statusCode).toBe(201);
    const { id: requestId } = ask.json<{ id: string }>();
    const answer = await send("POST", `/v1/friend-requests/${requestId}/actions`, d, { requestId, action: "accept" });
    expect(answer.statusCode).toBe(200);
    const { friendship: { id } } = answer.json<{ friendship: { id: string } }>();
    const messages = `/v1/friendships/${id}/messages`;
    const consent = `/v1/friendships/${id}/call-consent`;
    const sent = await send("POST", messages, l, { friendshipId: id, text: "Can I ask a question?" });
    const received = await send("POST", messages, d, { friendshipId: id, text: chatText });
    expect(sent.statusCode).toBe(201);
    expect(received.statusCode).toBe(201);
    for (const by of [l, d]) {
      expect((await send("PUT", consent, by, { friendshipId: id, enabled: true })).statusCode).toBe(200);
    }
    const ring = await send("POST", "/v1/calls", d, { friendshipId: id });
    expect(ring.statusCode).toBe(201);
    const { id: callId } = ring.json<{ id: string }>();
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
    async function age(reason: End, hours: number) {
      const stamp = "clock_timestamp() - $2 * interval '1 hour'";
      if (reason === "L blocks" || reason === "D blocks") {
        expect((await pool.query(`UPDATE friendships SET removed_at = ${stamp} WHERE id = $1 AND removed_at IS NOT NULL`,
          [id, hours])).rowCount).toBe(1);
      } else if (reason === "D is suspended") {
        // The trigger normally keeps barred_at fixed. Bypass it only to age the timestamp it has already written.
        const db = await pool.connect();
        try {
          await db.query("BEGIN");
          await db.query("ALTER TABLE accounts DISABLE TRIGGER accounts_set_barred_at");
          expect((await db.query(`UPDATE accounts SET barred_at = ${stamp} WHERE id = $1 AND barred_at IS NOT NULL`,
            [d.accountId, hours])).rowCount).toBe(1);
          await db.query("ALTER TABLE accounts ENABLE TRIGGER accounts_set_barred_at");
          await db.query("COMMIT");
        } finally {
          await db.query("ROLLBACK");
          db.release();
        }
      } else if (reason === "D deletes while suspended") {
        expect((await pool.query(`UPDATE account_erasures SET asked_at = ${stamp} WHERE account_id = $1`,
          [d.accountId, hours])).rowCount).toBe(1);
      } else {
        expect((await pool.query(`UPDATE accounts SET closed_at = ${stamp} WHERE id = $1 AND closed_at IS NOT NULL`,
          [d.accountId, hours])).rowCount).toBe(1);
      }
    }
    return { l, d, id, messages, consent, requestId, callId, messageId, end, age, rows, view, report };
  }
  const round = async (mode: "off" | "chats" = "chats") => {
    const warnings: EraseLogWord[] = [];
    const job = createEraseLoop({ pool, mode, warn: (word) => warnings.push(word) });
    await job.tick();
    return warnings;
  };
  return { ...suite, app, staff, person, pair, send, block, round };
}

it.skipIf(skipDbTests).each(ends)("F7 case 1: %s has the same answers at 47, 49 and 73 hours", async (reason) => {
  await withStory(async ({ pair, round, staff }) => {
    const chat = await pair();
    const before = await chat.rows();
    expect(before).toEqual({ erased: false, opener: [chat.l.accountId, "ask_song", null, null],
      texts: ["Can I ask a question?", chatText] });
    const fromD = await chat.view(chat.d);
    await chat.end(reason);
    for (const hours of [47, 49, 73]) {
      if (reason === "D deletes while suspended") await chat.age("D is suspended", hours);
      await chat.age(reason, hours);
      const warnings = await round();
      expect(warnings).not.toContain("erase_failed");
      const reportAnswer = hours < 48 ? accepted : missing;
      expect([...await chat.view(), wire(await chat.report("chat")), wire(await chat.report("call"))],
        `${hours} hours after ${reason}`).toEqual([missing, empty, reportAnswer, reportAnswer]);
      if (reason === "L blocks" || reason === "D blocks") {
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
    }
    if (reason === "D is suspended") {
      expect(await staff.lift(chat.d.accountId)).toEqual({ answer: "done" });
      expect(await chat.view(chat.d)).toEqual(fromD);
    }
  });
});

it.skipIf(skipDbTests)("F7 case 2: lift restores everything, a second suspension starts fresh, and only deletion erases", async () => {
  await withStory(async ({ pair, round, staff, send }) => {
    const chat = await pair();
    const open = await chat.view();
    const stored = await chat.rows();
    const reporting = async (expected: (string | number)[]) => {
      expect(wire(await chat.report("chat"))).toEqual(expected);
      expect(wire(await chat.report("call"))).toEqual(expected);
    };
    await chat.end("D is suspended");
    await chat.age("D is suspended", 96);
    await round();
    await reporting(missing);
    expect(await chat.rows()).toEqual(stored);
    expect(await staff.lift(chat.d.accountId)).toEqual({ answer: "done" });
    expect(await chat.view()).toEqual(open);
    await reporting(accepted);
    await chat.end("D is suspended");
    await reporting(accepted); // Old barred_at would still refuse both reports.
    await chat.age("D is suspended", 47);
    await round();
    await reporting(accepted);
    await chat.age("D is suspended", 49);
    await round();
    await reporting(missing);
    expect((await send("DELETE", "/v1/account", chat.d)).statusCode).toBe(200);
    await chat.age("D deletes while suspended", 47);
    await round();
    expect(await chat.rows()).toEqual(stored);
    await chat.age("D deletes while suspended", 49);
    await round();
    expect(await chat.rows()).toMatchObject({ erased: true, texts: [] });
    const banned = await pair();
    await banned.end("D is suspended");
    await banned.age("D is suspended", 96);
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
    await chat.age("D is suspended", 96);
    await round();
    await chat.end("L blocks");
    expect(wire(await chat.report("chat"))).toEqual(missing);
    expect(await staff.lift(chat.d.accountId)).toEqual({ answer: "done" });
    await chat.age("L blocks", 47);
    await round();
    expect(await chat.view()).toEqual([missing, empty]);
    expect(wire(await chat.report("chat"))).toEqual(accepted);
    expect(wire(await chat.report("call"))).toEqual(accepted);
    await chat.age("L blocks", 49);
    await round();
    expect(await chat.view()).toEqual([missing, empty]);
    expect(wire(await chat.report("chat"))).toEqual(missing);
    expect(wire(await chat.report("call"))).toEqual(missing);
    expect(await chat.rows()).toMatchObject({ erased: true, texts: [] });
    expect(await chat.view(chat.d)).toEqual([missing, empty]);
  });
});

it.skipIf(skipDbTests)("F7 case 9: two rounds preserve an unrelated chat byte for byte", async () => {
  await withStory(async ({ pair, round, send, pool }) => {
    const due = await pair();
    const open = await pair(due.l);
    const snapshot = async () => ({
      wire: wire(await send("GET", open.messages, open.l)),
      rows: (await pool.query("SELECT row_to_json(m)::text AS row FROM messages m WHERE friendship_id = $1 ORDER BY id",
        [open.id])).rows,
      friendship: (await pool.query("SELECT row_to_json(f)::text AS row FROM friendships f WHERE id = $1", [open.id])).rows,
    });
    const before = await snapshot();
    expect(before.rows).toHaveLength(2);
    await due.end("D deletes");
    await due.age("D deletes", 73);
    const warnings = await Promise.all([round(), round()]);
    expect(warnings.flat()).not.toContain("erase_failed");
    expect(await due.rows()).toMatchObject({ erased: true, texts: [] });
    expect(await snapshot()).toEqual(before);
  });
});

it.skipIf(skipDbTests)("F7 case 8: no pair writes before or after erasure", async () => {
  await withStory(async ({ pair, send, app, round, pool }) => {
    const chat = await pair();
    const { l, d, id: friendshipId, messages, consent, requestId, callId } = chat;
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
    await chat.end("L blocks");
    const paths: [HTTPMethods, string, Person, object?][] = [
      ["POST", messages, l, { friendshipId, text: "new message" }],
      ["POST", "/v1/friend-requests", l, { to: d.accountId, introPromptId: "new_here" }],
      ["POST", "/v1/friend-requests", l, { to: d.accountId, introPromptId: "ask_song" }],
      ["POST", `/v1/friend-requests/${requestId}/actions`, d, { requestId, action: "accept" }],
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
      "consent_owners", "consent_writers", "consent_ops", "calls", "talk_requests"].map(async (table) =>
      (await pool.query(`SELECT row_to_json(t)::text AS row FROM ${table} t ORDER BY 1`)).rows));
    for (const erased of [false, true]) {
      if (erased) {
        await chat.age("L blocks", 49);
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
});

it.skipIf(skipDbTests)("F7 case 10: off moves the line without erasing messages or opener", async () => {
  await withStory(async ({ pair, round, pool }) => {
    const chat = await pair();
    const stored = await chat.rows();
    await chat.end("L blocks");
    await chat.age("L blocks", 49);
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
