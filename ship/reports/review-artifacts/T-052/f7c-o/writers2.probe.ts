// V: the writers of case 8 that did not write in writers.probe.ts, now with nothing else in their way (no live ring, consent
// off, no open practice request). `ended` asks the two friend requests and the request action after a block, and again after
// the row of the block is taken away, to see what refuses them.
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import { withStory } from "../../projects/yaarian/services/backend/src/safety/erase/test-f7-story.js";

const say = (line: string) => appendFileSync(fileURLToPath(new URL("./probe-out.txt", import.meta.url)), `${line}\n`);
const TABLES = ["friendships", "messages", "friend_requests", "consents", "pair_notice", "consent_owners", "consent_writers",
  "consent_ops", "calls", "call_participants", "talk_requests"];

it.each(["consent v1", "consent v2", "talk ask", "talk accept"])("V open chat: %s", async (name) => {
  await withStory(async ({ pair, send, pool }) => {
    const chat = await pair();
    const { l, d, id: friendshipId, consent } = chat;
    const v2 = consent.replace("/v1/", "/v2/");
    if (name.startsWith("consent")) {
      expect((await send("PUT", consent, l, { friendshipId, enabled: false })).statusCode).toBe(200);
    }
    await pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    await pool.query("UPDATE accounts SET email_confirmed_at = clock_timestamp()");
    for (const who of [l, d]) {
      expect((await send("PUT", "/v1/me/profile", who, { interests: [], languages: ["en"] })).statusCode).toBe(200);
      expect((await send("PUT", "/v1/me/practice", who, { requestsOn: true })).statusCode).toBe(200);
    }
    const talk = () => send("POST", "/v1/talk-requests", l, {
      kind: "practice", promptId: "practice_together", language: "en", to: d.accountId, idempotencyKey: randomUUID(),
    });
    const talkId = name === "talk accept" ? (await talk()).json<{ id: string }>().id : "";
    const state = () => Promise.all(TABLES.map(async (table) =>
      JSON.stringify((await pool.query(`SELECT row_to_json(t)::text AS row FROM ${table} t ORDER BY 1`)).rows)));
    const before = await state();
    const reply = await (name === "talk ask" ? talk()
      : name === "talk accept" ? send("POST", `/v1/talk-requests/${talkId}/actions`, d, { requestId: talkId, action: "accept" })
      : send("PUT", name === "consent v1" ? consent : v2, l, { friendshipId, enabled: true }));
    const after = await state();
    say(`V ${name}: ${reply.statusCode} ${reply.statusCode < 300 ? "" : reply.body} writes: ${TABLES.filter((_, i) => before[i] !== after[i]).join(", ") || "NOTHING"}`);
  });
}, 45_000);

it.each(["new_here", "ask_song", "action"])("V ended: friend request %s", async (name) => {
  await withStory(async ({ pair, send, pool }) => {
    const chat = await pair();
    const { l, d } = chat;
    await chat.end("L blocks");
    const { rows: [request] } = await pool.query<{ id: string }>("SELECT id FROM friend_requests");
    const ask = () => name === "action"
      ? send("POST", `/v1/friend-requests/${request!.id}/actions`, d, { requestId: request!.id, action: "accept" })
      : send("POST", "/v1/friend-requests", l, { to: d.accountId, introPromptId: name });
    const withBlock = await ask();
    await pool.query("DELETE FROM blocks");
    const without = await ask();
    say(`V ended, friend request ${name}: with the block ${withBlock.statusCode} ${withBlock.body}, without its row ${without.statusCode} ${without.statusCode < 300 ? "written" : without.body}`);
  });
}, 45_000);
