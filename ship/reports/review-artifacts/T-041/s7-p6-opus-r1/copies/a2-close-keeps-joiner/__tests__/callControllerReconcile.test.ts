import { ApiError } from "../src/api/errors";
import {
  CALL_ID,
  FRIEND,
  OTHER,
  acceptingCall,
  apiError,
  callEvent,
  endedEvent,
  incoming,
  makeHarness,
  ringing,
  ringingOutgoing,
  settle,
  view,
  type Harness,
} from "../test-support/callFakes";

const POLL_MS = 2_000;
const READ_TIMEOUT_MS = 5_000;

const gets = (h: Harness) => h.api.of("get");

describe("polling a ringing outgoing call that missed its accepted event (F-T-015-103)", () => {
  it("reads once two seconds after entering outgoingRinging, not before", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.clock.advance(POLL_MS - 1);
    expect(gets(h)).toHaveLength(0);
    h.clock.advance(1);
    expect(gets(h)).toHaveLength(1);
    expect(gets(h)[0]!.args).toEqual([CALL_ID]);
  });

  it("joins the original caller on a matching accepted read and nothing else does", async () => {
    const h = makeHarness();
    const { call } = await ringingOutgoing(h);
    h.clock.advance(POLL_MS);
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }));
    await settle();
    expect(h.controller.snapshot().phase).toBe("joining");
    expect(h.media.joins).toHaveLength(1);
  });

  it("schedules the next read two seconds after each settled read, including a failed one, one in flight at a time", async () => {
    const h = makeHarness();
    const { call } = await ringingOutgoing(h);
    h.clock.advance(POLL_MS);
    h.clock.advance(POLL_MS * 2);
    expect(gets(h)).toHaveLength(1);
    gets(h)[0]!.resolve(view(call));
    await settle();
    h.clock.advance(POLL_MS - 1);
    expect(gets(h)).toHaveLength(1);
    h.clock.advance(1);
    expect(gets(h)).toHaveLength(2);
    gets(h)[1]!.reject(new ApiError("network", 0));
    await settle();
    h.clock.advance(POLL_MS);
    expect(gets(h)).toHaveLength(3);
    expect(h.controller.snapshot().phase).toBe("outgoingRinging");
  });

  it("bounds a read by five seconds, aborts it, drops a late answer and polls again", async () => {
    const h = makeHarness();
    const { call } = await ringingOutgoing(h);
    h.clock.advance(POLL_MS);
    const first = gets(h)[0]!;
    h.clock.advance(READ_TIMEOUT_MS);
    expect(first.signal?.aborted).toBe(true);
    first.resolve(view({ ...call, state: "accepted" }));
    await settle();
    expect(h.controller.snapshot().phase).toBe("outgoingRinging");
    expect(h.media.joins).toHaveLength(0);
    h.clock.advance(POLL_MS);
    expect(gets(h)).toHaveLength(2);
  });

  it("keeps polling when the transport ignores the abort and never answers", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.clock.advance(POLL_MS);
    h.clock.advance(READ_TIMEOUT_MS);
    h.clock.advance(POLL_MS);
    expect(gets(h)).toHaveLength(2);
  });

  it("stops polling and aborts the read at teardown, and a late answer applies nothing", async () => {
    const h = makeHarness();
    const { call } = await ringingOutgoing(h);
    h.clock.advance(POLL_MS);
    const first = gets(h)[0]!;
    h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
    expect(first.signal?.aborted).toBe(true);
    first.resolve(view({ ...call, state: "accepted" }));
    await settle();
    h.clock.advance(POLL_MS * 5);
    expect(gets(h)).toHaveLength(1);
    expect(h.media.joins).toHaveLength(0);
  });

  it("applies a terminal read with its authoritative reason and ignores a read for another participant set", async () => {
    const h = makeHarness();
    const { call } = await ringingOutgoing(h);
    h.clock.advance(POLL_MS);
    gets(h)[0]!.resolve(view({ ...call, state: "declined" }));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "declined" });

    const wrong = makeHarness();
    await ringingOutgoing(wrong);
    wrong.clock.advance(POLL_MS);
    gets(wrong)[0]!.resolve(view({ ...call, callee: OTHER, state: "accepted" }));
    await settle();
    expect(wrong.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "mismatch" });
    expect(wrong.media.joins).toHaveLength(0);
  });

  it("expires locally before applying an accepted read that arrives at the deadline", async () => {
    const h = makeHarness();
    const { call } = await ringingOutgoing(h);
    h.clock.advance(POLL_MS);
    h.clock.skip(60_000);
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "expired" });
    expect(h.media.joins).toHaveLength(0);
  });
});

describe("what does not read", () => {
  it("does not poll an incoming ring that has not been accepted", () => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    h.clock.advance(POLL_MS * 5);
    expect(gets(h)).toHaveLength(0);
  });

  it("checks the deadline on refresh before reading", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.clock.skip(60_000);
    h.controller.refresh();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "expired" });
    expect(gets(h)).toHaveLength(0);
  });

  it("does not poll once the call is joining", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    h.clock.advance(POLL_MS * 5);
    expect(gets(h)).toHaveLength(0);
  });
});

describe("accept conflict precedes the first poll (F-T-015-201)", () => {
  async function conflictAfterAccept(h: Harness) {
    const { call } = await acceptingCall(h);
    h.api.last("accept").reject(apiError("conflict", 409));
    await settle();
    return call;
  }

  it("reads immediately, not after the poll interval", async () => {
    const h = makeHarness();
    await conflictAfterAccept(h);
    expect(gets(h)).toHaveLength(1);
    expect(h.controller.snapshot().phase).toBe("accepting");
  });

  it.each([
    ["a false marker", false],
    ["no marker", undefined],
  ])("ends answeredElsewhere on an accepted read with %s, with no media, end or replay", async (_name, marker) => {
    const h = makeHarness();
    const call = await conflictAfterAccept(h);
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }, marker));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "answeredElsewhere" });
    expect(h.media.joins).toHaveLength(0);
    expect(h.api.of("end")).toHaveLength(0);
    expect(h.api.of("accept")).toHaveLength(1);
  });

  it("joins on a positive marker (the reply was lost but this session won)", async () => {
    const h = makeHarness();
    const call = await conflictAfterAccept(h);
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.controller.snapshot().phase).toBe("joining");
    expect(h.media.joins).toHaveLength(1);
    expect(h.api.of("accept")).toHaveLength(1);
  });

  it.each([
    ["cancelled", "cancelled"],
    ["ended", "ended"],
    ["expired", "expired"],
  ] as const)("ends with %s on a %s read", async (state, reason) => {
    const h = makeHarness();
    const call = await conflictAfterAccept(h);
    gets(h)[0]!.resolve(view({ ...call, state }));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: reason });
    expect(h.media.joins).toHaveLength(0);
    expect(h.api.of("end")).toHaveLength(0);
  });

  it("keeps polling on a ringing read while the intent and deadline are live", async () => {
    const h = makeHarness();
    const call = await conflictAfterAccept(h);
    gets(h)[0]!.resolve(view(call));
    await settle();
    expect(h.controller.snapshot().phase).toBe("accepting");
    h.clock.advance(POLL_MS);
    expect(gets(h)).toHaveLength(2);
  });
});

describe("ambiguous accept failure owes one fresh read after an older one (F-T-015-108)", () => {
  it.each([
    ["a 500", new ApiError("internal", 500)],
    ["a provisioning 503", new ApiError("internal", 503)],
    ["a transport failure", new ApiError("network", 0)],
  ])("holds a pre-failure read across %s and sends exactly one post-failure read", async (_name, error) => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    h.clock.advance(POLL_MS);
    const older = gets(h)[0]!;
    h.api.last("accept").reject(error);
    await settle();
    h.controller.handleEvent(callEvent("call.accepted"));
    h.controller.handleEvent(callEvent("call.accepted"));
    h.controller.refresh();
    expect(gets(h)).toHaveLength(1);
    older.resolve(view({ ...call, state: "accepted" }, undefined));
    await settle();
    expect(h.controller.snapshot().phase).toBe("accepting");
    expect(gets(h)).toHaveLength(2);
    gets(h)[1]!.resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.controller.snapshot().phase).toBe("joining");
    expect(gets(h)).toHaveLength(2);
  });

  it("does not let the older read satisfy the obligation even when it shows a positive marker", async () => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    h.clock.advance(POLL_MS);
    const older = gets(h)[0]!;
    h.api.last("accept").reject(new ApiError("internal", 503));
    await settle();
    older.resolve(view({ ...call, state: "accepted" }, false));
    await settle();
    expect(h.controller.snapshot().phase).toBe("accepting");
    expect(gets(h)).toHaveLength(2);
  });

  it("dispatches the owed read after the older one times out, and never replays the accept", async () => {
    const h = makeHarness();
    await acceptingCall(h);
    h.clock.advance(POLL_MS);
    h.api.last("accept").reject(new ApiError("network", 0));
    await settle();
    expect(gets(h)).toHaveLength(1);
    h.clock.advance(READ_TIMEOUT_MS);
    expect(gets(h)).toHaveLength(2);
    expect(h.api.of("accept")).toHaveLength(1);
  });

  it("records an accepted hint or an unmarked read while the POST is unresolved without ending the intent", async () => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    expect(gets(h)).toHaveLength(1);
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }, undefined));
    await settle();
    expect(h.controller.snapshot().phase).toBe("accepting");
    expect(h.media.joins).toHaveLength(0);
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.controller.snapshot().phase).toBe("joining");
  });
});

describe("positive GET consumes the accept intent (F-T-015-202)", () => {
  it("joins once and sends no end when the held POST reply arrives after a positive read", async () => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    h.media.joins[0]!.resolve(h.media.handle());
    await settle();
    expect(h.controller.snapshot().phase).toBe("active");
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.media.joins).toHaveLength(1);
    expect(h.api.of("end")).toHaveLength(0);
    expect(h.controller.snapshot().phase).toBe("active");
  });

  it("sends no end for a late POST success after a consumed intent's call was ended remotely", async () => {
    const h = makeHarness();
    const { call } = await acceptingCall(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    h.controller.handleEvent(endedEvent());
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.api.of("end")).toHaveLength(0);
  });

  it("still sends one end for a proven abandoned success when Close came before either proof", async () => {
    const h = makeHarness();
    const { call, snapshot } = await acceptingCall(h);
    h.controller.hangUp(snapshot.gen, CALL_ID);
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.api.of("end")).toHaveLength(1);
  });
});

describe("unsolicited reads while ringing (F-T-015-101)", () => {
  it("ends answeredElsewhere on a refresh read even with a positive marker and no local intent", async () => {
    const h = makeHarness();
    const call = incoming(h.clock);
    h.controller.handleEvent(ringing(call));
    h.controller.refresh();
    expect(gets(h)).toHaveLength(1);
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "answeredElsewhere" });
    expect(h.media.joins).toHaveLength(0);
    expect(h.api.tokenRequests).toHaveLength(0);
  });
});

describe("socket-open and foreground refresh of every live id", () => {
  it.each([
    ["incomingRinging", async (h: Harness) => void h.controller.handleEvent(ringing(incoming(h.clock)))],
    ["outgoingRinging", async (h: Harness) => void (await ringingOutgoing(h))],
    ["accepting", async (h: Harness) => void (await acceptingCall(h))],
    [
      "joining",
      async (h: Harness) => {
        await ringingOutgoing(h);
        h.controller.handleEvent(callEvent("call.accepted"));
      },
    ],
    [
      "active",
      async (h: Harness) => {
        await ringingOutgoing(h);
        h.controller.handleEvent(callEvent("call.accepted"));
        h.media.joins[0]!.resolve(h.media.handle());
        await settle();
      },
    ],
  ])("reads once in %s and coalesces a second trigger", async (_phase, setup) => {
    const h = makeHarness();
    await setup(h);
    h.controller.refresh();
    h.controller.refresh();
    expect(gets(h)).toHaveLength(1);
    expect(gets(h)[0]!.args).toEqual([CALL_ID]);
  });

  it("does not read when idle, starting or ended", async () => {
    const h = makeHarness();
    h.controller.refresh();
    h.controller.start("fshp_CCCCCCCCCCCCCCCCCCCCCC", FRIEND);
    h.controller.refresh();
    h.clock.advance(10_000);
    h.controller.refresh();
    expect(gets(h)).toHaveLength(0);
  });

  it("a terminal read during active tears down the live media", async () => {
    const h = makeHarness();
    const { call } = await ringingOutgoing(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    h.media.joins[0]!.resolve(h.media.handle());
    await settle();
    h.controller.refresh();
    gets(h)[0]!.resolve(view({ ...call, state: "ended" }));
    await settle();
    expect(h.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "ended" });
    expect(h.log.filter((line) => line === "media:release")).toHaveLength(1);
  });
});

describe("a conflict on a retired hang-up gets one corrective read", () => {
  it("corrects a caller's cancel to end when the call turns out accepted", async () => {
    const h = makeHarness();
    const { call, snapshot } = await ringingOutgoing(h);
    h.controller.hangUp(snapshot.gen, CALL_ID);
    h.api.last("cancel").reject(apiError("conflict", 409));
    await settle();
    expect(gets(h)).toHaveLength(1);
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }));
    await settle();
    expect(h.api.of("end")).toHaveLength(1);
  });

  it("never lets a callee without proof end the winner's call after a decline conflict", async () => {
    const h = makeHarness();
    const call = incoming(h.clock);
    h.controller.handleEvent(ringing(call));
    h.controller.hangUp(h.controller.snapshot().gen, CALL_ID);
    h.api.last("decline").reject(apiError("conflict", 409));
    await settle();
    gets(h)[0]?.resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.api.of("end")).toHaveLength(0);
  });

  it("does not end for a callee whose corrective read shows a losing marker", async () => {
    const h = makeHarness();
    const { call, snapshot } = await acceptingCall(h);
    h.controller.hangUp(snapshot.gen, CALL_ID);
    h.api.last("decline").reject(apiError("conflict", 409));
    await settle();
    expect(gets(h)).toHaveLength(1);
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }, false));
    await settle();
    expect(h.api.of("end")).toHaveLength(0);
  });

  it("ends for the callee when the corrective read carries a positive marker", async () => {
    const h = makeHarness();
    const { call, snapshot } = await acceptingCall(h);
    h.controller.hangUp(snapshot.gen, CALL_ID);
    h.api.last("decline").reject(apiError("conflict", 409));
    await settle();
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.api.of("end")).toHaveLength(1);
  });

  it("sends the compensating end once per retired call, whichever path asks first", async () => {
    const h = makeHarness();
    const { call, snapshot } = await acceptingCall(h);
    h.controller.hangUp(snapshot.gen, CALL_ID);
    h.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.api.of("end")).toHaveLength(1);
    h.api.last("decline").reject(apiError("conflict", 409));
    await settle();
    gets(h)[0]!.resolve(view({ ...call, state: "accepted" }, true));
    await settle();
    expect(h.api.of("end")).toHaveLength(1);
  });

  it("sends no corrective read for a failure that is not a conflict", async () => {
    const h = makeHarness();
    const { snapshot } = await ringingOutgoing(h);
    h.controller.hangUp(snapshot.gen, CALL_ID);
    h.api.last("cancel").reject(new ApiError("internal", 503));
    await settle();
    expect(gets(h)).toHaveLength(0);
  });

  it("ignores a corrective read about other participants", async () => {
    const h = makeHarness();
    const { call, snapshot } = await ringingOutgoing(h);
    h.controller.hangUp(snapshot.gen, CALL_ID);
    h.api.last("cancel").reject(apiError("conflict", 409));
    await settle();
    gets(h)[0]!.resolve(view({ ...call, callee: OTHER, state: "accepted" }));
    await settle();
    expect(h.api.of("end")).toHaveLength(0);
  });

  it("gives a busy decline no correction", async () => {
    const h = makeHarness();
    h.controller.handleEvent(ringing(incoming(h.clock)));
    h.controller.handleEvent(ringing(incoming(h.clock, { id: "call_EEEEEEEEEEEEEEEEEEEEEE" })));
    h.api.last("decline").reject(apiError("conflict", 409));
    await settle();
    expect(gets(h)).toHaveLength(0);
  });
});
