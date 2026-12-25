// A friend, somebody with open requests, and a stranger: what they hear, read and are answered after a block, and after each
// way in which staff can decide.
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ban, suspend } from "@src/staff/decide.js";
import type { Person } from "@src/test-call-ends.js";

import { delay, kit, RULES, type Kit } from "./kit.js";

type Way = "block" | "suspend" | "ban" | "suspend, then ban" | "suspend, prolonged";
const WAYS: Way[] = ["block", "suspend", "ban", "suspend, then ban", "suspend, prolonged"];

describe("others", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit({ poolMax: 8 }); });
  afterAll(async () => { await k?.close(); });

  const act = async (way: Way, gone: Person, viewer: Person) => {
    const later = new Date(Date.now() + 86_400_000);
    if (way === "block") { expect((await k.people.block(gone, viewer)).statusCode).toBe(204); return; }
    if (way === "ban") { await ban(k.services, "s1", gone.accountId, { reason: "rules" }); return; }
    expect((await suspend(k.services, "s1", gone.accountId, { reason: "rules", until: way === "suspend" ? "until_lifted" : later })).answer).toBe("done");
    if (way === "suspend, then ban") await ban(k.services, "s1", gone.accountId, { reason: "rules" });
    if (way === "suspend, prolonged") await suspend(k.services, "s1", gone.accountId, RULES);
  };

  async function one(relation: string, way: Way) {
    const [viewer, gone] = await k.two();
    let friendshipId = "fshp_AAAAAAAAAAAAAAAAAAAAAAAA";
    if (relation.startsWith("friend")) friendshipId = await k.people.enabled(viewer, gone);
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
    await delay(4_000);
    const all = [...ear.told, ...k.pushedTo(viewer, gone, began)].sort((a, b) => a.at - b.at);
    const say = async (method: "POST" | "PUT", url: string, body: object) => {
      const reply = await k.people.send(method, url, viewer, body);
      return `${method} ${reply.statusCode} ${k.bare(reply.body, viewer, gone)}`;
    };
    const answers = {
      profile: await k.get(viewer, gone, `/v1/profiles/${gone.accountId}`),
      found: (await k.get(viewer, gone, "/v1/discovery?limit=100")).includes("OTHER"),
      friends: await k.get(viewer, gone, "/v1/friendships"),
      friendRequests: await k.get(viewer, gone, "/v1/friend-requests"),
      talkRequests: await k.get(viewer, gone, "/v1/talk-requests"),
      messages: await k.get(viewer, gone, `/v1/friendships/${friendshipId}/messages`),
      write: await say("POST", `/v1/friendships/${friendshipId}/messages`, { friendshipId, text: "hello" }),
      consent: await say("PUT", `/v1/friendships/${friendshipId}/call-consent`, { friendshipId, enabled: false }),
      ring: await say("POST", "/v1/calls", { friendshipId }),
      askPractice: await say("POST", "/v1/talk-requests", { kind: "practice", language: "en", promptId: "practice_short", to: gone.accountId, idempotencyKey: randomUUID() }),
      askFriend: await say("POST", "/v1/friend-requests", { to: gone.accountId, introPromptId: "new_here" }),
      report: (await say("POST", "/v1/reports", { target: gone.accountId, context: "profile", category: "other" })),
      block: await say("POST", "/v1/blocks", { accountId: gone.accountId }),
    };
    ear.socket.terminate();
    return { profile, times: all.map((x) => x.at - began), heard: all.map((x) => x.what.replace(/fshp_[\w-]+/g, "fshp")), answers };
  }

  it.each(["friend", "friend who asked practice", "asked friend", "was asked friend", "asked practice", "was asked practice", "stranger"])(
    "see the same: %s", async (relation) => {
      const got = await Promise.all(WAYS.map((way) => one(relation, way)));
      const block = got[0]!;
      console.info(relation, JSON.stringify({ block, times: got.map((x) => x.times) }, null, 1));
      WAYS.slice(1).forEach((way, i) => {
        expect.soft(got[i + 1]!.heard, `${way}: events`).toEqual(block.heard);
        expect.soft(got[i + 1]!.answers, `${way}: answers`).toEqual(block.answers);
      });
    });
});
