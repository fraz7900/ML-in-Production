// What others hear, read and are answered after a block and after each way in which a person can be gone by deleting.
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lift, suspend } from "@src/staff/decide.js";
import type { Person } from "@src/test-call-ends.js";

import { delay, kit, RULES, type Kit } from "./kit.js";

type Way = "block" | "delete" | "suspended, delete" | "suspended, delete, lift";
const WAYS: Way[] = ["block", "delete", "suspended, delete", "suspended, delete, lift"];

describe("others", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit({ poolMax: 8 }); });
  afterAll(async () => { await k?.close(); });

  const remove = async (gone: Person) => expect((await k.people.send("DELETE", "/v1/account", gone)).statusCode).toBe(200);
  const act = async (way: Way, gone: Person, viewer: Person) => {
    if (way === "block") { expect((await k.people.block(gone, viewer)).statusCode).toBe(204); return; }
    if (way === "delete") { await remove(gone); return; }
    expect((await suspend(k.services, "s1", gone.accountId, RULES)).answer).toBe("done");
    await delay(300);
    await remove(gone);
    if (way === "suspended, delete, lift") expect((await lift(k.services, "s1", gone.accountId)).answer).toBe("done");
  };

  async function one(relation: string, way: Way) {
    const [viewer, gone] = await k.two();
    let friendshipId = "fshp_AAAAAAAAAAAAAAAAAAAAAAAA";
    let messageId: string | undefined;
    if (relation.startsWith("friend")) {
      friendshipId = await k.people.enabled(viewer, gone);
      const sent = await k.people.send("POST", `/v1/friendships/${friendshipId}/messages`, gone, { friendshipId, text: "rude" });
      messageId = sent.json<{ id: string }>().id;
    }
    if (relation === "asked friend") await k.people.askFriend(viewer, gone);
    if (relation === "was asked friend") await k.people.askFriend(gone, viewer);
    if (relation === "asked practice" || relation === "friend who asked practice") expect((await k.askPractice(viewer, gone)).statusCode).toBeLessThan(300);
    if (relation === "was asked practice") expect((await k.askPractice(gone, viewer)).statusCode).toBeLessThan(300);
    const profile = await k.get(viewer, gone, `/v1/profiles/${gone.accountId}`);
    const ear = await k.listen(viewer, gone);
    await delay(400);
    ear.told.length = 0;
    const began = Date.now();
    await act(way, gone, viewer);
    await delay(3_500);
    const all = [...ear.told, ...k.pushedTo(viewer, gone, began)].sort((a, b) => a.at - b.at);
    const say = async (method: "POST" | "PUT", url: string, body: object) => {
      const started = performance.now();
      const reply = await k.people.send(method, url, viewer, body);
      took.push(performance.now() - started);
      return `${method} ${reply.statusCode} ${k.bare(reply.body, viewer, gone)}`;
    };
    const took: number[] = [];
    const reports = async () => (await k.sql("SELECT context, category, evidence_text FROM reports WHERE target = $1 ORDER BY context", [gone.accountId]));
    const answers = {
      profile: await k.get(viewer, gone, `/v1/profiles/${gone.accountId}`),
      found: (await k.get(viewer, gone, "/v1/discovery?limit=50")).includes("OTHER"),
      friends: await k.get(viewer, gone, "/v1/friendships"),
      friendRequests: await k.get(viewer, gone, "/v1/friend-requests"),
      talkRequests: await k.get(viewer, gone, "/v1/talk-requests"),
      messages: await k.get(viewer, gone, `/v1/friendships/${friendshipId}/messages`),
      consentRead: await k.get(viewer, gone, `/v1/friendships/${friendshipId}/call-consent`),
      write: await say("POST", `/v1/friendships/${friendshipId}/messages`, { friendshipId, text: "hello" }),
      consent: await say("PUT", `/v1/friendships/${friendshipId}/call-consent`, { friendshipId, enabled: false }),
      ring: await say("POST", "/v1/calls", { friendshipId }),
      askPractice: await say("POST", "/v1/talk-requests", { kind: "practice", language: "en", promptId: "practice_short", to: gone.accountId, idempotencyKey: randomUUID() }),
      askFriend: await say("POST", "/v1/friend-requests", { to: gone.accountId, introPromptId: "new_here" }),
      report: await say("POST", "/v1/reports", { targetAccountId: gone.accountId, context: "profile", category: "other" }),
      reportMessage: messageId ? await say("POST", "/v1/reports", { targetAccountId: gone.accountId, context: "chat", category: "harassment", messageId }) : "",
      reports: await reports(),
      block: await say("POST", "/v1/blocks", { accountId: gone.accountId }),
      blockAgain: await say("POST", "/v1/blocks", { accountId: gone.accountId }),
    };
    ear.socket.terminate();
    return { profile, times: all.map((x) => x.at - began), heard: all.map((x) => x.what.replace(/fshp_[\w-]+/g, "fshp")), answers };
  }

  it.each(["friend", "friend who asked practice", "asked friend", "was asked friend", "asked practice", "was asked practice", "stranger"])(
    "see the same: %s", async (relation) => {
      const got = await Promise.all(WAYS.map((way) => one(relation, way)));
      const block = got[0]!;
      process.stderr.write(`OTHERS ${relation} ${JSON.stringify({ block, times: got.map((x) => x.times) })}\n`);
      expect(block.profile.startsWith("200")).toBe(true);
      WAYS.slice(1).forEach((way, i) => {
        expect.soft(got[i + 1]!.heard, `${way}: events`).toEqual(block.heard);
        expect.soft(got[i + 1]!.answers, `${way}: answers`).toEqual(block.answers);
      });
    });

  async function inCall(kind: "ringing" | "accepted" | "practice", side: "caller" | "callee", way: "block" | "delete") {
    const call = kind === "practice" ? await k.people.practiceCall() : await k.people.friendCall(kind);
    const viewer = side === "caller" ? call.caller : call.callee;
    const gone = side === "caller" ? call.callee : call.caller;
    const ear = await k.listen(viewer, gone);
    await delay(500);
    ear.told.length = 0;
    const began = Date.now();
    await act(way, gone, viewer);
    const reads = async () => ({
      call: await k.get(viewer, gone, `/v1/calls/${call.id}`),
      friends: await k.get(viewer, gone, "/v1/friendships"),
      accept: await (async () => {
        const reply = await k.people.action(viewer, call.id, "accept");
        return `${reply.statusCode} ${k.bare(reply.body, viewer, gone)}`;
      })(),
      token: await (async () => {
        const reply = await k.people.send("POST", `/v1/calls/${call.id}/token`, viewer);
        return `${reply.statusCode} ${k.bare(reply.body, viewer, gone)}`;
      })(),
      end: await (async () => {
        const reply = await k.people.action(viewer, call.id, "end");
        return `${reply.statusCode} ${k.bare(reply.body, viewer, gone)}`;
      })(),
    });
    const atOnce = await reads();
    await delay(4_000);
    const later = await reads();
    const row = (await k.sql("SELECT state, end_kind FROM calls WHERE id = $1", [call.id]))[0];
    ear.socket.terminate();
    const all = [...ear.told, ...k.pushedTo(viewer, gone, began)].sort((a, b) => a.at - b.at);
    return { atOnce, later, row, times: all.map((x) => x.at - began), heard: all.map((x) => x.what) };
  }

  it.each([["ringing", "caller"], ["ringing", "callee"], ["accepted", "caller"], ["accepted", "callee"], ["practice", "caller"], ["practice", "callee"]] as const)(
    "in a call: %s, the viewer is the %s", async (kind, side) => {
      const [block, deleted] = await Promise.all([inCall(kind, side, "block"), inCall(kind, side, "delete")]);
      process.stderr.write(`CALL ${kind} ${side} ${JSON.stringify({ block, deletedTimes: deleted.times, deletedRow: deleted.row })}\n`);
      expect.soft(deleted.heard, "events").toEqual(block.heard);
      expect.soft(deleted.atOnce, "at once").toEqual(block.atOnce);
      expect.soft(deleted.later, "later").toEqual(block.later);
    });

  // F-T-053-236, now for a deletion: the friendship's first day is over after the person has gone.
  it.each(["yaarian.v1", "yaarian.v2"])("a friendship that was not warm yet: %s", async (protocol) => {
    const heard: Record<string, string[]> = {};
    for (const way of ["block", "delete"] as const) {
      const [friend, gone] = await k.two();
      const request = await k.people.askFriend(friend, gone);
      await k.people.send("POST", `/v1/friend-requests/${request.id}/actions`, gone, { requestId: request.id, action: "accept" });
      const [row] = await k.sql("SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2", [friend.accountId, gone.accountId].sort());
      for (const by of [friend, gone]) await k.people.send("POST", `/v1/friendships/${row.id}/messages`, by, { friendshipId: row.id, text: "hello" });
      const ear = await k.listen(friend, gone, protocol);
      await delay(300);
      ear.told.length = 0;
      await act(way, gone, friend);
      await k.sql("UPDATE friendships SET since = since - interval '25 hours' WHERE id = $1", [row.id]);
      await delay(3_000);
      heard[way] = ear.told.map((x) => x.what);
      ear.socket.terminate();
    }
    process.stderr.write(`WARM ${protocol} ${JSON.stringify(heard)}\n`);
    expect(heard.delete).toEqual(heard.block);
  });
});
