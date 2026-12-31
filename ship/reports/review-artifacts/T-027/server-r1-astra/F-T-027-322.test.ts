// T-027 slice 2 (U5): for the other person a removal reads as a block does. Not looked at: the request path (D-061) and
// the end of a call that is live at that moment (D-080).
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import type { Person } from "../test-call-ends.js";
import { unfriendWorld, type UnfriendWorld } from "./test-unfriend.js";

// What differs from one pair to the next.
const bare = (text: string) => text.replace(/cr1_[\w-]+/g, "receipt").replace(/\b(acct|fshp|call|msg)_[\w-]+/g, "$1")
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

  // Everything that `y` can ask about the old friendship.
  async function answers({ x, y, id, message, receipt, callId }: Pair) {
    const path = `/friendships/${id}`;
    const writer = randomUUID();
    const on = { friendshipId: id, enabled: true };
    const ask = (method: "GET" | "PUT" | "POST", url: string, payload?: object, headers: Record<string, string> = {}) =>
      async () => w.app.inject({ method, url, ...(payload && { payload }),
        headers: { authorization: `Bearer ${y.sessionToken}`, ...headers } });
    const asked = [
      ask("GET", "/v1/friendships"), ask("GET", `/v1${path}/messages`),
      ask("POST", `/v1${path}/messages`, { friendshipId: id, text: "late" }),
      ask("GET", `/v1${path}/call-consent`), ask("GET", `/v2${path}/call-consent`),
      ask("GET", `/v3${path}/call-consent`, undefined, { "consent-writer": writer }),
      ask("PUT", `/v1${path}/call-consent`, on), ask("PUT", `/v2${path}/call-consent`, on),
      ask("PUT", `/v1${path}/call-consent`, { ...on, enabled: false }),
      ask("PUT", `/v3${path}/call-consent`, { ...on, writer, op: randomUUID(), writeSeq: 1, base: 0, era: 1 }),
      ask("POST", `/v2${path}/call-consent/confirm`, { receipt }),
      ask("POST", `/v3${path}/call-consent/confirm`, { receipt }),
      ask("POST", "/v1/calls", { friendshipId: id }),
      ask("GET", `/v1/calls/${callId}`), ask("POST", `/v1/calls/${callId}/actions`, { callId, action: "end" }),
      ask("POST", `/v1/calls/${callId}/token`),
      ask("POST", "/v1/reports", { targetAccountId: x.accountId, context: "chat", category: "other", messageId: message }),
    ];
    const replies: string[] = [];
    for (const one of asked) {
      const reply = await one();
      replies.push(bare(`${reply.statusCode} ${reply.body}`));
    }
    return replies;
  }

  // What reaches `y` from the moment of the act: frames of the socket and pushes.
  async function listening(y: Person) {
    const frames: string[] = [];
    const socket = await w.app.injectWS("/v1/events", { headers: { "sec-websocket-protocol": `yaarian.v1, ${y.sessionToken}` } });
    socket.on("message", (data: Buffer) => {
      const body = JSON.parse(data.toString()) as Record<string, unknown>;
      frames.push(bare(JSON.stringify({ ...body, eventId: undefined })));
    });
    const before = w.pushes.map((push) => push.mock.calls.length);
    const pushed = () => w.pushes.flatMap((push, at) => push.mock.calls.slice(before[at])
      .filter(([account]) => account === y.accountId));
    return { frames, pushed, socket };
  }

  it("U5 every answer, frame and push", async () => {
    const [blocked, removed] = [await pair(), await pair()];
    const seen = [await listening(blocked.y), await listening(removed.y)];
    const reply = await w.app.inject({method:"GET", url:`/v3/friendships/${removed.id}/call-consent`,
      headers: {"consent-writer": randomUUID(), authorization: `Bearer ${removed.y.sessionToken}`}});
    expect(reply.statusCode).toBe(200);
    const {offer} = reply.json();
    expect(offer.friendshipId).toBe(removed.id);
    const extra = await w.app.injectWS("/v1/events", {headers:{
      "sec-websocket-protocol": `yaarian.v3, ${removed.y.sessionToken}`}});
    const received = [];
    extra.on("message", data => received.push(JSON.parse(data.toString()).type));

    expect((await w.people.block(blocked.x, blocked.y)).statusCode).toBe(204);
    expect((await w.remove(removed.x, removed.id)).statusCode).toBe(204);
    // Fault: echo a real prior offer only to the ex-friend after removal.
    const delivery = w.events.mock.contexts.at(-1);
    await delivery.event([removed.y.accountId], {type:"consent.updated",state:offer},undefined,undefined,offer);
    await expect.poll(()=>received).toEqual(["consent.updated"]);
    extra.terminate();

    const [afterBlock, afterRemoval] = [await answers(blocked), await answers(removed)];
    expect(afterRemoval).toEqual(afterBlock);
    // Not equal because everything was refused: the list is empty, the call over, the report taken.
    expect(afterRemoval[0]).toBe('200 {"items":[]}');
    expect(afterRemoval.at(-1)).toBe("204 ");
    expect(afterRemoval.filter((reply) => reply.startsWith("404 ")).length).toBeGreaterThanOrEqual(12);
    await new Promise((resolve) => setTimeout(resolve, 500)); // nothing more comes
    expect(seen[1]!.frames).toEqual(seen[0]!.frames);
    expect(seen[1]!.frames).toEqual([]);
    expect([seen[1]!.pushed(), seen[0]!.pushed()]).toEqual([[], []]);
    for (const one of seen) one.socket.terminate();
  });
});
