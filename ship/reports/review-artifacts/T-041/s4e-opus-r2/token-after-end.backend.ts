/**
 * What the token route answers, and after how long, when the other person has just hung up or blocked and the room clean-up is slow.
 * The media stub stands in for LiveKit: `close` takes HOLD_MS. Real Postgres (the suite's own schema), no real LiveKit.
 */
import { randomUUID } from "node:crypto";

import { Call, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import type { Media } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const HOLD_MS = 3_000;
let db: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let counter = 0;
let closing: () => void = () => undefined;
const rooms = new Map<string, { nonce: string; sid: string }>();

beforeAll(async () => {
  db = await isolatedDatabase();
  const media = {
    probe: async (id: string) => rooms.get(id) ?? null,
    open: async (id: string, nonce: string) => { rooms.set(id, { nonce, sid: `RM_${id.slice(-8)}` }); return `RM_${id.slice(-8)}`; },
    rooms: async () => [], participants: async () => [], remove: async () => undefined, occupied: async () => true,
    async close(id: string) { closing(); await new Promise((resolve) => setTimeout(resolve, HOLD_MS)); rooms.delete(id); },
  } as unknown as Media;
  app = buildApp({ ...db, media });
  await app.ready();
}, 20_000);
afterAll(async () => { await app?.close(); await db?.close(); }, 20_000);

const send = (method: "GET" | "POST" | "PUT", url: string, user?: RegisterResponse, payload?: object) =>
  app.inject({ method, url, ...(payload ? { payload } : {}), ...(user ? { headers: { authorization: `Bearer ${user.sessionToken}` } } : {}) });

async function user(): Promise<RegisterResponse> {
  const r = await send("POST", "/v1/accounts", undefined, { installId: randomUUID(), handle: `late_moth_${++counter}`,
    clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
  return RegisterResponse.parse(r.json());
}

/** Our phone (b, the callee, or a, the caller) asks for its token right after the other person's end. */
async function run(cause: "hang-up" | "block") {
  const [a, b] = [await user(), await user()];
  const fr = (await send("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "new_here" })).json<{ id: string }>().id;
  await send("POST", `/v1/friend-requests/${fr}/actions`, b, { requestId: fr, action: "accept" });
  const id = (await send("GET", "/v1/friendships", a)).json<{ items: { id: string; friend: string }[] }>().items.find((f) => f.friend === b.accountId)!.id;
  await db.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [id]);
  for (const from of [a, b]) await send("POST", `/v1/friendships/${id}/messages`, from, { friendshipId: id, text: "hi" });
  for (const from of [a, b]) await send("PUT", `/v1/friendships/${id}/call-consent`, from, { friendshipId: id, enabled: true });
  const call = Call.parse((await send("POST", "/v1/calls", a, { friendshipId: id })).json());
  const accepted = await send("POST", `/v1/calls/${call.id}/actions`, b, { callId: call.id, action: "accept" });
  expect(accepted.statusCode).toBe(200);
  const ok = await send("POST", `/v1/calls/${call.id}/token`, b);
  expect(ok.statusCode).toBe(200); // the control: the token was available before the end
  const closeEntered = new Promise<void>((resolve) => { closing = resolve; });
  const end = cause === "hang-up" ? send("POST", `/v1/calls/${call.id}/actions`, a, { callId: call.id, action: "end" })
    : send("POST", "/v1/blocks", a, { accountId: b.accountId });
  void end.then(() => undefined);
  await closeEntered; // the end has committed; the clean-up now holds the call row
  const started = Date.now();
  const reply = await send("POST", `/v1/calls/${call.id}/token`, b);
  const waited = Date.now() - started;
  const readStarted = Date.now();
  const read = await send("GET", `/v1/calls/${call.id}`, b);
  const readMs = Date.now() - readStarted;
  await end;
  return { cause, status: reply.statusCode, body: reply.json<unknown>(), waited, read: read.json<{ state: string }>().state, readMs };
}

it("token route after a hang-up and after a block, with a clean-up of 3 s", async () => {
  const hangUp = await run("hang-up");
  const block = await run("block");
  console.log(JSON.stringify({ hangUp, block }));
  expect(block).toMatchObject({ status: 403, body: { error: "not_friends" }, read: "ended" });
  expect(block.waited).toBeLessThan(1_000);
  expect(hangUp.waited).toBeGreaterThan(2_000);
}, 40_000);
