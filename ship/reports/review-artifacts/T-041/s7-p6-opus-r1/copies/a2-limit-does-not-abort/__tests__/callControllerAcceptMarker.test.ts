import { ApiError } from "../src/api/errors";
import type { MediaState } from "../src/calls/callTypes";
import {
  CALL_B,
  CALL_ID,
  CONNECTED_STATE,
  OTHER,
  acceptingCall,
  apiError,
  callEvent,
  incoming,
  makeHarness,
  ringing,
  settle,
  view,
  type Harness,
} from "../test-support/callFakes";

/**
 * T-014 Mobile A, acceptance A5 (D-112, D-139): the T-010 lost-reply case. The accept committed on the server, the reply was
 * lost, and the client re-reads the call. The marker `acceptedByThisSession` decides: the accepting session's mic path
 * proceeds (join, then capture), any other session of the same account never gets media (no token, no join, no capture).
 */
const POLL_MS = 2_000;

const gets = (h: Harness) => h.api.of("get");

/** The accepting device: Accept tapped, the POST outcome is unknown, one immediate GET is owed. */
async function lostReply(h: Harness, failure: unknown) {
  const { call } = await acceptingCall(h);
  h.api.last("accept").reject(failure);
  await settle();
  return call;
}

/** F-T-014-2102: a connected room with NO publication yet, so only a started capture can make it live. */
const NO_PUBLICATION: MediaState = { roomConnected: true, peerPresent: true, publication: null };

/**
 * The media adapter asks for the credentials (the recovered join must get a working provider), the room connects with no
 * live publication, and only the controller's `beginCapture` then makes the microphone live.
 */
async function finishJoin(h: Harness) {
  const join = h.media.joins[0]!;
  await expect(join.token()).resolves.toMatchObject({ token: expect.any(String) });
  const handle = h.media.handle(NO_PUBLICATION);
  join.resolve(handle);
  await settle();
  expect(h.controller.snapshot()).toMatchObject({ phase: "active", connected: false });
  expect(handle.captureBegins).toBe(1);
  handle.change(CONNECTED_STATE); // the adapter's publication completes after capture started
  expect(h.controller.snapshot().connected).toBe(true);
  return handle;
}

describe("A5: lost accept reply, the accepting session (mic on)", () => {
  it.each([
    ["transport loss", new ApiError("network", 0)],
    ["a 503 after the accept committed", apiError("internal", 503)],
    ["a 500 from room preparation", apiError("internal", 500)],
  ] as const)("reads once, then joins and begins capture on a positive marker after %s", async (_name, failure) => {
    const h = makeHarness();
    const call = await lostReply(h, failure);
    expect(gets(h)).toHaveLength(1);
    expect(h.controller.snapshot().phase).toBe("accepting");
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.controller.snapshot().phase).toBe("joining");
    await finishJoin(h); // asserts capture began exactly once and the mic only became live after it
    expect(h.controller.snapshot()).toMatchObject({ phase: "active", connected: true });
    expect(h.api.tokenCalls).toEqual([CALL_ID]); // exactly one token request, for this call
    expect(h.api.of("accept")).toHaveLength(1); // the accept is never resent
    expect(h.api.of("end")).toHaveLength(0);
  });

  it("keeps reconciling while the read still shows ringing, never resends accept, then proceeds on the positive marker", async () => {
    const h = makeHarness();
    const call = await lostReply(h, apiError("internal", 503));
    gets(h)[0]!.resolve(view(call));
    await settle();
    expect(h.controller.snapshot().phase).toBe("accepting");
    expect(h.media.joins).toHaveLength(0);
    h.clock.advance(POLL_MS);
    expect(gets(h)).toHaveLength(2);
    gets(h)[1]!.resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    const handle = await finishJoin(h);
    expect(handle.captureBegins).toBe(1);
    expect(h.api.of("accept")).toHaveLength(1);
  });

  it("joins once when the accepted hint and the positive read race", async () => {
    const h = makeHarness();
    const call = await lostReply(h, new ApiError("network", 0));
    h.controller.handleEvent(callEvent("call.accepted"));
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    gets(h).at(-1)?.resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.media.joins).toHaveLength(1);
    expect((await finishJoin(h)).captureBegins).toBe(1);
  });

  it("does not let a hint alone prove ownership: capture waits for the marker", async () => {
    const h = makeHarness();
    await lostReply(h, new ApiError("network", 0));
    h.controller.handleEvent(callEvent("call.accepted"));
    await settle();
    expect(h.controller.snapshot().phase).toBe("accepting");
    expect(h.media.joins).toHaveLength(0);
  });
});

describe("A5: lost accept reply, another session of the same account (mic off)", () => {
  it("answers elsewhere on the accepted hint: no token, no join, no capture, no end", async () => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    h.controller.handleEvent(callEvent("call.accepted"));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "answeredElsewhere" });
    expect(h.media.joins).toHaveLength(0);
    expect(h.api.tokenCalls).toHaveLength(0);
    expect(h.api.of("end")).toHaveLength(0);
  });

  it("does not let a positive marker start media without a local accept intent", async () => {
    const h = makeHarness();
    const call = incoming(h.clock);
    h.controller.handleEvent(ringing(call));
    h.controller.refresh();
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "answeredElsewhere" });
    expect(h.media.joins).toHaveLength(0);
    expect(h.api.tokenCalls).toHaveLength(0);
  });

  it("also loses when both sessions tapped: the 409 read carries a false marker", async () => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    h.api.last("accept").reject(apiError("conflict", 409));
    await settle();
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }, false));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "answeredElsewhere" });
    expect(h.media.joins).toHaveLength(0);
    expect(h.api.tokenCalls).toHaveLength(0);
    expect(h.api.of("end")).toHaveLength(0);
  });
});

describe("A5: a marked recovery read cannot extend or change the original accept intent (F-T-014-2103)", () => {
  it.each([
    ["another call id", { id: CALL_B }, "mismatch"],
    ["other participants", { callee: OTHER }, "mismatch"],
  ] as const)("rejects a positive marker for %s after a 500", async (_name, change, reason) => {
    const h = makeHarness();
    const call = await lostReply(h, apiError("internal", 500));
    gets(h)[0]!.resolve(view({ ...call, ...change, state: "accepted" }, true));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: reason });
    expect(h.media.joins).toHaveLength(0);
    expect(h.api.tokenCalls).toHaveLength(0);
    expect(h.api.of("end")).toHaveLength(0);
  });

  it("expires at the original ring deadline instead of joining on a late positive read", async () => {
    const h = makeHarness();
    const call = await lostReply(h, apiError("internal", 500));
    h.clock.skip(60_000);
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "expired" });
    expect(h.media.joins).toHaveLength(0);
    expect(h.api.tokenCalls).toHaveLength(0);
    expect(h.api.of("end")).toHaveLength(0);
  });
});

describe("A5: two sessions of one account, one winner", () => {
  it("ends with capture on the accepting session only and no end request from either", async () => {
    const winner = makeHarness();
    const loser = makeHarness();
    const ring = incoming(winner.clock);
    loser.controller.handleEvent(ringing(ring));
    const { call } = await acceptingCall(winner);
    winner.api.last("accept").reject(new ApiError("network", 0)); // the accept committed; only the reply is lost
    loser.controller.handleEvent(callEvent("call.accepted")); // the same event reaches both sockets
    await settle();
    gets(winner)[0]!.resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    const handle = await finishJoin(winner);
    expect(handle.captureBegins).toBe(1);
    expect(loser.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "answeredElsewhere" });
    expect(loser.media.joins).toHaveLength(0);
    expect(loser.api.tokenCalls).toHaveLength(0);
    expect(winner.api.of("end").length + loser.api.of("end").length).toBe(0);
    expect(call.id).toBe(CALL_ID);
  });
});
