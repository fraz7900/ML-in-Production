import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import {
  Block, Call, CallAction, CallConsentState, CallConsentUpdate, CallRequest, ChatMessage, DiscoveryPage,
  DiscoveryQuery, FriendRequest, FriendRequestAction, FriendRequestCreate, Friendship, InterestSlug,
  LanguageCode, MAX_INTERESTS, MAX_LANGUAGES, ProfileCard, RegisterRequest, RegisterResponse,
  SendChatMessage, roomTokenResponseSchema, utcMillis,
} from "@yaarian/shared";
import { z } from "zod";

import { withBackend } from "./e2e-backend.js";
import { EventStream, HttpClient, refused, success } from "./e2e-client.js";
import { MediaVerificationPending, verifyLiveKitMedia } from "./e2e-media.js";
import { inspectToken } from "./e2e-token.js";

const tokenResponse = roomTokenResponseSchema({ allowLocalDev: true });
const catalogResponse = z.strictObject({
  interests: z.array(InterestSlug),
  languages: z.array(LanguageCode),
});
const profileUpdate = z.strictObject({
  interests: z.array(InterestSlug).max(MAX_INTERESTS),
  languages: z.array(LanguageCode).min(1).max(MAX_LANGUAGES),
});
const friendshipsResponse = z.strictObject({ items: z.array(Friendship).max(200) });
const ringWindowMs = 2_000;
const deliveryWindowMs = 250;
const interests = ["cricket"];
const languages = ["ur"];

interface Client {
  account: RegisterResponse;
  http: HttpClient;
  events: EventStream;
}

type Pair = readonly [Client, Client];

async function register(base: URL, name: string, sockets: EventStream[]): Promise<Client> {
  const suffix = randomBytes(5).toString("hex").replace(/[0-9a-f]/g, (digit) =>
    String.fromCharCode(97 + Number.parseInt(digit, 16)));
  const handle = `${name}_${suffix}`;
  const registration = await new HttpClient(base).request({
    method: "POST",
    path: "/v1/accounts",
    body: RegisterRequest.parse({
      installId: randomUUID(),
      clientVersion: "1.0.0",
      handle,
      declaredAdult: true,
      acceptedTermsVersion: "2026-12-16",
    }),
  }, RegisterResponse);
  if (registration.status === 404) throw new Error("backend not available: /v1/accounts is missing");
  const account = success(registration, "registration");
  assert(account.handle === handle && account.ageAssurance === "declared", "unexpected registered profile");
  const http = new HttpClient(base, account.sessionToken);
  const profile = success(await http.request({
    method: "PUT",
    path: "/v1/me/profile",
    body: profileUpdate.parse({ interests, languages }),
  }, ProfileCard), "profile setup");
  assert(profile.accountId === account.accountId && profile.handle === handle, "profile setup changed the account");
  const events = http.events();
  sockets.push(events);
  await events.ready();
  return { account, http, events };
}

async function discover(viewer: Client, target: Client): Promise<void> {
  const visited = new Set<string>();
  let cursor: string | undefined;
  do {
    const query = DiscoveryQuery.parse({ interests, languages, cursor });
    const search = new URLSearchParams({ limit: String(query.limit) });
    query.interests.forEach((interest) => search.append("interests", interest));
    query.languages.forEach((language) => search.append("languages", language));
    if (query.cursor) search.set("cursor", query.cursor);
    const page = success(await viewer.http.request({
      method: "GET", path: `/v1/discovery?${search}`,
    }, DiscoveryPage), "filtered discovery");
    for (const item of page.items) {
      assert(item.accountId !== viewer.account.accountId, "discovery returned self");
      assert(item.interests.includes(interests[0]!) && item.languages.includes(languages[0]!),
        "discovery returned an account outside the filters");
    }
    const found = page.items.find((item) => item.accountId === target.account.accountId);
    if (found) {
      assert(found.handle === target.account.handle, "discovery returned an unexpected handle");
      return;
    }
    cursor = page.nextCursor ?? undefined;
    if (cursor) {
      assert(!visited.has(cursor) && visited.size < 100, "discovery did not make bounded pagination progress");
      visited.add(cursor);
    }
  } while (cursor);
  throw new Error("filtered discovery did not return the test friend");
}

async function befriend([alice, bob]: Pair): Promise<string> {
  await discover(alice, bob);
  await discover(bob, alice);
  const request = success(await alice.http.request({
    method: "POST",
    path: "/v1/friend-requests",
    body: FriendRequestCreate.parse({ to: bob.account.accountId, introPromptId: "hi_connect" }),
  }, FriendRequest), "send fixed friend request");
  assert(request.from === alice.account.accountId && request.to === bob.account.accountId
    && request.status === "pending" && request.introPromptId === "hi_connect", "unexpected friend request");

  await bob.events.wait("friend.request.received", (event) => event.request.id === request.id);
  const accepted = success(await bob.http.request({
    method: "POST",
    path: `/v1/friend-requests/${request.id}/actions`,
    body: FriendRequestAction.parse({ requestId: request.id, action: "accept" }),
  }, FriendRequest), "accept friend request");
  assert(accepted.id === request.id && accepted.status === "accepted", "friend request did not become accepted");
  await Promise.all([alice, bob].map(({ events }) => events.wait("friend.request.updated",
    (event) => event.request.id === request.id && event.request.status === "accepted")));
  const friends = success(await bob.http.request({
    method: "GET", path: "/v1/friendships",
  }, friendshipsResponse), "list friendships after acceptance");
  const friendship = friends.items.find((friend) => friend.friend === alice.account.accountId);
  assert(friendship?.friendHandle === alice.account.handle, "accepted friendship is missing from the list");
  return friendship.id;
}

function consent(client: Client, friendshipId: string, enabled: boolean) {
  return client.http.request({
    method: "PUT",
    path: `/v1/friendships/${friendshipId}/call-consent`,
    body: CallConsentUpdate.parse({ friendshipId, enabled }),
  }, CallConsentState);
}

async function setConsent(client: Client, friendshipId: string, enabled: boolean, mutual: boolean): Promise<void> {
  const from = client.events.frames.length;
  const state = success(await consent(client, friendshipId, enabled), "update call consent");
  assert(state.friendshipId === friendshipId && state.warmedUp && state.mine === enabled && state.mutual === mutual,
    "unexpected call consent projection");
  await client.events.wait("consent.updated", (event) => event.state.friendshipId === friendshipId
    && event.state.warmedUp && event.state.mine === enabled && event.state.mutual === mutual, from);
}

function startCall(client: Client, friendshipId: string) {
  return client.http.request({
    method: "POST", path: "/v1/calls", body: CallRequest.parse({ friendshipId }),
  }, Call);
}

async function sendChat(from: Client, to: Client, friendshipId: string, text: string): Promise<void> {
  const message = success(await from.http.request({
    method: "POST",
    path: `/v1/friendships/${friendshipId}/messages`,
    body: SendChatMessage.parse({ friendshipId, text }),
  }, ChatMessage), "send chat");
  assert(message.from === from.account.accountId && message.friendshipId === friendshipId && message.text === text,
    "unexpected sent message");
  await to.events.wait("chat.message", (event) => event.message.id === message.id
    && event.message.friendshipId === friendshipId && event.message.from === from.account.accountId
    && event.message.text === text);
}

async function warmUp(pair: Pair, friendshipId: string): Promise<void> {
  const [alice, bob] = pair;
  await sendChat(alice, bob, friendshipId, "Have you tried the new board game?");
  await sendChat(bob, alice, friendshipId, "We played it last weekend.");
  await sendChat(alice, bob, friendshipId, "I liked the river map.");
  refused(await consent(alice, friendshipId, true), "not_warmed_up", "warm-up with only one reply", 409);
  await sendChat(bob, alice, friendshipId, "That was my favourite map too.");
  await Promise.all(pair.map(({ events }) => events.wait("consent.updated", (event) =>
    event.state.friendshipId === friendshipId && event.state.warmedUp && !event.state.mine && !event.state.mutual)));
}

async function enableCalls(pair: Pair, friendshipId: string): Promise<void> {
  const [alice, bob] = pair;
  const aliceFrom = alice.events.frames.length;
  await setConsent(alice, friendshipId, true, false);
  await setConsent(bob, friendshipId, true, true);
  await alice.events.wait("consent.updated", (event) => event.state.friendshipId === friendshipId
    && event.state.warmedUp && event.state.mine && event.state.mutual, aliceFrom);
}

async function ring([alice, bob]: Pair, friendshipId: string): Promise<Call> {
  const call = success(await startCall(alice, friendshipId), "ring friend");
  assert(call.state === "ringing" && call.friendshipId === friendshipId
    && call.caller === alice.account.accountId && call.callee === bob.account.accountId, "unexpected ringing call");
  assert.equal(utcMillis(call.ringExpiresAt) - utcMillis(call.createdAt), ringWindowMs, "test ring window");
  await bob.events.wait("call.ringing", (event) => event.call.id === call.id
    && event.call.callee === bob.account.accountId && event.call.caller === alice.account.accountId
    && event.call.friendshipId === friendshipId && event.call.ringExpiresAt === call.ringExpiresAt);
  return call;
}

function act(client: Client, callId: string, action: CallAction["action"]) {
  return client.http.request({
    method: "POST", path: `/v1/calls/${callId}/actions`, body: CallAction.parse({ callId, action }),
  }, Call);
}

async function accept(pair: Pair, call: Call): Promise<void> {
  const updated = success(await act(pair[1], call.id, "accept"), "accept call");
  assert(updated.id === call.id && updated.state === "accepted", "call was not accepted");
  await Promise.all(pair.map(({ events }) => events.wait("call.accepted", (event) => event.callId === call.id)));
}

function token(client: Client, callId: string) {
  return client.http.request({ method: "POST", path: `/v1/calls/${callId}/token` }, tokenResponse);
}

async function tokens(pair: Pair, callId: string, accountIds: readonly string[]) {
  const [alice, bob] = pair;
  const [first, second] = await Promise.all([token(alice, callId), token(bob, callId)]);
  const aliceAccess = success(first, "caller token");
  const bobAccess = success(second, "callee token");
  assert(aliceAccess.serverUrl === bobAccess.serverUrl, "call participants received different LiveKit origins");
  if (process.env.YAARIAN_E2E_BASE_URL === undefined) {
    assert(aliceAccess.serverUrl === "ws://localhost:7880", "unexpected local LiveKit origin");
  }
  const caller = inspectToken(aliceAccess, callId, alice.account.handle, accountIds);
  const callee = inspectToken(bobAccess, callId, bob.account.handle, accountIds);
  assert(caller.identity !== callee.identity, "call participants share an identity");
  return [caller, callee] as const;
}

async function blockActiveCall(blocker: Client, blocked: Client, callId: string): Promise<void> {
  const result = await blocker.http.request({
    method: "POST", path: "/v1/blocks", body: Block.parse({ accountId: blocked.account.accountId }),
  }, z.undefined());
  success(result, "block a call participant");
  assert.equal(result.status, 204, "block response status");
  await blocker.events.wait("block.applied", (event) => event.accountId === blocked.account.accountId);
  await Promise.all([blocker, blocked].map(({ events }) =>
    events.wait("call.ended", (event) => event.callId === callId && event.reason === "ended")));
  const ended = success(await blocker.http.request({ method: "GET", path: `/v1/calls/${callId}` }, Call),
    "read blocked call");
  assert(ended.id === callId && ended.state === "ended", "block left the call active");
  // A block removes the friendship. The shared eligibility rule gives not_friends precedence.
  refused(await token(blocker, callId), "not_friends", "blocker token after friendship removal");
  refused(await token(blocked, callId), "not_friends", "blocked participant token after friendship removal");
  assert(!blocked.events.frames.some((event) => event.type === "block.applied"), "block disclosed to blocked participant");
}

async function checkPairingRoutes(carol: Client): Promise<void> {
  for (const action of ["random", "next", "match", "queue", "shuffle", "roulette"]) {
    // /v1/calls/:callId already handles GET for arbitrary path segments.
    for (const prefix of ["/v1", "/v1/discovery", "/v1/matchmaking"]) {
      for (const method of ["GET", "POST"] as const) {
        const path = `${prefix}/${action}`;
        refused(await carol.http.request({ method, path }, z.never()), "not_found", `${method} ${path}`, 404);
      }
    }
  }
}

async function run(base: URL): Promise<void> {
  const sockets: EventStream[] = [];
  try {
    const catalogResult = await new HttpClient(base).request({ method: "GET", path: "/v1/catalog" }, catalogResponse);
    if (catalogResult.status === 404) throw new Error("backend not available: /v1/catalog is missing");
    const catalog = success(catalogResult, "load public catalog");
    assert(interests.every((interest) => catalog.interests.includes(interest))
      && languages.every((language) => catalog.languages.includes(language)), "catalog is missing test profile values");
    const carol = await register(base, "teabird", sockets);
    const alice = await register(base, "chaiowl", sockets);
    const bob = await register(base, "booklynx", sockets);
    const pair = [alice, bob] as const;
    const friendshipId = await befriend(pair);

    refused(await consent(alice, friendshipId, true), "not_warmed_up", "consent before warm-up", 409);
    // The API cannot create a call ID before warm-up. Endpoint tests with seeded state belong to T-009.
    refused(await startCall(alice, friendshipId), "not_warmed_up", "ring before warm-up");
    await warmUp(pair, friendshipId);
    await enableCalls(pair, friendshipId);

    const first = await ring(pair, friendshipId);
    await accept(pair, first);
    const accountIds = [alice, bob, carol].map(({ account }) => account.accountId);
    const mediaPeers = await tokens(pair, first.id, accountIds);
    refused(await token(carol, first.id), "not_participant", "non-participant token");

    let pendingMedia: MediaVerificationPending | undefined;
    try {
      await verifyLiveKitMedia(mediaPeers);
    } catch (error) {
      if (!(error instanceof MediaVerificationPending)) throw error;
      pendingMedia = error;
    }

    await setConsent(bob, friendshipId, false, false);
    refused(await token(alice, first.id), "no_mutual_consent", "token with one-sided consent");
    const ended = success(await act(alice, first.id, "end"), "end first call");
    assert(ended.id === first.id && ended.state === "ended", "first call remained active");
    await setConsent(bob, friendshipId, true, true);

    const unanswered = await ring(pair, friendshipId);
    // Wait the configured ring duration after receipt to avoid depending on clock sync with a remote backend.
    await delay(ringWindowMs + 50);
    refused(await token(alice, unanswered.id), "ring_expired", "token after ring expiry");

    const second = await ring(pair, friendshipId);
    await accept(pair, second);
    const nextPeers = await tokens(pair, second.id, accountIds);
    assert(new Set([...mediaPeers, ...nextPeers].map(({ identity }) => identity)).size === 4,
      "a participant identity was reused across calls");
    await blockActiveCall(bob, alice, second.id);

    const caller = await register(base, "paperkite", sockets);
    const callee = await register(base, "drumfinch", sockets);
    const secondPair = [caller, callee] as const;
    const secondFriendship = await befriend(secondPair);
    await warmUp(secondPair, secondFriendship);
    await enableCalls(secondPair, secondFriendship);
    const third = await ring(secondPair, secondFriendship);
    await accept(secondPair, third);
    await blockActiveCall(caller, callee, third.id);

    await checkPairingRoutes(carol);
    await delay(deliveryWindowMs);
    sockets.forEach((socket) => socket.assertHealthy());
    assert(!carol.events.frames.some((event) => event.type === "call.ringing" || event.type === "chat.message"),
      "a stranger received a call or chat event");
    console.log("Consent ladder, token privacy, and reachable HTTP and signaling assertions passed.");
    if (pendingMedia) throw pendingMedia;
  } finally {
    sockets.forEach((socket) => socket.close());
  }
}

try {
  await withBackend(run);
} catch (error) {
  // Never print response payloads, JWTs, or exception stacks.
  console.error(error instanceof Error ? error.message : "unexpected e2e failure");
  process.exitCode = 1;
}
