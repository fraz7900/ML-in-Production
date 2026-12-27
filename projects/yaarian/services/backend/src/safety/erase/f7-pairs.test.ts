import { randomUUID } from "node:crypto";

import type { HTTPMethods } from "fastify";
import { expect, it } from "vitest";

import type { Person } from "../../test-call-ends.js";
import { skipDbTests } from "../../test-db.js";
import { withStory } from "./test-f7-story.js";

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
    expect((await send("POST", token, chat.l)).statusCode).toBe(403);
  });
});
