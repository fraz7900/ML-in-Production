// W: each writer of case 8 on a fixture of its own while the chat is OPEN. Does it write there? Same preparation as case 8.
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import { withStory } from "../../projects/yaarian/services/backend/src/safety/erase/test-f7-story.js";

const say = (line: string) => appendFileSync(fileURLToPath(new URL("./probe-out.txt", import.meta.url)), `${line}\n`);
const names = ["message", "request new_here", "request ask_song", "ring", "ring, none live", "accept ring", "token of ring",
  "consent v1", "consent v1, was off", "consent v2", "consent v2, was off", "confirm v2", "consent v3", "confirm v3",
  "talk ask", "talk ask, none open", "talk accept", "request action"];
const TABLES = ["friendships", "messages", "friend_requests", "consents", "pair_notice", "consent_owners", "consent_writers",
  "consent_ops", "calls", "call_participants", "talk_requests"];

it.each(names)("W open chat: %s", async (name) => {
  await withStory(async ({ pair, send, app, pool }) => {
    const chat = await pair();
    const { l, d, id: friendshipId, messages, consent } = chat;
    const v2 = consent.replace("/v1/", "/v2/");
    const v3 = consent.replace("/v1/", "/v3/");
    if (name.endsWith("was off")) {
      expect((await send("PUT", consent, l, { friendshipId, enabled: false })).statusCode).toBe(200);
    }
    const writer = randomUUID();
    const receipt = (await send("GET", v2, l)).json<{ receipt: string }>().receipt;
    const { offer } = (await app.inject({ method: "GET", url: v3, headers: {
      authorization: `Bearer ${l.sessionToken}`, "consent-writer": writer,
    } })).json<{ offer: { era: number; ownVersion: number; receipt: string } }>();
    await pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    await pool.query("UPDATE accounts SET email_confirmed_at = clock_timestamp()");
    for (const who of [l, d]) {
      expect((await send("PUT", "/v1/me/profile", who, { interests: [], languages: ["en"] })).statusCode).toBe(200);
      expect((await send("PUT", "/v1/me/practice", who, { requestsOn: true })).statusCode).toBe(200);
    }
    const talk = () => ({
      kind: "practice", promptId: "practice_together", language: "en", to: d.accountId, idempotencyKey: randomUUID(),
    });
    const talkId = name === "talk ask, none open" ? "" : (await send("POST", "/v1/talk-requests", l, talk())).json<{ id: string }>().id;
    const callId = name === "ring, none live" ? "" : await chat.ring();
    const { rows: [request] } = await pool.query<{ id: string }>("SELECT id FROM friend_requests");
    const requestId = request!.id;
    const asks: Record<string, () => ReturnType<typeof send>> = {
      message: () => send("POST", messages, l, { friendshipId, text: "new message" }),
      "request new_here": () => send("POST", "/v1/friend-requests", l, { to: d.accountId, introPromptId: "new_here" }),
      "request ask_song": () => send("POST", "/v1/friend-requests", l, { to: d.accountId, introPromptId: "ask_song" }),
      ring: () => send("POST", "/v1/calls", l, { friendshipId }),
      "ring, none live": () => send("POST", "/v1/calls", l, { friendshipId }),
      "accept ring": () => send("POST", `/v1/calls/${callId}/actions`, l, { callId, action: "accept" }),
      "token of ring": () => send("POST", `/v1/calls/${callId}/token`, l),
      "consent v1": () => send("PUT", consent, l, { friendshipId, enabled: true }),
      "consent v1, was off": () => send("PUT", consent, l, { friendshipId, enabled: true }),
      "consent v2": () => send("PUT", v2, l, { friendshipId, enabled: true }),
      "consent v2, was off": () => send("PUT", v2, l, { friendshipId, enabled: true }),
      "confirm v2": () => send("POST", `${v2}/confirm`, l, { receipt }),
      "consent v3": () => send("PUT", v3, l, { friendshipId, enabled: true, writer, op: randomUUID(), writeSeq: 1,
        base: offer.ownVersion, era: offer.era }),
      "confirm v3": () => send("POST", `${v3}/confirm`, l, { receipt: offer.receipt }),
      "talk ask": () => send("POST", "/v1/talk-requests", l, talk()),
      "talk ask, none open": () => send("POST", "/v1/talk-requests", l, talk()),
      "talk accept": () => send("POST", `/v1/talk-requests/${talkId}/actions`, d, { requestId: talkId, action: "accept" }),
      "request action": () => send("POST", `/v1/friend-requests/${requestId}/actions`, d, { requestId, action: "accept" }),
    };
    const state = () => Promise.all(TABLES.map(async (table) =>
      JSON.stringify((await pool.query(`SELECT row_to_json(t)::text AS row FROM ${table} t ORDER BY 1`)).rows)));
    const before = await state();
    const reply = await asks[name]!();
    const after = await state();
    const changed = TABLES.filter((_, i) => before[i] !== after[i]);
    say(`W ${name}: ${reply.statusCode} ${reply.statusCode < 300 ? "" : reply.body} writes: ${changed.join(", ") || "NOTHING"}`);
  });
}, 45_000);
