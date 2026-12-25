// A friend, somebody with open requests, and a stranger: what they hear, read and are answered after a block, and after each
// way in which staff can decide, now with the same suspension given twice and with a lift.
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ban, lift, suspend } from "@src/staff/decide.js";
import type { Person } from "@src/test-call-ends.js";

import { delay, kit, RULES, say, type Kit } from "./kit.js";

type Way = "block" | "suspend" | "suspend twice" | "ban" | "suspend, then ban";
const WAYS: Way[] = ["block", "suspend", "suspend twice", "ban", "suspend, then ban"];

describe("others", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit({ poolMax: 8 }); });
  afterAll(async () => { await k?.close(); });

  const act = async (way: Way, gone: Person, viewer: Person) => {
    if (way === "block") { expect((await k.people.block(gone, viewer)).statusCode).toBe(204); return; }
    if (way !== "ban") expect((await suspend(k.services, "s1", gone.accountId, RULES)).answer).toBe("done");
    if (way === "suspend twice") expect((await suspend(k.services, "s1", gone.accountId, RULES)).answer).toBe("already");
    if (way === "ban" || way === "suspend, then ban") expect((await ban(k.services, "s1", gone.accountId, { reason: "rules" })).answer).toBe("done");
  };

  async function one(relation: string, way: Way) {
    const [viewer, gone] = await k.two();
    let friendshipId = "fshp_AAAAAAAAAAAAAAAAAAAAAAAA";
    if (relation.startsWith("friend")) friendshipId = await k.people.enabled(viewer, gone);
    if (relation === "asked friend") await k.people.askFriend(viewer, gone);
    if (relation === "was asked friend") await k.people.askFriend(gone, viewer);
    if (relation === "asked practice" || relation === "friend who asked practice") expect((await k.askPractice(viewer, gone)).statusCode).toBeLessThan(300);
    if (relation === "was asked practice") expect((await k.askPractice(gone, viewer)).statusCode).toBeLessThan(300);
    const ear = await k.listen(viewer, gone);
    await delay(400);
    ear.told.length = 0;
    const began = Date.now();
    await act(way, gone, viewer);
    await delay(3_500);
    const all = [...ear.told, ...k.pushedTo(viewer, gone, began)].sort((a, b) => a.at - b.at);
    const send = async (method: "POST" | "PUT", url: string, body: object) => {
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
      write: await send("POST", `/v1/friendships/${friendshipId}/messages`, { friendshipId, text: "hello" }),
      consent: await send("PUT", `/v1/friendships/${friendshipId}/call-consent`, { friendshipId, enabled: false }),
      ring: await send("POST", "/v1/calls", { friendshipId }),
      askPractice: await send("POST", "/v1/talk-requests", { kind: "practice", language: "en", promptId: "practice_short", to: gone.accountId, idempotencyKey: randomUUID() }),
      askFriend: await send("POST", "/v1/friend-requests", { to: gone.accountId, introPromptId: "new_here" }),
      report: await send("POST", "/v1/reports", { target: gone.accountId, context: "profile", category: "other" }),
      block: await send("POST", "/v1/blocks", { accountId: gone.accountId }),
    };
    await delay(300); // the echo of the viewer's own block
    ear.told.length = 0;
    // After the lift nobody is told by an event that it was a suspension.
    let lifted: string[] = [];
    if (way !== "block") {
      expect((await lift(k.services, "s1", gone.accountId)).answer).toBe("done");
      await delay(1_200);
      lifted = ear.told.map((x) => x.what);
    }
    ear.socket.terminate();
    return { times: all.map((x) => x.at - began), heard: all.map((x) => x.what), answers, lifted };
  }

  it.each(["friend", "friend who asked practice", "asked friend", "was asked friend", "asked practice", "was asked practice", "stranger"])(
    "see the same: %s", async (relation) => {
      const got = await Promise.all(WAYS.map((way) => one(relation, way)));
      const block = got[0]!;
      say(`LOOKS ${relation}`, { heard: block.heard, times: got.map((x) => x.times.join()), lifted: got.map((x) => x.lifted.length).join() });
      WAYS.slice(1).forEach((way, i) => {
        expect.soft(got[i + 1]!.heard, `${way}: events`).toEqual(block.heard);
        expect.soft(got[i + 1]!.answers, `${way}: answers`).toEqual(block.answers);
        expect.soft(got[i + 1]!.lifted, `${way}: after the lift`).toEqual([]);
      });
    });
});
