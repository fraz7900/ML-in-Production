// Age the recorded history and its end together in the isolated database, using the real clock for HTTP and job rounds.
import { randomUUID } from "node:crypto";

import type { HTTPMethods } from "fastify";
import { expect, it } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { transact } from "../../projects/yaarian/services/backend/src/db.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { decisionsOn } from "../../projects/yaarian/services/backend/src/staff/decisions.js";
import { callPeople, type Person } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../projects/yaarian/services/backend/src/test-db.js";
import { createEraseLoop, type EraseLogWord } from "../../projects/yaarian/services/backend/src/safety/erase/loop.js";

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
          accepted_at = accepted_at - ${step}, ended_at = ended_at - ${step} WHERE id = $1`, [callId, hours])).rowCount).toBe(1);
        await db.query(`UPDATE reports SET created_at = created_at - ${step}, retain_until = retain_until - ${step},
          evidence_sent_at = evidence_sent_at - ${step} WHERE reporter = ANY($1) AND target = ANY($1)`, [accounts, hours]);
      });
    }
    return { l, d, id, messages, consent, requestId, callId, messageId, end, ageBy, rows, view, report };
  }
  const round = async (mode: "off" | "chats" = "chats") => {
    const warnings: EraseLogWord[] = [];
    const job = createEraseLoop({ pool, mode, warn: (word) => warnings.push(word) });
    await job.tick();
    return warnings;
  };
  return { ...suite, app, staff, person, pair, send, block, round };
}


import { appendFileSync } from "node:fs";
const say = (line: string) => appendFileSync(new URL("./probe-out.txt", import.meta.url), `${line}\n`);

type Row = Record<string, unknown>;
type Db = { query: (text: string, values?: unknown[]) => Promise<{ rows: Row[] }> };

// Every stored time of the schema, by table.column.
async function times(pool: Db): Promise<Map<string, string[]>> {
  const { rows: columns } = await pool.query(`SELECT table_name AS t, column_name AS c FROM information_schema.columns
    WHERE table_schema = current_schema() AND data_type = 'timestamp with time zone' ORDER BY 1, 2`);
  const all = new Map<string, string[]>();
  for (const { t, c } of columns) {
    const { rows } = await pool.query(`SELECT ${String(c)}::text AS v FROM ${String(t)} WHERE ${String(c)} IS NOT NULL ORDER BY 1`);
    all.set(`${String(t)}.${String(c)}`, rows.map((row) => String(row.v)));
  }
  return all;
}

// P1: which stored times does ageBy leave where they were?
it.skipIf(skipDbTests).each(ends)("P1 unmoved times after %s", async (reason) => {
  await withStory(async ({ pair, pool }) => {
    const chat = await pair();
    await chat.report("chat");
    await chat.end(reason);
    const before = await times(pool as unknown as Db);
    await chat.ageBy(reason, 47);
    const after = await times(pool as unknown as Db);
    const unmoved = [...after].filter(([key, now]) => now.some((v) => before.get(key)!.includes(v)))
      .map(([key, now]) => `${key}(${now.length})`);
    const moved = [...after].filter(([key, now]) => now.length > 0 && !now.some((v) => before.get(key)!.includes(v))).map(([key]) => key);
    say(`P1 ${reason}\n   unmoved: ${unmoved.join(", ")}\n   moved: ${moved.join(", ")}`);
  });
}, 30_000);

// P2: everything else L can ask about D and the pair, over the seven ends, right after the end and at 47, 49 and 73 hours.
it.skipIf(skipDbTests).each(ends)("P2 other answers to L: %s", async (reason) => {
  {
    await withStory(async ({ pair, round, send }) => {
      const chat = await pair();
      const { l, d } = chat;
      for (const who of [l, d]) await send("PUT", "/v1/me/profile", who, { interests: [], languages: ["en"] });
      await chat.end(reason);
      let aged = 0;
      for (const hours of [0, 47, 49, 73]) {
        if (hours > aged) await chat.ageBy(reason, hours - aged);
        aged = hours;
        await round();
        const asks: [string, HTTPMethods, string, object?][] = [
          ["profile", "GET", `/v1/profiles/${d.accountId}`],
          ["call", "GET", `/v1/calls/${chat.callId}`],
          ["token", "POST", `/v1/calls/${chat.callId}/token`],
          ["requests", "GET", "/v1/friend-requests"],
          ["discovery", "GET", "/v1/discovery"],
          ["send", "POST", chat.messages, { friendshipId: chat.id, text: "hi" }],
          ["ask", "POST", "/v1/friend-requests", { to: d.accountId, introPromptId: "new_here" }],
          ["ring", "POST", "/v1/calls", { friendshipId: chat.id }],
          ["consent v1", "GET", chat.consent],
          ["consent v2", "GET", chat.consent.replace("/v1/", "/v2/")],
          ["consent v3", "GET", chat.consent.replace("/v1/", "/v3/")],
          ["profile report", "POST", "/v1/reports", { targetAccountId: d.accountId, context: "profile", category: "other" }],
        ];
        for (const [name, method, url, payload] of asks) {
          const reply = await send(method, url, l, payload);
          const body = reply.body.replaceAll(d.accountId, "<D>").replaceAll(l.accountId, "<L>").replaceAll(chat.id, "<F>")
            .replaceAll(chat.callId, "<C>").replace(/\d{4}-\d\d-\d\dT[0-9:.]+Z/g, "<T>").replace(/tester_\d+/g, "<H>")
            .replace(/(req|frq|call|rpt|msg)_[A-Za-z0-9_-]+/g, "<ID>");
          say(`P2JSON ${JSON.stringify([`${name} @${hours}`, reason, `${reply.statusCode} ${body}`])}`);
        }
      }
    });
  }
}, 120_000);

// P3: the writers of case 8 with an open chat (each in its own fixture) and after the end: does the end refuse, or something else?
it.skipIf(skipDbTests).each(["open", "ended"] as const)("P3 the writers of case 8: %s", async (state) => {
  const names = ["message", "intro", "poke", "accept old request", "ring", "accept old call", "token of old call", "consent v1",
    "consent v2", "confirm v2", "consent v3", "confirm v3", "talk ask", "talk accept"];
  {
    for (let index = 0; index < names.length; index++) {
      await withStory(async ({ pair, send, app, pool }) => {
        const chat = await pair();
        const { l, d, id: friendshipId, messages, consent, requestId, callId } = chat;
        const v2 = consent.replace("/v1/", "/v2/");
        const v3 = consent.replace("/v1/", "/v3/");
        const writer = randomUUID();
        const oldV2 = await send("GET", v2, l);
        const oldV3 = await app.inject({ method: "GET", url: v3, headers: { authorization: `Bearer ${l.sessionToken}`, "consent-writer": writer } });
        const { offer: ordered } = oldV3.json<{ offer: { era: number; ownVersion: number; receipt: string } }>();
        await pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
        await pool.query("UPDATE accounts SET email_confirmed_at = clock_timestamp()");
        for (const who of [l, d]) {
          await send("PUT", "/v1/me/profile", who, { interests: [], languages: ["en"] });
          await send("PUT", "/v1/me/practice", who, { requestsOn: true });
        }
        const talk = () => ({ kind: "practice", promptId: "practice_together", language: "en", to: d.accountId, idempotencyKey: randomUUID() });
        const talkId = (await send("POST", "/v1/talk-requests", l, talk())).json<{ id: string }>().id;
        if (state === "ended") await chat.end("L blocks");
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
          ["PUT", v3, l, { friendshipId, enabled: true, writer, op: randomUUID(), writeSeq: 1, base: ordered.ownVersion, era: ordered.era }],
          ["POST", `${v3}/confirm`, l, { receipt: ordered.receipt }],
          ["POST", "/v1/talk-requests", l, talk()],
          ["POST", `/v1/talk-requests/${talkId}/actions`, d, { requestId: talkId, action: "accept" }],
        ];
        const [method, path, by, payload] = paths[index]!;
        const started = performance.now();
        const reply = await send(method, path, by, payload);
        say(`P3 ${state} ${names[index]} (${Math.round(performance.now() - started)} ms):${reply.statusCode} ${reply.statusCode < 300 ? "" : reply.body}`);
      });
    }
  }
}, 180_000);

// P4: the clock set back by 23 hours (the job does not wait), a chat that ended 30 hours ago: not one hour too early.
// This is the state that o1 breaks. The line stands at clock - 25 h.
it.skipIf(skipDbTests)("P4 a 23-hour rollback erases nothing younger than 48 hours", async () => {
  await withStory(async ({ pair, round, pool }) => {
    const chat = await pair();
    const before = await chat.rows();
    await chat.end("L blocks");
    await chat.ageBy("L blocks", 30);
    await pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '25 hours'");
    expect(await round()).toEqual([]);
    expect(await chat.rows()).toEqual(before);
    await chat.ageBy("L blocks", 19);
    await round();
    expect(await chat.rows()).toMatchObject({ erased: true, texts: [] });
  });
});

// P5: one chat that fails does not hold up the next (what o2 breaks), with the F7 fixtures.
it.skipIf(skipDbTests)("P5 a chat that cannot be erased does not stop the others", async () => {
  await withStory(async ({ pair, round, pool }) => {
    const stuck = await pair();
    const next = await pair();
    await stuck.end("D deletes");
    await stuck.ageBy("D deletes", 60);
    await next.end("D deletes");
    await next.ageBy("D deletes", 50);
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query("SELECT 1 FROM friendships WHERE id = $1 FOR UPDATE", [stuck.id]);
      expect(await round()).toContain("erase_failed");
    } finally {
      await db.query("ROLLBACK");
      db.release();
    }
    expect(await next.rows()).toMatchObject({ erased: true, texts: [] });
    await round();
    expect(await stuck.rows()).toMatchObject({ erased: true, texts: [] });
  });
});
