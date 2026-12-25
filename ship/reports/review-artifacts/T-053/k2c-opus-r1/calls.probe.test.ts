// The person in a call with somebody who blocks them, is suspended or is banned: frames, pushes and the closing of the room
// with their times; answers at once and later; twelve calls one after the other for the spread of the times.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ban, suspend } from "@src/staff/decide.js";
import type { Person } from "@src/test-call-ends.js";

import { delay, kit, RULES, say, type Kit } from "./kit.js";

type Way = "block" | "suspend" | "ban";
type Kind = "ringing" | "accepted" | "practice";
const WAYS: Way[] = ["block", "suspend", "ban"];

describe("the person in a call", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit({ poolMax: 6 }); });
  afterAll(async () => { await k?.close(); });

  const act = async (way: Way, gone: Person, viewer: Person) => {
    if (way === "block") return (await k.people.block(gone, viewer)).statusCode;
    return (await (way === "ban" ? ban(k.services, "s1", gone.accountId, { reason: "rules" }) : suspend(k.services, "s1", gone.accountId, RULES))).answer;
  };
  const sides = async (kind: Kind, side: "caller" | "callee") => {
    const call = kind === "practice" ? await k.people.practiceCall() : await k.people.friendCall(kind);
    return { id: call.id, viewer: side === "caller" ? call.caller : call.callee, gone: side === "caller" ? call.callee : call.caller };
  };

  async function one(kind: Kind, side: "caller" | "callee", way: Way) {
    const { id, viewer, gone } = await sides(kind, side);
    const ear = await k.listen(viewer, gone);
    await delay(400);
    ear.told.length = 0;
    const began = Date.now();
    const answer = await act(way, gone, viewer);
    const reads = async () => ({
      call: await k.get(viewer, gone, `/v1/calls/${id}`),
      friends: (await k.get(viewer, gone, "/v1/friendships")).slice(0, 60),
      accept: await (async () => {
        const reply = await k.people.action(viewer, id, "accept");
        return `${reply.statusCode} ${k.bare(reply.body, viewer, gone)}`;
      })(),
    });
    const atOnce = await reads();
    await delay(4_500);
    const later = await reads();
    ear.socket.terminate();
    const all = [...ear.told, ...k.pushedTo(viewer, gone, began)].sort((a, b) => a.at - b.at);
    return { answer, atOnce, later, times: all.map((x) => x.at - began), heard: all.map((x) => x.what) };
  }

  it.each([["ringing", "caller"], ["ringing", "callee"], ["accepted", "caller"], ["accepted", "callee"], ["practice", "caller"], ["practice", "callee"]] as const)(
    "hears the same: %s, the viewer is the %s", async (kind, side) => {
      const got = [];
      for (const way of WAYS) got.push(await one(kind, side, way));
      const [block, suspended, banned] = got;
      say(`CALL ${kind} ${side}`, { heard: block!.heard, times: got.map((x) => x.times), later: block!.later });
      expect.soft(suspended!.heard, "events of a suspension").toEqual(block!.heard);
      expect.soft(banned!.heard, "events of a ban").toEqual(block!.heard);
      expect.soft(suspended!.later, "answers after the end").toEqual(block!.later);
      expect.soft(suspended!.atOnce, "answers at once").toEqual(block!.atOnce);
    });

  // Times of the event, and of the closing of the room, from the act on. One after the other, at random moments of the 3 s.
  it.each(["accepted", "ringing"] as const)("is told as soon as after a block, and the room closes as soon (12 each): %s", async (kind) => {
    const event: Record<string, number[]> = { block: [], suspend: [] };
    const room: Record<string, number[]> = { block: [], suspend: [] };
    for (let n = 0; n < 12; n++) {
      for (const way of ["block", "suspend"] as const) {
        const { id, viewer, gone } = await sides(kind, "caller");
        const ear = await k.listen(viewer, gone);
        await delay(100 + Math.random() * 300);
        ear.told.length = 0;
        const from = k.closedRooms.length;
        const began = Date.now();
        await act(way, gone, viewer);
        await k.until(() => ear.told.some((x) => x.what.includes(`"call.`)));
        event[way]!.push(ear.told.find((x) => x.what.includes(`"call.`))!.at - began);
        if (kind === "accepted") {
          await k.until(() => k.closedRooms.length > from);
          room[way]!.push((k.closedRooms[from]?.at ?? 0) - began);
        }
        expect((await k.sql("SELECT state FROM calls WHERE id = $1", [id]))[0].state).not.toBe(kind);
        ear.socket.terminate();
      }
    }
    const sorted = (all: number[]) => [...all].sort((a, b) => a - b).join();
    say(`SPREAD ${kind}`, { event: { block: sorted(event.block!), suspend: sorted(event.suspend!) }, room: { block: sorted(room.block!), suspend: sorted(room.suspend!) } });
  });

  // Somebody holds the row of the call at the moment of the act, for longer than the pass waits for it.
  it("ends a call whose row is held at that moment as a block does", async () => {
    const took: Record<string, number> = {};
    for (const way of ["block", "suspend"] as const) {
      const { id, viewer, gone } = await sides("accepted", "caller");
      const ear = await k.listen(viewer, gone);
      await delay(300);
      ear.told.length = 0;
      const holder = await k.suite.pool.connect();
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR NO KEY UPDATE", [id]);
      const began = Date.now();
      const acting = act(way, gone, viewer);
      await delay(600);
      await holder.query("ROLLBACK");
      holder.release();
      await acting;
      await k.until(() => ear.told.some((x) => x.what.includes(`"call.`)), 9_000);
      took[way] = (ear.told.find((x) => x.what.includes(`"call.`))?.at ?? 0) - began;
      ear.socket.terminate();
    }
    say("ROW HELD 600 ms", took);
  });
});
