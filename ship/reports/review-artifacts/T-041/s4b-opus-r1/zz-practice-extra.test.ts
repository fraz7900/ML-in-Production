// Opus r1 probe: a refused practice join through the real webhook app and its log (F-T-041-703); no row for the statement;
// a missing switch row; the token's repair path with a block during the room request; a hang-up while the token waits.
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";

import { newOpaqueId, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { acceptDigest } from "./calls/accept-session.js";
import type { CallRow } from "./calls/routes.js";
import { Delivery } from "./delivery.js";
import { postSigned } from "./join-fixtures.js";
import type { RateLimiter } from "./limits.js";
import { roomDecision } from "./rooms/eligibility.js";
import { drainDetached, joinChecker } from "./rooms/join-check.js";
import { buildWebhookApp } from "./rooms/webhook.js";
import type { Services } from "./services.js";
import { isolatedDatabase } from "./test-db.js";
import { seedPracticeCall } from "./test-practice-call.js";
import { roomStub } from "./test-room-media.js";

describe("practice extras", { timeout: 40_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let hook: ReturnType<typeof buildWebhookApp>;
  let services: Services;
  let port: number;
  const stub = roomStub();
  const hookLines: string[] = [];
  let handles = 0;
  const sql = (text: string, args: unknown[] = []) => suite.pool.query(text, args);

  beforeAll(async () => {
    suite = await isolatedDatabase();
    const push = { standard: async () => undefined, voip: async () => undefined };
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: stub.media, push });
    await app.ready();
    services = { pool: suite.pool, config: { ...suite.config, DEPLOY_ENV: "test" }, delivery: new Delivery(undefined),
      rate: {} as RateLimiter, media: stub.media, warnRoomCleanup: () => undefined };
    hook = buildWebhookApp({ pool: suite.pool, config: services.config, log: (line) => hookLines.push(line), ...joinChecker(services) });
    await hook.listen({ host: "127.0.0.1", port: 0 });
    port = (hook.server.address() as AddressInfo).port;
    await sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  }, 30_000);
  afterAll(async () => { await drainDetached(services); await hook?.close(); await app?.close(); await suite?.close(); }, 30_000);

  async function practice() {
    const people = [];
    for (let i = 0; i < 2; i += 1) {
      handles += 1;
      const handle = `ze${String.fromCharCode(...[...String(handles)].map((digit) => 97 + Number(digit)))}`;
      people.push(RegisterResponse.parse((await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(), handle,
        clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } })).json()));
    }
    const [caller, callee] = people as [RegisterResponse, RegisterResponse];
    await sql("UPDATE accounts SET email_confirmed_at = clock_timestamp()");
    const [nonce, sid] = [newOpaqueId("room"), `RM_${randomUUID()}`];
    const { callId } = await seedPracticeCall(suite.pool, caller.accountId, callee.accountId, { roomNonce: nonce, roomSid: sid, roomReadyAt: new Date() });
    const hash = ((await sql("SELECT token_hash FROM sessions WHERE account_id = $1", [callee.accountId])).rows[0] as { token_hash: string }).token_hash;
    await sql("UPDATE calls SET room_provisioned_once = true, accept_session_digest = $2 WHERE id = $1", [callId, acceptDigest(callId, hash)]);
    stub.rooms.set(callId, { nonce, sid });
    return { callId, sid, caller, callee };
  }
  type Practice = Awaited<ReturnType<typeof practice>>;
  const token = (call: Practice, who: RegisterResponse) => app.inject({ method: "POST", url: `/v1/calls/${call.callId}/token`,
    headers: { authorization: `Bearer ${who.sessionToken}` } });
  const block = (call: Practice) => sql("INSERT INTO blocks (blocker, target) VALUES ($1, $2)", [call.callee.accountId, call.caller.accountId]);

  it("703: a refused practice join leaves a fixed code in the log", async () => {
    const call = await practice();
    expect((await token(call, call.caller)).statusCode).toBe(200);
    const identity = ((await sql("SELECT identity FROM call_participants WHERE call_id = $1 AND account_id = $2",
      [call.callId, call.caller.accountId])).rows[0] as { identity: string }).identity;
    await block(call);
    const event = { id: `EV_${randomUUID()}`, event: "participant_joined", createdAt: Math.floor(Date.now() / 1000),
      room: { name: call.callId, sid: call.sid }, participant: { identity, sid: `PA_${randomUUID()}` } };
    expect((await postSigned(port, event)).status).toBe(204);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(hookLines.join("")).toContain("blocked");
  });

  it("no row for the statement: refused at both stages", async () => {
    const client = await suite.pool.connect();
    try {
      for (const stage of ["token", "join"] as const) {
        expect(await roomDecision(client, services, stage, { call: { id: "call_none", kind: "practice" } as CallRow, friendship: null,
          accounts: new Map(), now: new Date(), callState: "accepted", requesterIsParticipant: true, sessionAllowed: true, roomCurrent: true }))
          .toMatchObject({ eligible: false });
      }
    } finally { client.release(); }
  });

  it("a missing switch row counts as off", async () => {
    const call = await practice();
    await sql("DELETE FROM call_kind_switches WHERE kind = 'practice'");
    try { expect((await token(call, call.caller)).statusCode).toBe(403); }
    finally { await sql("INSERT INTO call_kind_switches (kind, enabled) VALUES ('practice', true)"); }
  });

  it("the room is missing: repaired with a token; a block during the room request: refused", async () => {
    const good = await practice();
    stub.rooms.delete(good.callId);
    expect((await token(good, good.caller)).statusCode).toBe(200);
    const call = await practice();
    stub.rooms.delete(call.callId);
    const open = stub.media.open;
    stub.media.open = async (id, nonce, ...rest) => { await block(call); return (open as (...a: unknown[]) => Promise<string>)(id, nonce, ...rest); };
    try {
      const reply = await token(call, call.caller);
      expect([reply.statusCode, reply.body]).toEqual([403, '{"error":"not_accepted"}']);
    } finally { stub.media.open = open; }
  });

  it("past the planned end: the refusal keeps the end that the request made", async () => {
    const call = await practice();
    await sql(`UPDATE calls SET created_at = clock_timestamp() - interval '40 minutes', accepted_at = clock_timestamp() - interval '40 minutes',
      planned_end_at = clock_timestamp() - interval '1 minute' WHERE id = $1`, [call.callId]);
    const reply = await token(call, call.caller);
    expect([reply.statusCode, reply.body]).toEqual([403, '{"error":"not_accepted"}']);
    expect((await sql("SELECT state, end_kind FROM calls WHERE id = $1", [call.callId])).rows).toEqual([{ state: "ended", end_kind: "time_up" }]);
  });

  it("another session wins during the probe: refused under the lock", async () => {
    const call = await practice();
    const gate = stub.armProbe();
    const pending = token(call, call.callee);
    await gate.entered;
    await sql("UPDATE calls SET accept_session_digest = repeat('b', 64) WHERE id = $1", [call.callId]);
    gate.release();
    const reply = await pending;
    expect([reply.statusCode, reply.body]).toEqual([403, '{"error":"not_accepted"}']);
  });
});
