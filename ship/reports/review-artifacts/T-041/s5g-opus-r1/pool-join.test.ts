// Review of T-041 S5g, question 4: an allowed person joins while the three connections of the maintenance pool are taken.
import { createHash, randomUUID } from "node:crypto";

import { newOpaqueId } from "@yaarian/shared";
import { AccessToken } from "livekit-server-sdk";
import { expect, it } from "vitest";

import { buildApp, createAppPool } from "../../projects/yaarian/services/backend/src/app.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { joinChecker } from "../../projects/yaarian/services/backend/src/rooms/join-check.js";
import { buildWebhookApp } from "../../projects/yaarian/services/backend/src/rooms/webhook.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

it.each([[0, 204, 0], [3, 503, 1]])("%i of 3 connections taken: the webhook answers %i, removals %i", async (taken, status, removals) => {
  const suite = await isolatedDatabase();
  const pool = createAppPool(suite.config.DATABASE_URL, 3);
  const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
  const removed: string[] = [];
  const lines: string[] = [];
  const [sid, nonce, identity] = [`RM_${randomUUID()}`, newOpaqueId("room"), newOpaqueId("cp")];
  const people = callPeople(app, suite.pool);
  await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  const call = await people.practiceCall({ roomSid: sid, roomNonce: nonce });
  await suite.pool.query("UPDATE accounts SET email_confirmed_at = clock_timestamp() WHERE id = ANY($1)", [[call.caller.accountId, call.callee.accountId]]);
  await suite.pool.query("INSERT INTO call_participants VALUES ($1,$2,$3)", [call.id, call.caller.accountId, identity]);
  const media = { ...idleMedia, rooms: async () => [{ name: call.id, sid, metadata: nonce }],
    participants: async () => [{ identity, sid: "PA_1" }], remove: async (_room: string, who: string) => { removed.push(who); } };
  const services = { pool, config: suite.config, delivery: new Delivery(undefined), media, warnRoomCleanup: () => undefined,
    rate: { check: async () => undefined } } as unknown as Services;
  // As in app.ts.
  const webhook = buildWebhookApp({ pool, config: suite.config, log: (line) => lines.push(line), ...joinChecker(services) });
  const clients = await Promise.all(Array.from({ length: taken }, () => pool.connect()));
  try {
    const body = Buffer.from(JSON.stringify({ id: `EV_${randomUUID()}`, event: "participant_joined", createdAt: Math.floor(Date.now() / 1000),
      room: { name: call.id, sid }, participant: { identity, sid: "PA_1" } }));
    const jwt = new AccessToken(suite.config.LIVEKIT_API_KEY, suite.config.LIVEKIT_API_SECRET, { ttl: 60 });
    jwt.sha256 = createHash("sha256").update(body).digest("base64");
    const from = performance.now();
    const reply = await webhook.inject({ method: "POST", url: "/internal/livekit", payload: body,
      headers: { "content-type": "application/webhook+json", authorization: await jwt.toJwt() } });
    process.stdout.write(`taken ${taken}: ${reply.statusCode} after ${Math.round(performance.now() - from)} ms, removed ${removed.length}, log ${lines.join(" ")}\n`);
    expect(reply.statusCode).toBe(status);
    expect(new Set(removed).size).toBe(removals);
  } finally {
    for (const client of clients) client.release();
    await webhook.close();
    await app.close();
    await pool.end();
    await suite.close();
  }
}, 40_000);
