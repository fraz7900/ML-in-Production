import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";

import { ApiClient } from "../../projects/yaarian/apps/mobile/src/api/client.ts";
import { PATHS } from "../../projects/yaarian/apps/mobile/src/api/endpoints.ts";
import { ApiError } from "../../projects/yaarian/apps/mobile/src/api/errors.ts";
import { connectEvents } from "../../projects/yaarian/apps/mobile/src/events/eventSocket.ts";
import {
  canForgetAsked, confirmedAsked, finishSendingAsked, forgetAsked, forgetFriend, isConflictAsked, isKnownFriend,
  nextAskedReadSeq, rememberConflict, rememberFriend, startSendingAsked, wasAsked,
} from "../../projects/yaarian/apps/mobile/src/viewmodel/askedRequests.ts";
import { helloChoices } from "../../projects/yaarian/apps/mobile/src/viewmodel/discovery.ts";
import { languageName } from "../../projects/yaarian/apps/mobile/src/viewmodel/displayNames.ts";
import { buildRegisterRequest } from "../../projects/yaarian/apps/mobile/src/viewmodel/register.ts";
import { onRemovalSettled, removeFriend, removalsOf } from "../../projects/yaarian/apps/mobile/src/viewmodel/unfriend.ts";
import { newOpaqueId, type ChatMessage, type Friendship, type FriendshipId } from "../../projects/yaarian/packages/shared/dist/index.js";
import { buildApp } from "../../projects/yaarian/services/backend/src/app.ts";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";

const database = "yaarian_main10_test";
assert.equal(process.env.YAARIAN_TEST_DATABASE, database);
assert.equal(process.env.YAARIAN_DB_TESTS, "1");
assert.equal(process.env.DEPLOY_ENV, "test");
assert.equal(process.env.REDIS_URL, undefined);
const adminUrl = new URL(process.env.DATABASE_URL ?? "");
assert.equal(adminUrl.protocol, "postgresql:");
assert.equal(adminUrl.host, "127.0.0.1:5433");
assert.equal(adminUrl.pathname, "/yaarian");
adminUrl.pathname = "/postgres";

async function dropDatabase() {
  const require = createRequire(new URL("../../projects/yaarian/package.json", import.meta.url));
  const { Client } = require("pg");
  const admin = new Client({ connectionString: adminUrl.href, connectionTimeoutMillis: 2500 });
  try {
    await admin.connect();
    await admin.query("DROP DATABASE IF EXISTS yaarian_main10_test");
    const result = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
    assert.equal(result.rowCount, 0);
    console.log(`Cleanup verified: ${database} is absent`);
  } finally {
    await admin.end();
  }
}

async function until(condition: () => boolean, description: string) {
  const end = Date.now() + 5000;
  while (!condition()) {
    assert(Date.now() < end, description);
    await delay(15);
  }
}

async function check() {
  const suite = await isolatedDatabase();
  const pushes: string[] = [];
  const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, push: {
    async standard(account, payload, _signal, canSend) { if (await canSend()) pushes.push(`${account}:${payload.kind}`); },
    voip(account) { pushes.push(`${account}:voip`); },
  } });
  const stopSockets: (() => void)[] = [];
  try {
    const baseUrl = await app.listen({ host: "127.0.0.1", port: 27960 });
    const socketUrl = baseUrl.replace("http:", "ws:") + "/v1/events";
    async function person(handle: string) {
      const root = new ApiClient({ baseUrl, getToken: () => null });
      const registration = buildRegisterRequest({ handle, declaredAdult: true, acceptedTerms: true }, randomUUID());
      assert(registration);
      const { accountId, sessionToken } = await root.register(registration);
      const deleteReplies: { status: number; body: string; type: string | null }[] = [];
      let loseNextDelete = false;
      const api = new ApiClient({ baseUrl, getToken: () => sessionToken, fetchImpl: async (input, init) => {
        const response = await fetch(input, init);
        if (init?.method === "DELETE" && new URL(String(input)).pathname.startsWith(PATHS.friendships + "/")) {
          deleteReplies.push({ status: response.status, body: await response.clone().text(), type: response.headers.get("content-type") });
          if (loseNextDelete) {
            loseNextDelete = false;
            assert.equal(response.status, 204);
            throw new TypeError("Lost response at the app fetch boundary");
          }
        }
        return response;
      } });
      const profile = await api.saveMyProfile({ interests: [], languages: ["en"] });
      const eventTypes: string[] = [];
      const messages: ChatMessage[] = [];
      const socketStates: string[] = [];
      let isOpen = false;
      stopSockets.push(connectEvents({ url: socketUrl, token: sessionToken,
        onEvent: (event) => {
          eventTypes.push(event.type);
          if (event.type === "chat.message") messages.push(event.message);
        }, onStatus: (status) => {
          socketStates.push(status);
          isOpen = status === "open";
        } }));
      await until(() => isOpen, "app WebSocket did not open");
      return { api, accountId, profile, eventTypes, messages, socketStates, deleteReplies, loseReply: () => { loseNextDelete = true; } };
    }

    const a = await person("main_ten_a");
    const b = await person("main_ten_b");
    const c = await person("main_ten_c");
    type Person = typeof a;
    const pair = [[a, b], [b, a]] as const;
    const notFound = (error: unknown) => error instanceof ApiError && error.status === 404 && error.code === "not_found";
    const noContent = { status: 204, body: "", type: null };

    async function makeFriends(sender: Person, recipient: Person) {
      const choice = helloChoices(sender.profile, false).find((item) => item.selection.introPromptId === "hi_connect");
      assert(choice);
      assert.equal(wasAsked(sender.api, recipient.accountId), false);
      startSendingAsked(sender.api, recipient.accountId);
      let sent = false;
      try {
        const request = await sender.api.sendFriendRequest({ to: recipient.accountId, ...choice.selection });
        sent = true;
        assert((await recipient.api.listFriendRequests()).items.some((item) => item.id === request.id && item.status === "pending"));
        await recipient.api.actOnFriendRequest({ requestId: request.id, action: "accept" });
      } finally {
        finishSendingAsked(sender.api, recipient.accountId, sent);
      }
      const [left, right] = await Promise.all(pair.map(async ([viewer, peer]) => {
        const { items } = await viewer.api.listFriends();
        assert.equal(items.length, 1);
        assert.equal(items[0].friend, peer.accountId);
        rememberFriend(viewer.api, peer.accountId, nextAskedReadSeq(viewer.api));
        return items[0];
      }));
      assert.equal(left.id, right.id);
      return left;
    }

    async function remove(by: Person, friendship: Friendship, key: object = by.api) {
      let outcome: string | undefined;
      const off = onRemovalSettled(key, (entry, state) => { if (entry.id === friendship.id) outcome = state; });
      try {
        removeFriend(key, by.api, friendship);
        await until(() => outcome !== undefined, "remove view model did not settle");
        const entry = removalsOf(key).get(friendship.id);
        assert(entry);
        return { outcome, done: entry.done, failure: entry.failure };
      } finally {
        off();
      }
    }

    async function absent(id: FriendshipId) {
      await Promise.all(pair.map(async ([viewer, peer]) => {
        assert.deepEqual((await viewer.api.listFriends()).items, []);
        await assert.rejects(viewer.api.listMessages(id), notFound);
        assert.deepEqual(await viewer.api.getProfile(peer.accountId), peer.profile);
      }));
    }

    const done = { outcome: "done", done: true, failure: null };
    async function readAfterPeerRemoved(viewer: Person, peer: Person) {
      // Use the app's cache after the same two successful reads that ProfileScreen reconciles.
      const seq = nextAskedReadSeq(viewer.api);
      const [friends, requests] = await Promise.all([viewer.api.listFriends(), viewer.api.listFriendRequests()]);
      assert(!friends.items.some((item) => item.friend === peer.accountId));
      assert(!requests.items.some((item) => item.status === "pending" && (item.from === peer.accountId || item.to === peer.accountId)));
      if (canForgetAsked(viewer.api, peer.accountId, seq)) forgetAsked(viewer.api, peer.accountId);
      forgetFriend(viewer.api, peer.accountId);
    }

    const first = await makeFriends(a, b);
    await a.api.sendMessage({ friendshipId: first.id, text: "First message from A" });
    await b.api.sendMessage({ friendshipId: first.id, text: "First message from B" });
    for (const [viewer] of pair) assert.equal((await viewer.api.listMessages(first.id)).items.length, 2);
    await until(() => b.eventTypes.filter((type) => type === "chat.message").length === 2 &&
      pushes.includes(`${b.accountId}:chat.message`), "B did not receive the positive-control chat notifications");
    const eventCount = b.eventTypes.length;
    const pushCount = pushes.filter((value) => value.startsWith(`${b.accountId}:`)).length;
    assert.deepEqual(await remove(a, first), done);
    await absent(first.id);
    await delay(500);
    assert.equal(b.eventTypes.length, eventCount);
    assert.equal(pushes.filter((value) => value.startsWith(`${b.accountId}:`)).length, pushCount);
    assert.equal(isKnownFriend(a.api, b.accountId), false);
    assert.equal(wasAsked(a.api, b.accountId), false);
    console.log("PASS a: both old chats 404, neither lists the other, both profiles readable, no event or push to B");

    async function fresh(old: Friendship, sender: Person, recipient: Person) {
      const renewed = await makeFriends(sender, recipient);
      assert.notEqual(renewed.id, old.id);
      for (const [viewer] of pair) {
        assert.deepEqual((await viewer.api.listMessages(renewed.id)).items, []);
        await assert.rejects(viewer.api.listMessages(old.id), notFound);
      }
      return renewed;
    }
    const second = await fresh(first, a, b);
    await a.api.sendMessage({ friendshipId: second.id, text: "Message in the second chat" });
    assert.deepEqual(await remove(a, second), done);
    await absent(second.id);
    const third = await fresh(second, b, a);
    const retained = await suite.pool.query("SELECT count(*)::int AS count FROM messages WHERE friendship_id = $1", [first.id]);
    assert.equal(retained.rows[0].count, 2);
    console.log("PASS b: both request directions worked; both new chats empty, old chats refused, old rows retained");

    const sentBefore = a.deleteReplies.length;
    removeFriend(a.api, a.api, second);
    assert.equal(a.deleteReplies.length, sentBefore);
    assert.equal(removalsOf(a.api).get(second.id)?.done, true);
    assert.deepEqual(await remove(a, second, {}), done);
    assert.deepEqual(a.deleteReplies.at(-1), noContent);
    const missing = { ...second, id: newOpaqueId("fshp") };
    assert.deepEqual(await remove(a, missing, {}), done);
    assert.deepEqual(a.deleteReplies.at(-1), noContent);
    console.log("PASS c: same-session duplicate stayed done, wire retry and missing id both returned 204");

    const beforeForeign = await Promise.all(pair.map(([viewer]) => viewer.api.listFriends()));
    assert.deepEqual(await remove(c, third, {}), done);
    assert.deepEqual(await remove(c, missing, {}), done);
    assert.deepEqual(c.deleteReplies, [noContent, noContent]);
    assert.deepEqual(await Promise.all(pair.map(([viewer]) => viewer.api.listFriends())), beforeForeign);
    console.log("PASS d: C's DELETE had the same 204, empty body and content type for foreign and missing ids; A/B unchanged");

    a.loseReply();
    assert.deepEqual(await remove(a, third), {
      outcome: "unknown", done: false, failure: `We don't know if ${third.friendHandle} was removed. Please try again.`,
    });
    assert.deepEqual(a.deleteReplies.at(-1), noContent);
    await absent(third.id);
    assert.deepEqual(await remove(a, third), done);
    assert.deepEqual(a.deleteReplies.at(-1), noContent);
    await readAfterPeerRemoved(b, a);
    console.log("PASS e: fetch dropped a real 204, app said unknown, retry settled done");

    let accepted = 0;
    let refused = 0;
    for (let i = 0; i < 10; i++) {
      const [sender, recipient] = pair[i % 2];
      const old = await makeFriends(sender, recipient);
      const [, status] = await Promise.all([
        remove(a, old),
        b.api.sendMessage({ friendshipId: old.id, text: `Concurrent message ${i + 1}` }).then(() => 200, (error: unknown) => {
          if (notFound(error)) return 404;
          throw error;
        }),
      ]);
      assert.deepEqual(removalsOf(a.api).get(old.id)?.failure, null);
      assert.equal(removalsOf(a.api).get(old.id)?.done, true);
      assert.deepEqual(a.deleteReplies.at(-1), noContent);
      await absent(old.id);
      if (status === 200) accepted++;
      else refused++;
      await readAfterPeerRemoved(b, a);
    }
    console.log(`PASS f: 10 races, ${accepted} sends won, ${refused} sends refused, no 500, both sides agreed`);

    for (const [viewer] of pair) {
      await assert.rejects(viewer.api.sendMessage({ friendshipId: third.id, text: "Should be refused" }), notFound);
      await assert.rejects(viewer.api.setCallConsent({ friendshipId: third.id, enabled: true }), notFound);
    }
    console.log("PASS g: both accounts' send and enable-call-consent requests returned 404");

    const hello = helloChoices(a.profile, false).find((item) => item.selection.introPromptId === "hi_connect");
    assert(hello);
    const incoming = await b.api.sendFriendRequest({ to: a.accountId, ...hello.selection });
    assert((await a.api.listFriendRequests()).items.some((item) =>
      item.id === incoming.id && item.from === b.accountId && item.status === "pending"));
    startSendingAsked(a.api, b.accountId);
    await assert.rejects(
      a.api.sendFriendRequest({ to: b.accountId, ...hello.selection }),
      (error: unknown) => error instanceof ApiError && error.status === 409 && error.code === "conflict",
    );
    // ProfileScreen keeps duplicate sends suppressed and uses the conflict flag to distinguish what is known.
    finishSendingAsked(a.api, b.accountId, true);
    rememberConflict(a.api, b.accountId);
    assert(wasAsked(a.api, b.accountId));
    assert(isConflictAsked(a.api, b.accountId));
    assert(!(confirmedAsked(a.api, b.accountId) && !isConflictAsked(a.api, b.accountId)));
    assert(!(await a.api.listFriendRequests()).items.some((item) =>
      item.from === a.accountId && item.to === b.accountId && item.status === "pending"));

    await b.api.actOnFriendRequest({ requestId: incoming.id, action: "cancel" });
    startSendingAsked(a.api, b.accountId);
    const outgoing = await a.api.sendFriendRequest({ to: b.accountId, ...hello.selection });
    finishSendingAsked(a.api, b.accountId, true);
    assert(confirmedAsked(a.api, b.accountId));
    assert(!isConflictAsked(a.api, b.accountId));
    assert((await b.api.listFriendRequests()).items.some((item) =>
      item.id === outgoing.id && item.from === a.accountId && item.status === "pending"));
    console.log("PASS h: incoming pending request caused a real 409 and conflict memory; real outgoing success kept sent memory");

    await b.api.actOnFriendRequest({ requestId: outgoing.id, action: "accept" });
    const { items } = await a.api.listFriends();
    assert.equal(items.length, 1);
    const returnedFriend = items[0];
    assert.equal(returnedFriend.friend, b.accountId);
    a.loseReply();
    const deletesBefore = a.deleteReplies.length;
    const lost = await remove(a, returnedFriend);
    assert.equal(lost.outcome, "unknown");
    assert.equal(lost.done, false);
    assert.equal(a.deleteReplies.length, deletesBefore + 1);
    assert.deepEqual(a.deleteReplies.at(-1), noContent);
    assert.deepEqual((await a.api.listFriends()).items, []);
    assert.deepEqual(await remove(a, returnedFriend), done);
    assert.equal(a.deleteReplies.length, deletesBefore + 2);
    assert.deepEqual(a.deleteReplies.at(-1), noContent);
    console.log("PASS i: after withholding a real 204, the app client listed no friendship before retry, then retry settled done");

    assert((await a.api.getCatalog()).languages.includes("zh"));
    const mandarin = await c.api.saveMyProfile({ interests: c.profile.interests, languages: ["en", "zh"] });
    assert.deepEqual(mandarin.languages, ["en", "zh"]);
    assert.deepEqual((await a.api.getProfile(c.accountId)).languages, mandarin.languages);
    const found = await a.api.discover({ languages: ["zh"] });
    assert.deepEqual(found.items.map((item) => item.accountId), [c.accountId]);
    assert.deepEqual(found.items[0]?.languages, mandarin.languages);
    assert.equal(languageName("zh"), "Chinese (Mandarin)");
    const invalidLanguage = (error: unknown) => error instanceof ApiError && error.status === 400 && error.code === "invalid_request";
    await assert.rejects(c.api.saveMyProfile({ interests: [], languages: ["zz"] }), invalidLanguage);
    await assert.rejects(a.api.discover({ languages: ["zz"] }), invalidLanguage);
    assert.deepEqual(await a.api.getProfile(c.accountId), mandarin);
    console.log("PASS j: zh saved, visible on the profile card and discoverable, labelled Chinese (Mandarin); zz refused for save and discovery");

    await readAfterPeerRemoved(b, a);
    const live = await makeFriends(b, a);
    const sent: ChatMessage[] = [];
    for (let batch = 0; batch < 10; batch++) {
      const simultaneous = pair.flatMap(([sender], side) => [1, 2].map(async (position) => {
        const text = `Live message ${batch * 2 + position} from ${side === 0 ? "A" : "B"}`;
        const message = await sender.api.sendMessage({ friendshipId: live.id, text });
        assert.equal(message.from, sender.accountId);
        assert.equal(message.text, text);
        return message;
      }));
      sent.push(...await Promise.all(simultaneous));
    }
    const expected = new Map(sent.map((message) => [message.id, message]));
    assert.equal(expected.size, 40);
    const received = (viewer: Person) => viewer.messages.filter((message) => message.friendshipId === live.id);
    await until(() => pair.every(([viewer]) => received(viewer).length >= expected.size), "both app WebSockets did not receive all chat messages");
    const [left, right] = await Promise.all(pair.map(([viewer]) => viewer.api.listMessages(live.id)));
    assert.deepEqual(left, right);
    await delay(500);
    for (const messages of [left.items, received(a), received(b)]) {
      assert.equal(messages.length, expected.size);
      assert.deepEqual(new Map(messages.map((message) => [message.id, message])), expected);
    }
    for (const [viewer] of pair) assert.deepEqual(viewer.socketStates, ["connecting", "open"]);
    console.log("PASS k: 20 sends each way in ten batches of four; both original sockets got all 40 exactly once, both REST histories matched");
  } finally {
    stopSockets.forEach((stop) => stop());
    try { await app.close(); } finally { await suite.close(); }
  }
}

try {
  if (process.argv[2] !== "--cleanup-only") await check();
} catch (error) {
  // Assertion output can include server data. Print only the status/code and source location.
  const issue = error as Error & { code?: string };
  const source = issue.stack?.split("\n").find((line) => /^\s+at /.test(line));
  console.error("Integration failed", issue.name, issue.code, error instanceof ApiError ? error.status : "", source);
  process.exitCode = 1;
} finally {
  try { await dropDatabase(); } catch (error) {
    console.error("Database cleanup failed", (error as { code?: string }).code);
    process.exitCode = 1;
  }
}
