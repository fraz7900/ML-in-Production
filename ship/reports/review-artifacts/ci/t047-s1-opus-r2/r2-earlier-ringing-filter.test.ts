import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import {
  CALL_VIEW_HEADER, CALL_VIEW_HEADER_VALUE, Call, CallView, Friendship, RegisterResponse, ServerEvent,
  type StandardPushPayload, type VoipPushPayload,
} from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";
import { EVENT_PROTOCOL } from "./delivery.js";
import { liveKitMedia, RoomCreateNotSent, type Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// T-014 Backend A (D-112, D-114; accept-marker-design.md Part A): the call-scoped accepting-session digest, the
// session-bound accept replay and the REST-only `acceptedByThisSession` projection. A2/A3 insert a second session
// row directly because M1 has no sign-in route (D-114).

type User = RegisterResponse;
type Caught = { status: number; body: unknown; raw: string; headers: Record<string, unknown> };
const VIEW = { [CALL_VIEW_HEADER.toLowerCase()]: CALL_VIEW_HEADER_VALUE };
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const DIGEST_PATTERN = /^[0-9a-f]{64}$/;
const VIEW_KEYS = ["acceptedByThisSession", "callee", "caller", "createdAt", "friendshipId", "id", "ringExpiresAt", "state"];

describe.skipIf(skipDbTests)("T-014 accepting-session marker (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let origin: string;
  let counter = 0;
  const standard: Array<{ account: string; payload: StandardPushPayload }> = [];
  const voip: Array<{ account: string; payload: VoipPushPayload }> = [];
  const logLines: string[] = [];
  const mediaCalls: string[] = [];
  const failOpen = new Set<string>();
  const installIds = new Map<string, string>();
  const sockets = new Set<WebSocket>();
  let afterRingRead: (callId: string) => Promise<void> = async () => undefined;
  let duringRinging: () => Promise<void> = async () => undefined;
  let afterAccept: () => Promise<void> = async () => undefined;
  const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
  void [pause, () => { afterRingRead = async () => undefined; duringRinging = async () => undefined; afterAccept = async () => undefined; }];
  let media: Media;

  beforeAll(async () => {
    db = await isolatedDatabase();
    const realQuery = db.pool.query.bind(db.pool) as (...args: unknown[]) => Promise<unknown>;
    (db.pool as unknown as { query: unknown }).query = async (...args: unknown[]) => {
      const isRingRead = typeof args[0] === "string" && args[0].includes('AS "checkedAt", a.handle AS "callerHandle"');
      const answer = await realQuery(...args);
      if (isRingRead) await afterRingRead((args[1] as string[])[0]!);
      return answer;
    };
    const live = liveKitMedia(db.config);
    const counted = <K extends keyof Media>(name: K) => (...args: Parameters<Media[K]>) => {
      mediaCalls.push(String(name));
      return (live[name] as (...a: unknown[]) => unknown)(...args);
    };
    media = {
      probe: counted("probe"), rooms: counted("rooms"), participants: counted("participants"),
      remove: counted("remove"), occupied: counted("occupied"), close: counted("close"),
      async open(id, nonce) {
        mediaCalls.push("open");
        if (failOpen.has(id)) throw new RoomCreateNotSent("test provisioning outage");
        return live.open(id, nonce);
      },
    } as Media;
    app = buildApp({ ...db, media, log: (line) => logLines.push(line), push: {
      standard(account, payload) { standard.push({ account, payload }); return Promise.resolve(); },
      voip(account, payload) { voip.push({ account, payload }); return Promise.resolve(); },
    } });
    origin = `ws://127.0.0.1:${await startServer(app, 0)}`;
  }, 15_000);

  afterAll(async () => {
    for (const socket of sockets) socket.close();
    await app?.close();
    await db?.close();
  }, 15_000);

  async function request(method: HTTPMethods, url: string, user: User, payload?: object, headers: object = {},
    server = app): Promise<Caught> {
    const response = await server.inject({
      method, url, ...(payload ? { payload } : {}),
      headers: { authorization: `Bearer ${user.sessionToken}`, ...headers },
    });
    return { status: response.statusCode, raw: response.body, body: response.body ? response.json() : undefined,
      headers: response.headers };
  }

  async function user(): Promise<User> {
    const installId = randomUUID();
    const result = await app.inject({ method: "POST", url: "/v1/accounts", payload: {
      installId, handle: `marker_owl_${++counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16",
      declaredAdult: true,
    } });
    expect(result.statusCode).toBe(201);
    const registered = RegisterResponse.parse(result.json());
    installIds.set(registered.accountId, installId);
    return registered;
  }

  // A second login session of the same account (no sign-in route exists in M1: D-114).
  async function secondSession(of: User): Promise<User> {
    const sessionToken = `yr1_${randomBytes(32).toString("base64url")}`;
    await db.pool.query("INSERT INTO sessions VALUES ($1, $2, clock_timestamp() + interval '1 day')",
      [sha256(sessionToken), of.accountId]);
    return { ...of, sessionToken };
  }

  async function watch(who: User) {
    const socket = new WebSocket(`${origin}/v1/events`, [EVENT_PROTOCOL, who.sessionToken]);
    sockets.add(socket);
    const events: ServerEvent[] = [];
    socket.addEventListener("message", (event) => events.push(ServerEvent.parse(JSON.parse(String(event.data)))));
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("websocket failed")), { once: true });
    });
    return events;
  }

  async function callEnabled(a: User, b: User) {
    const friendRequest = (await request("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "new_here" })).body as { id: string };
    await request("POST", `/v1/friend-requests/${friendRequest.id}/actions`, b, { requestId: friendRequest.id, action: "accept" });
    const list = (await request("GET", "/v1/friendships", a)).body as { items: Friendship[] };
    const id = Friendship.parse(list.items.find((f) => f.friend === b.accountId)).id;
    await db.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [id]);
    for (const who of [a, b]) await request("POST", `/v1/friendships/${id}/messages`, who, { friendshipId: id, text: "hello" });
    await request("PUT", `/v1/friendships/${id}/call-consent`, a, { friendshipId: id, enabled: true });
    expect((await request("PUT", `/v1/friendships/${id}/call-consent`, b, { friendshipId: id, enabled: true })).body)
      .toMatchObject({ mutual: true });
    return id;
  }

  // A ringing call between a fresh caller and callee; the callee has two sessions (`s1` registered, `s2` inserted).
  async function ringing() {
    const [caller, s1] = [await user(), await user()];
    const s2 = await secondSession(s1);
    const friendshipId = await callEnabled(caller, s1);
    await duringRinging();
    const created = await request("POST", "/v1/calls", caller, { friendshipId });
    expect(created.status).toBe(201);
    return { caller, s1, s2, friendshipId, callId: (created.body as { id: string }).id };
  }

  const accept = (who: User, callId: string, headers: object = VIEW) =>
    request("POST", `/v1/calls/${callId}/actions`, who, { callId, action: "accept" }, headers);
  const getCall = (who: User, callId: string, headers: object = VIEW) =>
    request("GET", `/v1/calls/${callId}`, who, undefined, headers);
  const mint = (who: User, callId: string) => request("POST", `/v1/calls/${callId}/token`, who);
  const digestOf = async (callId: string) =>
    (await db.pool.query<{ d: string | null }>("SELECT accept_session_digest AS d FROM calls WHERE id = $1", [callId])).rows[0]!.d;
  const marker = (response: Caught) => (response.body as Record<string, unknown>).acceptedByThisSession;
  const hasMarker = (response: Caught) => "acceptedByThisSession" in (response.body as object);

  describe("storage", () => {
    it("adds one nullable server-only text column and constrains it to accepted calls", async () => {
      const { rows } = await db.pool.query(`SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'calls' AND column_name = 'accept_session_digest'`);
      expect(rows).toEqual([{ column_name: "accept_session_digest", data_type: "text", is_nullable: "YES", column_default: null }]);
      const { callId } = await ringing();
      expect(await digestOf(callId)).toBeNull();
      // Only an accepted call may carry a digest, even through an alternate writer.
      await expect(db.pool.query("UPDATE calls SET accept_session_digest = $2 WHERE id = $1", [callId, "a".repeat(64)]))
        .rejects.toMatchObject({ code: "23514" });
      // On an accepted call the value must still be a lowercase 64-hex digest.
      const accepted = await ringing();
      expect((await accept(accepted.s1, accepted.callId)).status).toBe(200);
      for (const invalid of ["abc", "G".repeat(64), "A".repeat(64), "a".repeat(63), "a".repeat(65), ""]) {
        await expect(db.pool.query("UPDATE calls SET accept_session_digest = $2 WHERE id = $1", [accepted.callId, invalid]))
          .rejects.toMatchObject({ code: "23514" });
      }
    });

    it("stores a call-scoped digest, not the token, the token hash or a reusable session hash, set by the accepting UPDATE", async () => {
      const first = await ringing();
      const second = await ringing();
      for (const scenario of [first, second]) expect((await accept(scenario.s1, scenario.callId)).status).toBe(200);
      const [a, b] = [await digestOf(first.callId), await digestOf(second.callId)];
      expect(a).toMatch(DIGEST_PATTERN);
      expect(b).toMatch(DIGEST_PATTERN);
      expect(a).not.toBe(sha256(first.s1.sessionToken));
      expect(a).not.toBe(sha256(sha256(first.s1.sessionToken)));
      expect(a).not.toBe(b);
      const { rows } = await db.pool.query("SELECT accepted_at FROM calls WHERE id = $1", [first.callId]);
      expect(rows[0].accepted_at).not.toBeNull();
      // The same session accepting a later call gets a different digest: it is scoped to the call.
      await request("POST", `/v1/calls/${first.callId}/actions`, first.caller, { callId: first.callId, action: "end" });
      const again = (await request("POST", "/v1/calls", first.caller, { friendshipId: first.friendshipId })).body as { id: string };
      expect((await accept(first.s1, again.id)).status).toBe(200);
      expect(await digestOf(again.id)).toMatch(DIGEST_PATTERN);
      expect(await digestOf(again.id)).not.toBe(a);
    });

    it("clears the digest on every exit from accepted, also for alternate writers", async () => {
      for (const next of ["ended", "expired", "cancelled", "declined"]) {
        const { s1, callId } = await ringing();
        expect((await accept(s1, callId)).status).toBe(200);
        expect(await digestOf(callId)).toMatch(DIGEST_PATTERN);
        await db.pool.query("UPDATE calls SET state = $2 WHERE id = $1", [callId, next]);
        expect(await digestOf(callId)).toBeNull();
      }
      for (const exit of ["end", "block", "duration"] as const) {
        const { caller, s1, callId } = await ringing();
        expect((await accept(s1, callId)).status).toBe(200);
        if (exit === "end") expect((await request("POST", `/v1/calls/${callId}/actions`, caller, { callId, action: "end" })).status).toBe(200);
        if (exit === "block") expect((await request("POST", "/v1/blocks", s1, { accountId: caller.accountId })).status).toBe(204);
        if (exit === "duration") {
          await db.pool.query("UPDATE calls SET accepted_at = clock_timestamp() - interval '3 days' WHERE id = $1", [callId]);
          expect((await getCall(caller, callId)).body).toMatchObject({ state: "ended" });
          // T-029 S3a: the GET is a projection and writes nothing; the next mutation (a repeated end) persists the deadline end.
          expect((await request("POST", `/v1/calls/${callId}/actions`, caller, { callId, action: "end" })).status).toBe(200);
        }
        expect(await digestOf(callId)).toBeNull();
      }
    });

    it("leaves no winner when the accepting UPDATE does not commit", async () => {
      const { caller, s1, friendshipId, callId } = await ringing();
      await request("PUT", `/v1/friendships/${friendshipId}/call-consent`, s1, { friendshipId, enabled: false });
      expect((await accept(s1, callId)).status).toBe(409);
      expect(await digestOf(callId)).toBeNull();
      expect((await getCall(caller, callId)).body).toMatchObject({ state: "ringing" });
    });
  });

  describe("Call-View negotiation", () => {
    it("never marks a reply unless the request sends exactly Call-View: 2", async () => {
      const { caller, s1, callId } = await ringing();
      expect((await accept(s1, callId, {})).status).toBe(200);
      for (const headers of [{}, { "call-view": "1" }, { "call-view": "true" }, { "call-view": "02" }, { "call-view": "3" },
        { "call-view": "2,2" }]) {
        for (const who of [s1, caller]) {
          const reply = await getCall(who, callId, headers);
          expect(reply.status).toBe(200);
          expect(hasMarker(reply)).toBe(false);
          expect(Call.parse(reply.body)).toMatchObject({ id: callId, state: "accepted" });
        }
        const retry = await accept(s1, callId, headers);
        expect(retry.status).toBe(200);
        expect(hasMarker(retry)).toBe(false);
        expect(Call.parse(retry.body)).toMatchObject({ id: callId });
      }
    });

    it("marks accepted replies for the requested view: true for the winner, false for the caller and a second session", async () => {
      const { caller, s1, s2, callId } = await ringing();
      const accepted = await accept(s1, callId);
      expect(CallView.parse(accepted.body)).toMatchObject({ state: "accepted", acceptedByThisSession: true });
      expect(marker(await getCall(s1, callId))).toBe(true);
      expect(marker(await getCall(s2, callId))).toBe(false);
      expect(marker(await getCall(caller, callId))).toBe(false);
      for (const reply of [await getCall(s1, callId), await getCall(s2, callId), await getCall(caller, callId)]) {
        expect(Object.keys(reply.body as object).sort()).toEqual(VIEW_KEYS);
      }
    });

    it("omits the marker in every non-accepted state and for non-participants", async () => {
      const ring = await ringing();
      for (const who of [ring.caller, ring.s1]) {
        const reply = await getCall(who, ring.callId);
        expect(CallView.parse(reply.body)).toMatchObject({ state: "ringing" });
        expect(hasMarker(reply)).toBe(false);
      }
      const outsider = await user();
      expect((await getCall(outsider, ring.callId)).status).toBe(404);
      expect((await accept(ring.s1, ring.callId)).status).toBe(200);
      expect((await getCall(outsider, ring.callId)).status).toBe(404);
      const ended = await request("POST", `/v1/calls/${ring.callId}/actions`, ring.s1, { callId: ring.callId, action: "end" }, VIEW);
      expect(ended.body).toMatchObject({ state: "ended" });
      expect(hasMarker(ended)).toBe(false);
      expect(hasMarker(await getCall(ring.s1, ring.callId))).toBe(false);
      const declined = await ringing();
      const reply = await request("POST", `/v1/calls/${declined.callId}/actions`, declined.s1,
        { callId: declined.callId, action: "decline" }, VIEW);
      expect(reply.body).toMatchObject({ state: "declined" });
      expect(hasMarker(reply)).toBe(false);
    });

    it("sends private, no-store on call creation, GET and action replies", async () => {
      const { caller, s1, friendshipId, callId } = await ringing();
      const replies = [
        await getCall(s1, callId, {}), await getCall(s1, callId), await accept(s1, callId, {}), await accept(s1, callId),
        await request("POST", `/v1/calls/${callId}/actions`, caller, { callId, action: "end" }, VIEW),
        await request("POST", "/v1/calls", caller, { friendshipId }, VIEW),
      ];
      for (const reply of replies) {
        expect(reply.headers["cache-control"]).toBe("private, no-store");
        expect(String(reply.headers.vary ?? "").toLowerCase()).toContain("call-view");
      }
    });
  });

  describe("A2 lost reply", () => {
    it("lets the accepting session re-read and learn it accepted, and a second session learn it did not", async () => {
      const { caller, s1, s2, callId } = await ringing();
      const events = await watch(caller);
      await accept(s1, callId); // the reply is dropped: the client never sees it
      expect(marker(await getCall(s1, callId))).toBe(true);
      expect(marker(await getCall(s2, callId))).toBe(false);
      expect(marker(await getCall(caller, callId))).toBe(false);
      await expect.poll(() => events.filter((event) => event.type === "call.accepted")).toHaveLength(1);
    });

    it("keeps the winner through an ambiguous 5xx, a restart and a retry", async () => {
      const { s1, s2, callId } = await ringing();
      failOpen.add(callId);
      expect((await accept(s1, callId)).status).toBe(503);
      expect(await digestOf(callId)).toMatch(DIGEST_PATTERN);
      expect(marker(await getCall(s1, callId))).toBe(true);
      expect(marker(await getCall(s2, callId))).toBe(false);
      const restarted = buildApp({ ...db, media });
      try {
        expect(marker(await request("GET", `/v1/calls/${callId}`, s1, undefined, VIEW, restarted))).toBe(true);
        expect(marker(await request("GET", `/v1/calls/${callId}`, s2, undefined, VIEW, restarted))).toBe(false);
        // Another session cannot take the call over while room preparation is retried.
        const before = mediaCalls.length;
        expect((await accept(s2, callId)).status).toBe(409);
        expect(mediaCalls.length).toBe(before);
      } finally {
        await restarted.close();
      }
      failOpen.delete(callId);
      const retried = await accept(s1, callId);
      expect(retried.status).toBe(200);
      expect(marker(retried)).toBe(true);
    });
  });

  describe("A3 retry", () => {
    it("answers a same-session retry like the first, with no second event, room or timestamp", async () => {
      const { caller, s1, callId } = await ringing();
      const events = await watch(caller);
      const first = await accept(s1, callId);
      expect(first.status).toBe(200);
      const stamp = (await db.pool.query("SELECT accepted_at, room_ready_at FROM calls WHERE id = $1", [callId])).rows[0];
      const opens = mediaCalls.filter((name) => name === "open").length;
      for (const headers of [VIEW, {}]) {
        const retry = await accept(s1, callId, headers);
        expect(retry.status).toBe(200);
        const unmarked = Object.fromEntries(Object.entries(first.body as object).filter(([key]) => key !== "acceptedByThisSession"));
        expect(retry.body).toEqual(headers === VIEW ? first.body : unmarked);
      }
      expect(mediaCalls.filter((name) => name === "open").length).toBe(opens);
      expect((await db.pool.query("SELECT accepted_at, room_ready_at FROM calls WHERE id = $1", [callId])).rows[0]).toEqual(stamp);
      await expect.poll(() => events.some((event) => event.type === "call.accepted")).toBe(true);
      expect(events.filter((event) => event.type === "call.accepted")).toHaveLength(1);
    });

    it("answers a same-session retry after the original ring deadline", async () => {
      const { s1, s2, callId } = await ringing();
      expect((await accept(s1, callId)).status).toBe(200);
      await db.pool.query(`UPDATE calls SET created_at = created_at - interval '1 hour',
        ring_expires_at = ring_expires_at - interval '1 hour' WHERE id = $1`, [callId]);
      const retry = await accept(s1, callId);
      expect(retry.status).toBe(200);
      expect(marker(retry)).toBe(true);
      expect((await accept(s2, callId)).status).toBe(409);
    });

    it("refuses a different session's accept with 409 conflict before any room work", async () => {
      const { s1, s2, callId } = await ringing();
      expect((await accept(s1, callId)).status).toBe(200);
      const before = { calls: mediaCalls.length, row: await db.pool.query("SELECT * FROM calls WHERE id = $1", [callId]) };
      for (const headers of [VIEW, {}]) {
        const refused = await accept(s2, callId, headers);
        expect(refused.status).toBe(409);
        expect(refused.body).toEqual({ error: "conflict" });
      }
      expect(mediaCalls.length).toBe(before.calls);
      expect((await db.pool.query("SELECT * FROM calls WHERE id = $1", [callId])).rows).toEqual(before.row.rows);
    });

    it("serializes simultaneous accepts from two sessions into one winner and one 409", async () => {
      const { caller, s1, s2, callId } = await ringing();
      const events = await watch(caller);
      const results = await Promise.all([accept(s1, callId), accept(s2, callId)]);
      expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
      const [winner, loser] = results[0]!.status === 200 ? [s1, s2] : [s2, s1];
      expect(marker(await getCall(winner, callId))).toBe(true);
      expect(marker(await getCall(loser, callId))).toBe(false);
      expect(await digestOf(callId)).toMatch(DIGEST_PATTERN);
      await expect.poll(() => events.some((event) => event.type === "call.accepted")).toBe(true);
      expect(events.filter((event) => event.type === "call.accepted")).toHaveLength(1);
    });

    it("never assigns a winner to an accepted call that has none, and a caller cannot accept", async () => {
      const { caller, s1, s2, callId } = await ringing();
      expect((await accept(s1, callId)).status).toBe(200);
      await db.pool.query("UPDATE calls SET accept_session_digest = NULL WHERE id = $1", [callId]);
      for (const who of [s1, s2]) {
        expect((await accept(who, callId)).status).toBe(409);
        expect(marker(await getCall(who, callId))).toBe(false);
      }
      expect(await digestOf(callId)).toBeNull();
      expect((await accept(caller, callId)).status).toBe(404);
    });

    it("lets a terminal state win over a retry and never reopens the call", async () => {
      const { s1, callId } = await ringing();
      expect((await accept(s1, callId)).status).toBe(200);
      await request("POST", `/v1/calls/${callId}/actions`, s1, { callId, action: "end" });
      expect((await accept(s1, callId)).status).toBe(409);
      expect((await getCall(s1, callId)).body).toMatchObject({ state: "ended" });
      expect(await digestOf(callId)).toBeNull();
    });
  });

  describe("rooms guard (direct token requests)", () => {
    const denied = { status: 403, body: { error: "not_accepted" } };

    it("refuses another session of the callee, before any room work, and keeps serving the winner and the caller", async () => {
      const { caller, s1, s2, callId } = await ringing();
      expect((await accept(s1, callId)).status).toBe(200);
      const before = mediaCalls.length;
      const refused = await mint(s2, callId);
      expect({ status: refused.status, body: refused.body }).toEqual(denied);
      expect(mediaCalls.length).toBe(before);
      expect((await db.pool.query("SELECT 1 FROM call_participants WHERE call_id = $1", [callId])).rowCount).toBe(0);
      expect((await mint(s1, callId)).status).toBe(200);
      expect((await mint(caller, callId)).status).toBe(200);
      const again = await mint(s2, callId);
      expect({ status: again.status, body: again.body }).toEqual(denied);
      expect((await mint(s1, callId)).status).toBe(200);
    });

    it("refuses the callee when the winner is unknown, but not the caller", async () => {
      const { caller, s1, s2, callId } = await ringing();
      expect((await accept(s1, callId)).status).toBe(200);
      await db.pool.query("UPDATE calls SET accept_session_digest = NULL WHERE id = $1", [callId]);
      for (const who of [s1, s2]) expect(await mint(who, callId)).toMatchObject(denied);
      expect((await mint(caller, callId)).status).toBe(200);
    });

    it("checks the winner on a repair retry too", async () => {
      const { s1, s2, callId } = await ringing();
      expect((await accept(s1, callId)).status).toBe(200);
      expect((await mint(s1, callId)).status).toBe(200);
      await media.close(callId, []);
      const opens = mediaCalls.filter((name) => name === "open").length;
      expect(await mint(s2, callId)).toMatchObject(denied);
      expect(mediaCalls.filter((name) => name === "open").length).toBe(opens);
      expect((await mint(s1, callId)).status).toBe(200);
      expect(mediaCalls.filter((name) => name === "open").length).toBe(opens + 1);
    });

    it("answers the loser like any other refusal and issues nothing for a call that is not accepted", async () => {
      const { s1, s2, callId } = await ringing();
      const ringingDenial = await mint(s2, callId); // ringing: unchanged behaviour
      expect(ringingDenial).toMatchObject(denied);
      expect(await mint(s1, callId)).toMatchObject(denied);
      expect((await accept(s1, callId)).status).toBe(200);
      const loser = await mint(s2, callId);
      expect(loser.raw).toBe(JSON.stringify(denied.body));
      expect(Object.keys(loser.headers).sort()).toEqual(Object.keys(ringingDenial.headers).sort());
    });
  });

  describe("A4 privacy", () => {
    it("EARLIER CALL: accepted while its push is between the read and the provider", async () => {
      let release!: () => void;
      const held = new Promise<void>((resolve) => { release = resolve; });
      let reached = false;
      let heldId: string | undefined;
      afterRingRead = async (callId) => { if (!heldId) { heldId = callId; reached = true; await held; } };
      const old = await ringing();
      await expect.poll(() => reached).toBe(true);
      expect((await accept(old.s1, old.callId)).status).toBe(200);
      expect(heldId).toBe(old.callId);
      expect(voip.some((push) => push.payload.callId === old.callId)).toBe(false);
      const letGo = async () => {
        release();
        await expect.poll(() => voip.some((push) => push.payload.callId === old.callId)).toBe(true);
        duringRinging = async () => undefined;
      };
      duringRinging = letGo;
    });

    const SIGNIFICANT = [
      [/\b(?:call|acct|fshp|evt|cp|freq|msg)_[A-Za-z0-9_-]+/g, "<id>"],
      [/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, "<time>"],
      [/marker_owl_\d+/g, "<handle>"],
    ] as const;
    const normalize = (value: unknown) => SIGNIFICANT.reduce((text, [pattern, to]) => text.replace(pattern, to), JSON.stringify(value));

    // One scripted call; only the callee session that answers differs between runs.
    async function scripted(answeringSecond: boolean) {
      voip.length = 0;
      const scenario = await ringing();
      await expect.poll(() => voip.some((push) => push.payload.kind === "call.ringing" && push.payload.callId === scenario.callId)).toBe(true);
      const winner = answeringSecond ? scenario.s2 : scenario.s1;
      const events = await watch(scenario.caller);
      standard.length = 0;
      logLines.length = 0;
      const winnerReply = await accept(winner, scenario.callId);
      await afterAccept();
      const callerGet = await getCall(scenario.caller, scenario.callId);
      const callerPlain = await getCall(scenario.caller, scenario.callId, {});
      const callerToken = await mint(scenario.caller, scenario.callId);
      const winnerToken = await mint(winner, scenario.callId);
      const loser = answeringSecond ? scenario.s1 : scenario.s2;
      const loserRefused = await accept(loser, scenario.callId);
      await expect.poll(() => events.some((event) => event.type === "call.accepted")).toBe(true);
      const claims = (reply: Caught) => {
        const payload = JSON.parse(Buffer.from((reply.body as { token: string }).token.split(".")[1]!, "base64url").toString("utf8"));
        return { ...payload, exp: undefined, nbf: undefined };
      };
      const caught = {
        callerGet, callerPlain, callerToken: claims(callerToken), winnerToken: claims(winnerToken), events,
        standard: [...standard], voip: voip.filter((push) => [scenario.caller.accountId, scenario.s1.accountId].includes(push.account)), logs: [...logLines], loserRefused: loserRefused.body,
      };
      return { scenario, winner, winnerReply, loser, caught, digest: (await digestOf(scenario.callId))! };
    }

    it("shows the caller identical replies, events, pushes, errors and LiveKit grants whichever session answered", async () => {
      const [first, second] = [await scripted(false), await scripted(true)];
      const view = (run: Awaited<ReturnType<typeof scripted>>) => ({
        callerGet: run.caught.callerGet.body, callerPlain: run.caught.callerPlain.body,
        callerCache: run.caught.callerGet.headers["cache-control"], callerToken: run.caught.callerToken,
        winnerToken: run.caught.winnerToken, events: run.caught.events, standard: run.caught.standard.filter(
          (push) => push.account === run.scenario.caller.accountId),
        voip: run.caught.voip, logs: run.caught.logs.map((line) => (JSON.parse(line) as { error?: string; route?: string; status?: number })),
        loserRefused: run.caught.loserRefused,
      });
      const strip = (run: Awaited<ReturnType<typeof scripted>>) => normalize(view(run))
        .replaceAll(run.scenario.caller.handle, "<caller>").replaceAll(run.scenario.s1.handle, "<callee>");
      // Durations are real time; drop them before the byte comparison.
      const withoutDuration = (text: string) => text.replace(/"duration":[\d.]+,?/g, "");
      expect(withoutDuration(strip(first))).toBe(withoutDuration(strip(second)));
      // The two callee REST views differ only in the bit.
      const [winnerFirst, winnerSecond] = [first.winnerReply.body as object, second.winnerReply.body as object];
      expect(normalize(winnerFirst)).toBe(normalize(winnerSecond));
      expect(marker(first.winnerReply)).toBe(true);
      expect(marker(second.winnerReply)).toBe(true);
      expect(marker(await getCall(first.loser, first.scenario.callId))).toBe(false);
      expect(marker(await getCall(second.loser, second.scenario.callId))).toBe(false);
    });

    it("keeps every identifier, hash, digest and canary out of replies, events, pushes, grants and logs", async () => {
      const run = await scripted(true);
      const { scenario, caught, digest } = run;
      const everything = JSON.stringify({
        ...caught, winnerReply: run.winnerReply.raw, callerRaw: [caught.callerGet.raw, caught.callerPlain.raw],
      });
      const secrets = [
        scenario.s1.sessionToken, scenario.s2.sessionToken, sha256(scenario.s1.sessionToken), sha256(scenario.s2.sessionToken),
        digest, installIds.get(scenario.s1.accountId)!, installIds.get(scenario.caller.accountId)!,
      ];
      for (const secret of secrets) expect(everything).not.toContain(secret);
      expect(everything.replaceAll("acceptedByThisSession", "")).not.toMatch(/session|device|install|digest|fingerprint/i);
      // Strict allowlists: a leaked extra boolean would not match any identifier.
      expect(Object.keys(caught.callerGet.body as object).sort()).toEqual(VIEW_KEYS);
      expect(Object.keys(caught.callerPlain.body as object).sort()).toEqual(VIEW_KEYS.filter((key) => key !== "acceptedByThisSession"));
      expect(Object.keys(run.winnerReply.body as object).sort()).toEqual(VIEW_KEYS);
      for (const event of caught.events) {
        if (event.type === "call.accepted") expect(Object.keys(event).sort()).toEqual(["callId", "eventId", "type", "v"]);
      }
      for (const payload of [caught.callerToken, caught.winnerToken]) {
        expect(Object.keys(payload).filter((key) => payload[key] !== undefined).sort()).toEqual(["iss", "name", "sub", "video"]);
        expect(payload.sub).toMatch(/^cp_/);
      }
      expect(caught.winnerToken.sub).not.toBe(caught.callerToken.sub);
      expect(JSON.stringify(caught.winnerToken)).not.toContain(scenario.s1.sessionToken);
    });

    it("keeps the digest and the marker out of every module except calls", () => {
      const root = fileURLToPath(new URL(".", import.meta.url));
      const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]);
      const sources = walk(root).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"));
      const forbidden = /^(?:delivery|logging|app|chat|friends|profiles|catalog|seed|http|limits)\.ts$|^(?:safety|consent)\/|^rooms\/media\.ts$/;
      for (const file of sources) {
        const name = relative(root, file);
        if (!forbidden.test(name)) continue;
        expect(readFileSync(file, "utf8"), name).not.toMatch(/accept_session_digest|acceptedByThisSession/);
      }
    });
  });
});
