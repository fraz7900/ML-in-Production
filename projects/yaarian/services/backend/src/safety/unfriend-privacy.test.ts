// T-027 slice 2 (U5): for the other person a removal reads as a block does. Not looked at: the request path (D-061), the
// end of a call that is live at that moment (D-080), nor the person themselves (profile, discovery), who can be found and
// asked again after a removal, D-061.
import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { unfriendWorld, type UnfriendWorld } from "./test-unfriend.js";

// What differs from one pair to the next.
const bare = (text: string) => text.replace(/cr1_[\w-]+/g, "receipt").replace(/\b(acct|fshp|freq|call|msg)_[\w-]+/g, "$1")
  .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "time").replace(/end_\d+/g, "handle")
  .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "uuid");

describe.skipIf(skipDbTests)("T-027 a removal and a block read the same (requires compose)", { timeout: 120_000 }, () => {
  let w: UnfriendWorld;
  beforeAll(async () => { w = await unfriendWorld({ CONSENT_V3_ENABLED: true, CONSENT_ERA: 1 }); }, 60_000);
  afterAll(async () => { await w?.close(); }, 20_000);

  // A pair with chat, consents, an offer to confirm and a call that is over.
  async function pair() {
    const call = await w.call("accepted");
    expect((await w.people.action(call.caller, call.id, "end")).statusCode).toBe(200);
    const [x, y, id] = [call.caller, call.callee, call.friendshipId];
    const path = `/friendships/${id}`;
    const { items } = (await w.people.send("GET", `/v1${path}/messages`, y)).json<{ items: { id: string; from: string }[] }>();
    const message = items.find((one) => one.from === x.accountId)!.id;
    const receipt = (await w.people.send("GET", `/v2${path}/call-consent`, y)).json<{ receipt: string }>().receipt;
    await expect.poll(() => w.sent(y, "call.ended").length).toBe(1);
    return { x, y, id, message, receipt, callId: call.id };
  }
  type Pair = Awaited<ReturnType<typeof pair>>;

  // The pair's own ids get a word each, so that one standing in the place of another is seen.
  const words = ({ x, y, id, message, callId }: Pair) => (text: string) => bare(Object.entries(
    { X: x.accountId, Y: y.accountId, F: id, C: callId, M: message })
    .reduce((out, [word, own]) => out.replaceAll(own, word), text));

  // Everything that `y` can ask about the old friendship.
  async function answers(of: Pair) {
    const { x, y, id, message, receipt, callId } = of;
    const path = `/friendships/${id}`;
    const writer = randomUUID();
    const on = { friendshipId: id, enabled: true };
    const ask = (method: "GET" | "PUT" | "POST", url: string, payload?: object, headers: Record<string, string> = {}) =>
      async () => w.app.inject({ method, url, ...(payload && { payload }),
        headers: { authorization: `Bearer ${y.sessionToken}`, ...headers } });
    // In groups, so that a question added to one falls under that group's check.
    const friendship = [
      ask("GET", `/v1${path}/messages`),
      ask("POST", `/v1${path}/messages`, { friendshipId: id, text: "late" }),
      ask("GET", `/v1${path}/call-consent`), ask("GET", `/v2${path}/call-consent`),
      ask("GET", `/v3${path}/call-consent`, undefined, { "consent-writer": writer }),
      ask("PUT", `/v1${path}/call-consent`, on), ask("PUT", `/v2${path}/call-consent`, on),
      ask("PUT", `/v1${path}/call-consent`, { ...on, enabled: false }),
      ask("PUT", `/v3${path}/call-consent`, { ...on, writer, op: randomUUID(), writeSeq: 1, base: 0, era: 1 }),
      ask("PUT", `/v2${path}/call-consent`, { ...on, enabled: false }),
      ask("PUT", `/v3${path}/call-consent`, { ...on, enabled: false, writer, op: randomUUID(), writeSeq: 2, base: 0, era: 1 }),
      ask("POST", `/v2${path}/call-consent/confirm`, { receipt }),
      ask("POST", `/v3${path}/call-consent/confirm`, { receipt }),
      ask("POST", "/v1/calls", { friendshipId: id }),
    ];
    const oldCall = [
      ask("GET", `/v1/calls/${callId}`), ...["accept", "decline", "cancel", "end"].map((action) =>
        ask("POST", `/v1/calls/${callId}/actions`, { callId, action })),
      ask("POST", `/v1/calls/${callId}/token`),
    ];
    const told = async (questions: typeof friendship) => {
      const replies: string[] = [];
      for (const one of questions) {
        const reply = await one();
        replies.push(words(of)(`${reply.statusCode} ${reply.body}`));
      }
      return replies;
    };
    return {
      list: await told([ask("GET", "/v1/friendships")]),
      friendship: await told(friendship),
      call: await told(oldCall),
      report: await told([ask("POST", "/v1/reports",
        { targetAccountId: x.accountId, context: "chat", category: "other", messageId: message })]),
    };
  }

  // What reaches `y` from the moment of the act: frames of a socket of each version, and pushes.
  async function listening(of: Pair, open: { terminate(): void }[]) {
    const frames: string[][] = [];
    for (const version of ["v1", "v2", "v3"]) {
      const got: string[] = [];
      const socket = await w.app.injectWS("/v1/events",
        { headers: { "sec-websocket-protocol": `yaarian.${version}, ${of.y.sessionToken}` } });
      open.push(socket);
      socket.on("message", (data: Buffer) => {
        const body = JSON.parse(data.toString()) as Record<string, unknown>;
        got.push(words(of)(JSON.stringify({ ...body, eventId: undefined })));
      });
      frames.push(got);
    }
    const before = w.pushes.map((push) => push.mock.calls.length);
    const pushed = () => w.pushes.flatMap((push, at) => push.mock.calls.slice(before[at])
      .filter(([account]) => account === of.y.accountId));
    return { frames, pushed };
  }
  const pause = () => new Promise((resolve) => setTimeout(resolve, 500));

  const open: { terminate(): void }[] = [];
  afterEach(() => { open.splice(0).forEach((socket) => socket.terminate()); });

  it("U5 every answer, frame and push", async () => {
    const [blocked, removed] = [await pair(), await pair()];
    const seen = [await listening(blocked, open), await listening(removed, open)];
    expect((await w.people.block(blocked.x, blocked.y)).statusCode).toBe(204);
    expect((await w.remove(removed.x, removed.id)).statusCode).toBe(204);
    const [afterBlock, afterRemoval] = [await answers(blocked), await answers(removed)];
    expect(afterRemoval).toEqual(afterBlock);
    // Not equal because both are wrong alike: the list is empty, the report taken, and each refusal is the contract's.
    expect([afterRemoval.list, afterRemoval.report]).toEqual([['200 {"items":[]}'], ["204 "]]);
    expect(afterRemoval.friendship).toEqual(afterRemoval.friendship.map(() => '404 {"error":"not_found"}'));
    const ended = '200 {"id":"C","friendshipId":"F","caller":"X","callee":"Y","state":"ended",'
      + '"createdAt":"time","ringExpiresAt":"time"}';
    const conflict = '409 {"error":"conflict"}';
    expect(afterRemoval.call).toEqual([ended, conflict, conflict, '404 {"error":"not_found"}', ended,
      '403 {"error":"not_accepted"}']);
    await pause(); // nothing comes
    expect([seen[1]!.pushed(), seen[0]!.pushed()]).toEqual([[], []]);
    // Then one event that must come, so that a socket that hears nothing at all does not count as quiet.
    for (const { y } of [blocked, removed]) await w.people.askFriend(await w.people.person(), y);
    await expect.poll(() => seen.every((one) => one.frames.every((got) => got.length > 0))).toBe(true);
    await pause(); // nor after it
    expect(seen[1]!.frames).toEqual(seen[0]!.frames);
    expect(seen[0]!.frames.map((got) => got.map((frame) => (JSON.parse(frame) as { type: string }).type)))
      .toEqual(Array(3).fill(["friend.request.received"]));
  });
});
