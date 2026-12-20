// PR #111 Opus review reproduction for F-T-019-1561 (drop-in for projects/yaarian/services/backend/src/).
// The 7 s app-wide statement_timeout cuts a legitimate wait on a call row held by T-016 cleanRoom. R13 itself says
// cleanRoom can hold the call lock across about 5 RPCs of 2 s.
// Scenario: both friends hang up at the end of a call while LiveKit answers slowly. A's end runs cleanRoom, whose
// close() takes 8.5 s under the call row lock (4 or 5 slow RPCs, each under the 2 s RPC timeout). B's end waits on
// the call lock in lockCall.
// Base b4dc73b (no statement_timeout): PASS. B waits for the lock and gets the ended call (200).
// Head 8924e4d: FAIL. B's lock wait is cancelled at 7 s (57014) and B gets 500 {"error":"internal"} after 7007 ms.
// Run: cd projects/yaarian/services/backend && npx vitest run src/pr111-opus-cleanroom-lock-wait.test.ts
import { randomUUID } from "node:crypto";

import { Call, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const SLOW_CLOSE_MS = 8_500;

describe.skipIf(skipDbTests)("cleanRoom lock hold vs the 7 s default statement cap", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let closing: () => void = () => undefined;
  const closeEntered = new Promise<void>((resolve) => { closing = resolve; });
  let counter = 0;

  beforeAll(async () => {
    db = await isolatedDatabase();
    const media: Media = {
      probe: async () => null,
      open: async () => "RM_fixture",
      rooms: async () => [],
      participants: async () => [],
      remove: async () => undefined,
      occupied: async () => true,
      async close() {
        closing();
        await new Promise((resolve) => setTimeout(resolve, SLOW_CLOSE_MS));
      },
    };
    app = buildApp({ ...db, media });
    await app.ready();
  }, 15_000);
  afterAll(async () => { await app?.close(); await db?.close(); }, 20_000);

  const send = (method: "GET" | "POST" | "PUT", url: string, user?: RegisterResponse, payload?: object) =>
    app.inject({ method, url, ...(payload ? { payload } : {}),
      ...(user ? { headers: { authorization: `Bearer ${user.sessionToken}` } } : {}) });
  async function user() {
    const r = await send("POST", "/v1/accounts", undefined, { installId: randomUUID(), handle: `slow_moth_${++counter}`,
      clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
    expect(r.statusCode).toBe(201);
    return RegisterResponse.parse(r.json());
  }

  it("a second hang-up waiting on the call lock held by cleanRoom is not cut off at 7 s", async () => {
    const a = await user();
    const b = await user();
    const fr = await send("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "new_here" });
    const frId = fr.json<{ id: string }>().id;
    await send("POST", `/v1/friend-requests/${frId}/actions`, b, { requestId: frId, action: "accept" });
    const list = (await send("GET", "/v1/friendships", a)).json<{ items: { id: string; friend: string }[] }>();
    const id = list.items.find((f) => f.friend === b.accountId)!.id;
    await db.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [id]);
    for (const from of [a, b]) await send("POST", `/v1/friendships/${id}/messages`, from, { friendshipId: id, text: "hi" });
    for (const from of [a, b]) await send("PUT", `/v1/friendships/${id}/call-consent`, from, { friendshipId: id, enabled: true });
    const call = Call.parse((await send("POST", "/v1/calls", a, { friendshipId: id })).json());
    const act = (from: RegisterResponse, action: string) =>
      send("POST", `/v1/calls/${call.id}/actions`, from, { callId: call.id, action });
    expect((await act(b, "accept")).statusCode).toBe(200);

    const first = act(a, "end");
    await closeEntered; // A's cleanRoom now holds the call row lock inside close()
    const second = await act(b, "end");
    await first;
    expect(second.statusCode).toBe(200);
    expect(second.json()).toMatchObject({ state: "ended" });
  }, 30_000);
});
