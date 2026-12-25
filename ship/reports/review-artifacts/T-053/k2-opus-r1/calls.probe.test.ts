// The person in a call with somebody who is blocked by, suspended or banned: every frame and push with its time, and the
// answers right after the act and after the end.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ban, suspend } from "@src/staff/decide.js";
import type { Person } from "@src/test-call-ends.js";

import { delay, kit, RULES, type Kit } from "./kit.js";

type Way = "block" | "suspend" | "ban";
const WAYS: Way[] = ["block", "suspend", "ban"];

describe("the person in a call", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit({ poolMax: 6 }); });
  afterAll(async () => { await k?.close(); });

  const act = async (way: Way, gone: Person, viewer: Person) => {
    if (way === "block") return (await k.people.block(gone, viewer)).statusCode;
    return (await (way === "ban" ? ban(k.services, "s1", gone.accountId, { reason: "rules" }) : suspend(k.services, "s1", gone.accountId, RULES))).answer;
  };

  async function one(kind: "ringing" | "accepted" | "practice", side: "caller" | "callee", way: Way) {
    const call = kind === "practice" ? await k.people.practiceCall() : await k.people.friendCall(kind);
    const viewer = side === "caller" ? call.caller : call.callee;
    const gone = side === "caller" ? call.callee : call.caller;
    const ear = await k.listen(viewer, gone);
    await delay(400);
    ear.told.length = 0;
    const began = Date.now();
    const answer = await act(way, gone, viewer);
    const reads = async () => ({
      call: await k.get(viewer, gone, `/v1/calls/${call.id}`),
      friends: (await k.get(viewer, gone, "/v1/friendships")).slice(0, 60),
      accept: await (async () => {
        const reply = await k.people.action(viewer, call.id, "accept");
        return `${reply.statusCode} ${k.bare(reply.body, viewer, gone)}`;
      })(),
    });
    const atOnce = await reads();
    await delay(5_500);
    const later = await reads();
    ear.socket.terminate();
    const all = [...ear.told, ...k.pushedTo(viewer, gone, began)].sort((a, b) => a.at - b.at);
    return { answer, atOnce, later, times: all.map((x) => x.at - began), heard: all.map((x) => x.what.replace(/fshp_[\w-]+/g, "fshp")) };
  }

  it.each([["ringing", "caller"], ["ringing", "callee"], ["accepted", "caller"], ["accepted", "callee"], ["practice", "caller"], ["practice", "callee"]] as const)(
    "hears the same: %s, the viewer is the %s", async (kind, side) => {
      const got = await Promise.all(WAYS.map((way) => one(kind, side, way)));
      const [block, suspended, banned] = got;
      console.info(kind, side, JSON.stringify({ block, suspended, bannedTimes: banned!.times }, null, 1));
      expect.soft(suspended!.heard, "events of a suspension").toEqual(block!.heard);
      expect.soft(banned!.heard, "events of a ban").toEqual(block!.heard);
      expect.soft(suspended!.later, "answers after the end").toEqual(block!.later);
      expect.soft(suspended!.atOnce, "answers at once").toEqual(block!.atOnce);
    });
});
