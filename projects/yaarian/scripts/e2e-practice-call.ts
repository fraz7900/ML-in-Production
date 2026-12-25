// T-041 S6d2 (design t041-s6-design.md section 11): a practice call against the real LiveKit. Practice calls are switched
// on only in this run's own database, which withBackend creates and drops.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

import {
  Call, CallAction, ProfileCard, RegisterRequest, RegisterResponse, roomTokenResponseSchema, TalkCallView, TalkRequest,
  TalkRequestAction, TalkRequestCreate,
} from "@yaarian/shared";
import { Client } from "pg";
import { z } from "zod";

import { isolatedStorage, withBackend } from "./e2e-backend.js";
import { EventStream, HttpClient, refused, success } from "./e2e-client.js";
import { verifyLiveKitMedia } from "./e2e-media-run.js";
import { inspectToken } from "./e2e-token.js";

const roomToken = roomTokenResponseSchema({ allowLocalDev: true });
const passed = (label: string) => console.log(`PASS ${label}`);
let database: string | undefined;

async function register(base: URL, label: string, streams: EventStream[]) {
  const handle = label + randomBytes(5).toString("hex").replace(/\d/g, (digit) => "ghijklmnop".charAt(Number(digit)));
  const installId = randomUUID();
  const account = success(await new HttpClient(base).request({ method: "POST", path: "/v1/accounts",
    body: RegisterRequest.parse({ handle, installId, clientVersion: "1.0.0", declaredAdult: true,
      acceptedTermsVersion: "2026-12-16" }) }, RegisterResponse), "register");
  const http = new HttpClient(base, account.sessionToken);
  const events = http.events();
  streams.push(events);
  await events.ready();
  success(await http.request({ method: "PUT", path: "/v1/me/profile", body: { interests: [], languages: ["en"] } },
    ProfileCard), "save a profile");
  return { account, installId, http, events };
}
type Peer = Awaited<ReturnType<typeof register>>;

const ask = (from: Peer, to: Peer) => from.http.request({ method: "POST", path: "/v1/talk-requests",
  body: TalkRequestCreate.parse({ kind: "practice", language: "en", promptId: "practice_short",
    to: to.account.accountId, idempotencyKey: randomUUID() }) }, TalkRequest);

function answer<T>(who: Peer, requestId: TalkRequest["id"], action: TalkRequestAction["action"], reply: z.ZodType<T>) {
  return who.http.request({ method: "POST", path: `/v1/talk-requests/${requestId}/actions`,
    body: TalkRequestAction.parse({ requestId, action }) }, reply);
}

const token = (who: Peer, callId: TalkCallView["id"]) =>
  who.http.request({ method: "POST", path: `/v1/calls/${callId}/token` }, roomToken);

async function exercise(base: URL, admin: Client): Promise<void> {
  const streams: EventStream[] = [];
  try {
    const alice = await register(base, "alice", streams);
    const bob = await register(base, "bob", streams);
    const peers = [alice, bob];
    // No route confirms an address yet, and no route switches the kind on.
    await admin.query("UPDATE accounts SET email_confirmed_at = now()");
    refused(await ask(alice, bob), "practice_off", "ask while practice calls are off", 409);
    passed("practice calls are off until an operator switches them on");
    const on = await admin.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    assert.equal(on.rowCount, 1, "the switch for practice calls is missing");

    const request = success(await ask(alice, bob), "ask");
    assert(request.status === "pending" && request.recipient === bob.account.accountId, "wrong request");
    await bob.events.wait("talk.request.received", (event) => event.request.id === request.id);
    const call = success(await answer(bob, request.id, "accept", TalkCallView), "yes");
    assert(call.state === "accepted" && call.requestId === request.id && call.caller === alice.account.accountId &&
      call.callee === bob.account.accountId, "the yes did not make the call of this request");
    for (const peer of peers) await peer.events.wait("call.accepted", ({ callId }) => callId === call.id);
    passed("ask, then yes: one practice call, told to both");

    const accountIds = peers.map(({ account }) => account.accountId);
    const stable = peers.flatMap(({ account, installId }) =>
      [account.accountId, account.handle, account.sessionToken, installId]);
    const media = async (peer: Peer) => inspectToken(success(await token(peer, call.id), "mint a token"), call.id,
      peer.account.handle, accountIds, stable);
    await verifyLiveKitMedia(call.id, [await media(alice), await media(bob)]);
    passed("both join the room in the local LiveKit and hear each other");

    const ended = await alice.http.request({ method: "POST", path: `/v1/calls/${call.id}/actions`,
      body: CallAction.parse({ callId: call.id, action: "end" }) }, z.union([TalkCallView, Call]));
    assert.equal(success(ended, "hang up").state, "ended");
    for (const peer of peers) await peer.events.wait("call.ended", ({ callId }) => callId === call.id);
    for (const peer of peers) refused(await token(peer, call.id), "not_accepted", "token after the hang-up", 403);
    passed("hang-up ends the call, and no token is given afterwards");

    const second = success(await ask(alice, bob), "ask again");
    await bob.events.wait("talk.request.received", (event) => event.request.id === second.id);
    success(await answer(bob, second.id, "decline", TalkRequest), "not now");
    await alice.events.wait("talk.request.updated", (event) =>
      event.request.id === second.id && event.request.status === "closed" && event.request.callId === undefined);
    refused(await answer(bob, second.id, "accept", TalkCallView), "conflict", "yes after not now", 409);
    passed("ask, then not now: the asker reads closed, and there is no call");
    for (const stream of streams) stream.assertHealthy();
  } finally {
    for (const stream of streams) stream.close();
  }
}

await withBackend(async (base) => {
  assert(database, "this script needs a database of its own: it cannot run against YAARIAN_E2E_BASE_URL");
  const admin = new Client({ connectionString: isolatedStorage(database).DATABASE_URL, connectionTimeoutMillis: 2_500 });
  await admin.connect();
  try {
    await exercise(base, admin);
  } finally {
    await admin.end();
  }
}, { onDatabasePlanned: (name) => { database = name; } });
