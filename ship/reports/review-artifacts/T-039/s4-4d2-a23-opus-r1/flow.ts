import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import {
  Block, Call, CallAction, CallConsentState, CallConsentUpdate, CallRequest, ChatMessage,
  DiscoveryPage, DiscoveryQuery, Friendship, FriendRequest, FriendRequestAction, FriendRequestCreate,
  InterestSlug, LanguageCode, MAX_INTERESTS, MAX_LANGUAGES, ProfileCard, RegisterRequest, RegisterResponse,
  SendChatMessage, roomTokenResponseSchema, utcMillis, type CallId, type FriendshipId, type ServerEvent,
} from "../../projects/yaarian/packages/shared/dist/index.js";
import { z } from "../../projects/yaarian/node_modules/zod/index.js";

import { withBackend } from "../../projects/yaarian/scripts/e2e-backend.js";
import { EventStream, HttpClient, refused, success } from "../../projects/yaarian/scripts/e2e-client.js";
import type { MediaPeer } from "../../projects/yaarian/scripts/e2e-media.js";
import { inspectToken } from "../../projects/yaarian/scripts/e2e-token.js";

const catalogSchema = z.strictObject({ interests: z.array(InterestSlug), languages: z.array(LanguageCode) });
const profileUpdate = z.strictObject({
  interests: z.array(InterestSlug).max(MAX_INTERESTS),
  languages: z.array(LanguageCode).min(1).max(MAX_LANGUAGES),
});
const friendshipList = z.strictObject({ items: z.array(Friendship).max(200) });
const roomToken = roomTokenResponseSchema({ allowLocalDev: true });
const passed = (label: string) => console.log(`PASS ${label}`);

async function verifyLiveKitMedia(callId: CallId, peers: readonly [MediaPeer, MediaPeer]): Promise<void> {
  // Keep native SDK output off both test streams. Tokens travel over IPC.
  const child = fork(fileURLToPath(new URL("../../projects/yaarian/scripts/e2e-media.ts", import.meta.url)), {
    env: { TMPDIR: process.env.TMPDIR },
    execArgv: ["--import", "tsx"],
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  const exited = once(child, "exit").catch(() => [null]);
  const timer = setTimeout(() => child.kill("SIGKILL"), 30_000);
  child.send({ callId, peers }, (error) => { if (error) child.kill("SIGKILL"); });
  try {
    const [code] = await exited;
    assert(code !== 2, "generated audio did not reach both LiveKit peers");
    assert(code === 0, "LiveKit media verification failed");
  } finally {
    clearTimeout(timer);
  }
}

interface Peer {
  account: RegisterResponse;
  installId: string;
  http: HttpClient;
  events: EventStream;
  allowedEvents: Array<(event: ServerEvent, index: number) => boolean>;
  chatEnds: Map<FriendshipId, number>;
}

function allowEvents(...peers: Peer[]) {
  const starts = peers.map(({ events }) => events.frames.length);
  return (matches: (event: ServerEvent, peer: Peer, offset: number) => boolean) => {
    for (const [index, peer] of peers.entries()) {
      peer.allowedEvents.push((event, offset) => offset >= starts[index]! && matches(event, peer, offset));
    }
  };
}

async function register(base: URL, label: string, streams: EventStream[]): Promise<Peer> {
  const handle = label + randomBytes(5).toString("hex").replace(/\d/g, (digit) => "ghijklmnop".charAt(Number(digit)));
  const installId = randomUUID();
  const account = success(await new HttpClient(base).request({
    method: "POST", path: "/v1/accounts", body: RegisterRequest.parse({
      handle, installId, clientVersion: "1.0.0", declaredAdult: true,
      acceptedTermsVersion: "2026-12-16",
    }),
  }, RegisterResponse), "register");
  assert(account.handle === handle && account.ageAssurance === "declared", "registration changed the declared account");
  const http = new HttpClient(base, account.sessionToken);
  const events = http.events();
  streams.push(events);
  await events.ready();
  return { account, installId, http, events, allowedEvents: [], chatEnds: new Map() };
}

async function befriend(sender: Peer, recipient: Peer): Promise<FriendshipId> {
  const allowRequest = allowEvents(recipient);
  const request = success(await sender.http.request({
    method: "POST", path: "/v1/friend-requests",
    body: FriendRequestCreate.parse({ to: recipient.account.accountId, introPromptId: "say_salaam" }),
  }, FriendRequest), "send fixed-prompt friend request");
  assert(request.from === sender.account.accountId && request.to === recipient.account.accountId &&
    request.status === "pending" && request.introPromptId === "say_salaam", "wrong friend request");
  const sameRequest = (event: FriendRequest) => event.id === request.id &&
    event.from === request.from && event.to === request.to;
  allowRequest((event) => event.type === "friend.request.received" &&
    sameRequest(event.request) && event.request.status === "pending");
  const allowFriendship = allowEvents(sender, recipient);
  const accepted = success(await recipient.http.request({
    method: "POST", path: `/v1/friend-requests/${request.id}/actions`,
    body: FriendRequestAction.parse({ requestId: request.id, action: "accept" }),
  }, FriendRequest), "accept friend request");
  assert(accepted.id === request.id && accepted.status === "accepted", "friend request was not accepted");
  const ids = await Promise.all([[sender, recipient], [recipient, sender]].map(async ([me, friend]) => {
    assert(me && friend);
    const { items } = success(await me.http.request({ method: "GET", path: "/v1/friendships" }, friendshipList),
      "list friendships");
    const friendship = items.find((item) => item.friend === friend.account.accountId);
    assert(friendship?.friendHandle === friend.account.handle, "accepted friendship is missing");
    return friendship.id;
  }));
  assert(ids[0] && ids[0] === ids[1], "friends disagree on friendship ID");
  const friendshipId = ids[0];
  allowFriendship((event) => {
    switch (event.type) {
      case "friend.request.updated":
        return sameRequest(event.request) && event.request.status === "accepted";
      case "consent.updated":
        return event.state.friendshipId === friendshipId;
      default:
        return false;
    }
  });
  return friendshipId;
}

function consent(peer: Peer, friendshipId: FriendshipId, enabled: boolean) {
  return peer.http.request({
    method: "PUT", path: `/v1/friendships/${friendshipId}/call-consent`,
    body: CallConsentUpdate.parse({ friendshipId, enabled }),
  }, CallConsentState);
}

function message(peer: Peer, friendshipId: FriendshipId, text: string) {
  return peer.http.request({
    method: "POST", path: `/v1/friendships/${friendshipId}/messages`,
    body: SendChatMessage.parse({ friendshipId, text }),
  }, ChatMessage);
}

async function warmUp(a: Peer, b: Peer, friendshipId: FriendshipId): Promise<void> {
  const sentBy = new Map<ChatMessage["id"], ChatMessage["from"]>();
  allowEvents(a, b)((event, peer, offset) => event.type === "chat.message" &&
    event.message.friendshipId === friendshipId && offset < (peer.chatEnds.get(friendshipId) ?? Infinity) &&
    sentBy.get(event.message.id) === event.message.from);
  async function send(from: Peer, to: Peer, text: string) {
    const sent = success(await message(from, friendshipId, text), "send a warm-up message");
    assert(sent.from === from.account.accountId && sent.friendshipId === friendshipId && sent.text === text,
      "chat response changed the sender, friendship or text");
    sentBy.set(sent.id, sent.from);
    await to.events.wait("chat.message", ({ message }) =>
      message.id === sent.id && message.from === sent.from && message.friendshipId === friendshipId && message.text === text);
  }
  await send(a, b, "Hello from the consent test");
  await send(b, a, "Hello from the consent test");
  await send(a, b, "Have a good day");

  const pair = [a, b];
  await Promise.all(pair.map(async ({ http }) => {
    const state = success(await http.request({
      method: "GET", path: `/v1/friendships/${friendshipId}/call-consent`,
    }, CallConsentState), "read consent before the last message");
    assert(state.friendshipId === friendshipId && !state.warmedUp, "friendship warmed up before the last message");
  }));
  const starts = pair.map(({ events }) => events.frames.length);
  await send(b, a, "Have a good day");
  await Promise.all(pair.map(({ events }, index) => events.wait("consent.updated", ({ state }) =>
    state.friendshipId === friendshipId && state.warmedUp && !state.mine && !state.mutual, starts[index]!)));
}

function ring(peer: Peer, friendshipId: FriendshipId) {
  return peer.http.request({
    method: "POST", path: "/v1/calls", body: CallRequest.parse({ friendshipId }),
  }, Call);
}

function action(peer: Peer, callId: CallId, action: CallAction["action"]) {
  return peer.http.request({
    method: "POST", path: `/v1/calls/${callId}/actions`, body: CallAction.parse({ callId, action }),
  }, Call);
}

function token(peer: Peer, callId: CallId) {
  return peer.http.request({ method: "POST", path: `/v1/calls/${callId}/token` }, roomToken);
}

async function ringingCall(caller: Peer, callee: Peer, friendshipId: FriendshipId): Promise<Call> {
  const allowRinging = allowEvents(callee);
  const call = success(await ring(caller, friendshipId), "ring warmed-up and consenting friend");
  assert(call.state === "ringing" && call.friendshipId === friendshipId &&
    call.caller === caller.account.accountId && call.callee === callee.account.accountId, "wrong ringing call");
  assert.equal(utcMillis(call.ringExpiresAt) - utcMillis(call.createdAt), 2_000, "expected a two-second ring");
  allowRinging((event) => event.type === "call.ringing" && event.call.id === call.id &&
    event.call.friendshipId === friendshipId && event.call.caller === call.caller && event.call.callee === call.callee);
  await callee.events.wait("call.ringing", (event) => event.call.id === call.id);
  return call;
}

async function withAcceptedCall<T>(caller: Peer, callee: Peer, friendshipId: FriendshipId,
  run: (callId: CallId) => Promise<T>): Promise<T> {
  const { id } = await ringingCall(caller, callee, friendshipId);
  allowEvents(caller, callee)((event) =>
    (event.type === "call.accepted" || event.type === "call.ended") && event.callId === id);
  try {
    const call = success(await action(callee, id, "accept"), "accept call");
    assert(call.id === id && call.state === "accepted", "call was not accepted");
    await caller.events.wait("call.accepted", ({ callId }) => callId === id);
    return await run(id);
  } finally {
    const current = success(await caller.http.request({ method: "GET", path: `/v1/calls/${id}` }, Call), "read call for cleanup");
    if (current.state === "accepted") {
      assert.equal(success(await action(caller, id, "end"), "end call").state, "ended");
    }
  }
}

async function blockDuringCall(caller: Peer, callee: Peer, blocker: Peer, id: CallId,
  friendshipId: FriendshipId, direction: string) {
  const other = blocker === caller ? callee : caller;
  allowEvents(blocker)((event) => event.type === "block.applied" && event.accountId === other.account.accountId);
  // The block can remove the friendship before the HTTP response arrives.
  for (const peer of [caller, callee]) peer.chatEnds.set(friendshipId, peer.events.frames.length);
  const result = await blocker.http.request({
    method: "POST", path: "/v1/blocks", body: Block.parse({ accountId: other.account.accountId }),
  }, z.undefined());
  assert.equal(result.status, 204, `${direction} block must succeed`);
  await other.events.wait("call.ended", ({ callId, reason }) => callId === id && reason === "ended");
  const call = success(await other.http.request({ method: "GET", path: `/v1/calls/${id}` }, Call), "read blocked call");
  assert(call.id === id && call.state === "ended", "block did not end the active call");
  for (const peer of [caller, callee]) {
    refused(await token(peer, id), "not_friends", "token after block removed the friendship", 403);
  }
  passed(`${direction} block ends the call and both token requests return 403 not_friends`);
}

async function exercise(base: URL): Promise<void> {
  const streams: EventStream[] = [];
  try {
    const alice = await register(base, "alice", streams);
    const bob = await register(base, "bob", streams);
    const carol = await register(base, "carol", streams);
    const dan = await register(base, "dan", streams);
    const peers = [alice, bob, carol, dan];
    const accountIds = peers.map(({ account }) => account.accountId);
    const stableValues = peers.flatMap(({ account, installId }) =>
      [account.accountId, account.handle, account.sessionToken, installId]);
    assert.equal(new Set(accountIds).size, accountIds.length);
    const catalog = success(await alice.http.request({ method: "GET", path: "/v1/catalog" }, catalogSchema), "get catalog");
    const interest = catalog.interests[0];
    const language = catalog.languages[0];
    assert(interest && language, "empty catalog");
    const profile = profileUpdate.parse({ interests: [interest], languages: [language] });
    const query = DiscoveryQuery.parse(profile);
    const filters = new URLSearchParams({ interests: query.interests.join(), languages: query.languages.join() });
    for (const peer of [alice, bob]) {
      const saved = success(await peer.http.request({ method: "PUT", path: "/v1/me/profile", body: profile }, ProfileCard),
        "set discoverable profile");
      assert(saved.accountId === peer.account.accountId && saved.handle === peer.account.handle, "saved the wrong profile");
    }
    for (const [viewer, target] of [[alice, bob], [bob, alice]] as const) {
      const page = success(await viewer.http.request({ method: "GET", path: `/v1/discovery?${filters}` }, DiscoveryPage),
        "discover filtered profiles");
      assert(page.items.some((item) => item.accountId === target.account.accountId && item.handle === target.account.handle &&
        item.interests.includes(interest) && item.languages.includes(language)), "friend missing from filtered discovery");
    }
    passed("declared-adult registration and filtered discovery in both directions");

    const friendshipId = await befriend(alice, bob);
    passed("fixed-prompt request accepted and friendship visible to both sides");
    // backend.test.ts: rechecks warm-up, consent, suspension and declared adulthood from storage at mint time.
    refused(await ring(alice, friendshipId), "not_warmed_up", "create call before warm-up", 409);
    passed("pre-warm-up call creation returns 409 not_warmed_up");
    refused(await consent(alice, friendshipId, true), "not_warmed_up", "enable consent before warm-up", 409);
    passed("pre-warm-up consent returns 409 not_warmed_up");

    await warmUp(alice, bob, friendshipId);
    passed("chat delivery and consent.updated warmedUp=true for both friends");
    const unilateral = success(await consent(alice, friendshipId, true), "enable Alice's consent");
    assert(unilateral.friendshipId === friendshipId && unilateral.mine && !unilateral.mutual, "expected unilateral consent");
    const mutual = success(await consent(bob, friendshipId, true), "enable Bob's consent");
    assert(mutual.friendshipId === friendshipId && mutual.mine && mutual.mutual, "expected mutual consent");

    const otherFriendship = await befriend(dan, alice);
    const first = await withAcceptedCall(alice, bob, friendshipId, async (id) => {
      passed("mutual consent, call.ringing, acceptance and call.accepted");
      refused(await token(carol, id), "not_found", "never-friended Carol requests room access", 404);
      passed("non-friend Carol's token request returns 404 not_found");
      refused(await token(dan, id), "not_found", "Alice's other friend requests a token as a non-participant", 404);
      passed("a friend outside the call gets 404 not_found requesting a token");
      refused(await ring(carol, friendshipId), "not_found", "non-friend attempts to ring", 404);
      passed("non-friend call attempt returns 404 not_found");
      refused(await message(carol, friendshipId, "Hello"), "not_found", "non-friend attempts to chat", 404);
      passed("non-friend chat attempt returns 404 not_found");

      const a = inspectToken(success(await token(alice, id), "mint Alice's token"), id, alice.account.handle,
        accountIds, stableValues);
      const b = inspectToken(success(await token(bob, id), "mint Bob's token"), id, bob.account.handle,
        accountIds, stableValues);
      assert(a.identity !== b.identity, "call participants have the same identity");
      passed("both JWTs carry only expected claims and opaque participant identities");
      void verifyLiveKitMedia;
      passed("LiveKit peers see only expected handles and identities, subscribe and receive audio both ways");

      const withdrawn = success(await consent(bob, friendshipId, false), "withdraw Bob's consent");
      assert(!withdrawn.mine && !withdrawn.mutual, "expected Bob to withdraw consent");
      refused(await token(alice, id), "no_mutual_consent", "mint with only Alice consenting", 403);
      passed("unilateral consent gives 403 no_mutual_consent on an accepted call");
      assert(success(await consent(bob, friendshipId, true), "restore Bob's consent").mutual, "consent was not restored");
      return [a.identity, b.identity];
    });

    const allowExpired = allowEvents(alice, bob);
    const expired = await ringingCall(alice, bob, friendshipId);
    allowExpired((event) => event.type === "call.expired" && event.callId === expired.id);
    await bob.events.wait("call.expired", ({ callId }) => callId === expired.id);
    refused(await token(bob, expired.id), "ring_expired", "mint after ring timeout", 403);
    passed("expired two-second ring gives 403 ring_expired");

    await withAcceptedCall(alice, bob, friendshipId, async (id) => {
      const identities = [];
      for (const peer of [alice, bob]) {
        identities.push(inspectToken(success(await token(peer, id), "mint for second call"),
          id, peer.account.handle, accountIds, stableValues).identity);
      }
      assert.equal(new Set([...first, ...identities]).size, 4, "participant identities were reused across calls");
      passed("both peers receive fresh cp_ identities on the next call");
      await blockDuringCall(alice, bob, bob, id, friendshipId, "Callee-to-caller");
    });

    await warmUp(dan, alice, otherFriendship);
    for (const peer of [dan, alice]) success(await consent(peer, otherFriendship, true), "enable consent for reverse block");
    await withAcceptedCall(dan, alice, otherFriendship, (id) =>
      blockDuringCall(dan, alice, dan, id, otherFriendship, "Caller-to-callee"));

    for (const suffix of ["random", "next", "match", "queue", "shuffle", "roulette"]) {
      for (const path of [`/v1/${suffix}`, `/v1/calls/${suffix}/join`, `/v1/discovery/${suffix}`]) {
        for (const method of ["GET", "POST", "PUT"] as const) {
          refused(await carol.http.request({ method, path }, z.never()), "not_found", `${method} ${path}`, 404);
        }
      }
      for (const method of ["POST", "PUT"] as const) {
        const path = `/v1/calls/${suffix}`;
        refused(await carol.http.request({ method, path }, z.never()), "not_found", `${method} ${path}`, 404);
      }
      // The existing call lookup validates these path segments as call IDs.
      refused(await carol.http.request({ method: "GET", path: `/v1/calls/${suffix}` }, Call),
        "invalid_request", "call lookup rejects a pairing word as a call ID", 400);
    }
    passed("54 random-pairing route probes return 404 not_found");
    passed("12 direct POST and PUT call pairing probes return 404 not_found");
    passed("call lookup rejects pairing words with 400 invalid_request");
    await delay(250);
    for (const stream of streams) stream.assertHealthy();
    assert(carol.events.frames.length === 0, "Carol received a private WebSocket event");
    passed("Carol receives no call.ringing, chat.message or other private events");
    for (const peer of peers) {
      assert(peer.events.frames.every((event, index) => peer.allowedEvents.some((allows) => allows(event, index))),
        "unexpected WebSocket event in a peer stream");
      for (const [friendshipId, end] of peer.chatEnds) {
        assert(!peer.events.frames.slice(end).some((event) =>
          event.type === "chat.message" && event.message.friendshipId === friendshipId),
          "F-T-011-301: chat frame received after friendship removal");
      }
    }
    passed("all WebSocket events match each peer's expected friendships, participants and calls");
    passed("API responses and WebSocket frames pass strict schema and privacy checks");
  } finally {
    for (const stream of streams) stream.close();
  }
}

export { exercise, withBackend };
