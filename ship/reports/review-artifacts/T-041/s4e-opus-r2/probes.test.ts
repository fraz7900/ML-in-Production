/**
 * T-041 S4e round 2 probes: what the other person's hang-up and block look like on this phone, from our accept to the token.
 * Each probe prints what it saw; the expectations say what the reviewer claims.
 */
import { RoomTokenError } from "../../projects/yaarian/apps/mobile/src/calls/callApi";
import type { CallSnapshot } from "../../projects/yaarian/apps/mobile/src/calls/callTypes";
import { callOverlayModel } from "../../projects/yaarian/apps/mobile/src/viewmodel/callUi";
import { ME, acceptingCall, apiError, callEvent, elapse, endedEvent, makeHarness, ringingOutgoing, settle, view, type Harness } from "../../projects/yaarian/apps/mobile/test-support/callFakes";

const text = (snapshot: CallSnapshot) => callOverlayModel(snapshot, { peerLabel: "Sana", acceptEnabled: true })?.status;
const seen = (h: Harness) => {
  const snapshot = h.controller.snapshot();
  return { text: text(snapshot), reason: snapshot.endedReason, phase: snapshot.phase, requests: h.log.filter((line) => line.startsWith("api:")) };
};

async function joining(): Promise<Harness> {
  const h = makeHarness({ manualTokens: true });
  await ringingOutgoing(h);
  h.controller.handleEvent(callEvent("call.accepted"));
  await settle();
  const join = h.media.joins[0]!;
  void join.token().catch(join.reject);
  await settle();
  return h;
}

describe("A. while we fetch the token", () => {
  test("A1 a 403 for either cause: the whole snapshot and the requests we send are equal", async () => {
    const run = async (code: "not_accepted" | "not_friends") => {
      const h = await joining();
      h.api.tokenRequests[0]!.reject(new RoomTokenError("http", 403, code));
      await settle();
      return { ...seen(h), snapshot: h.controller.snapshot(), timers: h.clock.pendingTimers() };
    };
    const [hangUp, block] = [await run("not_accepted"), await run("not_friends")];
    console.log("A1", JSON.stringify(hangUp));
    expect(block).toEqual(hangUp);
    expect(hangUp).toMatchObject({ text: "The call ended.", timers: 0 });
  });

  test("A2 the event, or a read after the socket is back, before the token reply: both causes read the same", async () => {
    const byEvent = await joining();
    byEvent.controller.handleEvent(endedEvent());
    expect(seen(byEvent)).toMatchObject({ text: "The call ended.", reason: "ended" });
    const byRead = makeHarness({ manualTokens: true });
    const { call } = await ringingOutgoing(byRead);
    byRead.controller.handleEvent(callEvent("call.accepted"));
    await settle();
    byRead.controller.refresh();
    byRead.api.last("get").resolve(view({ ...call, state: "ended" }));
    await settle();
    expect(seen(byRead)).toMatchObject({ text: "The call ended.", reason: "ended" });
  });

  test("A3 the server keeps the token request waiting to the end of our 10 s (hang-up, slow room clean-up) against its immediate 403 (block)", async () => {
    const hangUp = await joining();
    await elapse(hangUp.clock, 10_000); // the request waits on the call row and is given up by the budget
    const block = await joining();
    block.api.tokenRequests[0]!.reject(new RoomTokenError("http", 403, "not_friends"));
    await settle();
    console.log("A3 hang-up:", seen(hangUp).text, "| block:", seen(block).text);
    expect(seen(block).text).toBe("The call ended.");
    expect(seen(hangUp).text).toBe("The call lost its connection."); // differs: the claim of the finding
  });
});

describe("B. our accept and the other person's end cross", () => {
  test("B1 the accept won, then they hung up or blocked: the reply already says ended", async () => {
    const h = makeHarness({ selfId: ME });
    const { call } = await acceptingCall(h);
    h.api.last("accept").resolve(view({ ...call, state: "ended" }));
    await settle();
    expect(seen(h)).toMatchObject({ text: "The call ended.", reason: "ended" });
  });

  test("B2 the accept won, its reply is a 503, then a read says ended", async () => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    h.api.last("accept").reject(apiError("internal", 503));
    await settle();
    h.api.last("get").resolve(view({ ...call, state: "ended" }));
    await settle();
    expect(seen(h)).toMatchObject({ text: "The call ended.", reason: "ended" });
  });

  test("B3 the accept lost: 409 conflict, then the read says cancelled (hang-up) or ended (block): D-345 point 2, known", async () => {
    const run = async (state: "cancelled" | "ended") => {
      const h = makeHarness();
      const { call } = await acceptingCall(h);
      h.api.last("accept").reject(apiError("conflict", 409));
      await settle();
      h.api.last("get").resolve(view({ ...call, state }));
      await settle();
      return seen(h).text;
    };
    console.log("B3 hang-up:", await run("cancelled"), "| block:", await run("ended"));
  });

  test("B4 the accept won, we join, the token route refuses: same snapshot for both causes", async () => {
    const run = async (code: "not_accepted" | "not_friends") => {
      const h = makeHarness({ manualTokens: true });
      const { call } = await acceptingCall(h);
      h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
      await settle();
      const join = h.media.joins[0]!;
      void join.token().catch(join.reject);
      await settle();
      h.api.tokenRequests[0]!.reject(new RoomTokenError("http", 403, code));
      await settle();
      return { ...seen(h), snapshot: h.controller.snapshot(), timers: h.clock.pendingTimers() };
    };
    const hangUp = await run("not_accepted");
    expect(await run("not_friends")).toEqual(hangUp);
    expect(hangUp).toMatchObject({ text: "The call ended.", timers: 0 });
  });
});
