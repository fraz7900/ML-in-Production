import type { Call } from "@yaarian/shared";

import { ApiError } from "../src/api/errors";
import { CallController } from "../src/calls/CallController";
import type { CallView } from "../src/calls/callApi";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, makeCall } from "../test-support/fixtures";

const accepted = (call: Call): CallView => ({ ...call, state: "accepted", acceptedByThisSession: true });
const event = { v: 1, eventId: `evt_${"E".repeat(22)}` } as const;
const otherId = `call_${"B".repeat(22)}`;
const tick = async () => {
  await jest.advanceTimersByTimeAsync(0);
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function harness(acceptEnabled = true) {
  const ringing = makeCall();
  const incoming = makeCall({ caller: FRIEND, callee: ME });
  const api = {
    create: jest.fn<Promise<CallView>, [string]>().mockResolvedValue(ringing),
    get: jest.fn<Promise<CallView>, [string, AbortSignal?]>().mockResolvedValue(ringing),
    action: jest.fn<Promise<CallView>, [string, "accept" | "end" | "decline" | "cancel"]>().mockResolvedValue(ringing),
    block: jest.fn<Promise<void>, [string]>().mockResolvedValue(undefined),
  };
  const media = { start: jest.fn(), stop: jest.fn(), mute: jest.fn(), speaker: jest.fn() };
  const makeMedia = jest.fn(() => media);
  const c = new CallController({ me: ME, api, makeMedia, acceptEnabled });
  return {
    c, api, media, makeMedia, ringing, incoming,
    ring: () => c.event({ ...event, type: "call.ringing", call: incoming }),
    accept: () => c.accept(c.getSnapshot().gen),
    start: () => c.start(FRIEND, FRIENDSHIP),
    close: () => c.hangUp(c.getSnapshot().gen),
    expectEnd: (reason: string) => expect(c.getSnapshot()).toMatchObject({ phase: "ended", reason }),
  };
}

beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse(makeCall().createdAt) });
});
afterEach(() => { jest.useRealTimers(); });

it.each(["event", "GET"])("an unsolicited accepted %s ends a callee ring without media", async (source) => {
  const h = harness();
  h.ring();
  h.c.event({ ...event, type: "call.accepted", callId: otherId });
  expect(h.c.getSnapshot().phase).toBe("incomingRinging");
  if (source === "event") h.c.event({ ...event, type: "call.accepted", callId: CALL_ID });
  else {
    h.api.get.mockResolvedValue(accepted(h.incoming));
    h.c.refresh();
    await tick();
  }
  h.expectEnd("answeredElsewhere");
  expect(h.makeMedia).not.toHaveBeenCalled();
});

it("keeps Accept disabled by default through the rollout switch, leaving Decline available", () => {
  const h = harness(false);
  h.ring();
  h.accept();
  expect(h.c.getSnapshot().phase).toBe("incomingRinging");
  expect(h.api.action).not.toHaveBeenCalled();
  h.close();
  expect(h.api.action).toHaveBeenCalledWith(CALL_ID, "decline");
});

it.each([
  ["ID", { id: otherId }], ["caller", { caller: ME }],
  ["callee", { callee: FRIEND }], ["friendship", { friendshipId: "fshp_ZZZZZZZZZZZZZZZZZZZZZZ" }],
  ["state", { state: "ringing" }],
] as const)("rejects a mismatched accept %s even with positive proof", async (_field, change) => {
  const h = harness();
  h.ring();
  h.api.action.mockResolvedValue({ ...accepted(h.incoming), ...change });
  h.accept();
  await tick();
  h.expectEnd("invalid_response");
  expect(h.api.action.mock.calls).toEqual([[CALL_ID, "accept"]]);
  expect(h.makeMedia).not.toHaveBeenCalled();
});

it.each([true, false, undefined])("uses the accept marker %s only on the live local intent", async (proof) => {
  const h = harness();
  h.ring();
  h.api.action.mockResolvedValue({ ...accepted(h.incoming), acceptedByThisSession: proof });
  h.accept();
  await tick();
  if (proof) {
    expect(h.c.getSnapshot().phase).toBe("joining");
    expect(h.makeMedia).toHaveBeenCalledTimes(1);
  } else {
    h.expectEnd("answeredElsewhere");
    expect(h.makeMedia).not.toHaveBeenCalled();
  }
});

it.each([true, false])("expires accepting before dismissal and cleans only proven late success (%s)", async (proof) => {
  const h = harness();
  const late = deferred<CallView>();
  h.api.action.mockReturnValueOnce(late.promise);
  h.api.get.mockResolvedValue(h.incoming);
  h.ring();
  h.accept();
  const gen = h.c.getSnapshot().gen;
  await jest.advanceTimersByTimeAsync(59_999);
  expect(h.c.getSnapshot().phase).toBe("accepting");
  await jest.advanceTimersByTimeAsync(1);
  h.expectEnd("expired");
  expect(h.c.getSnapshot().gen).toBeGreaterThan(gen);
  h.close();
  late.resolve({ ...accepted(h.incoming), acceptedByThisSession: proof });
  await tick();
  expect(h.makeMedia).not.toHaveBeenCalled();
  expect(h.api.action.mock.calls).toEqual(proof ? [[CALL_ID, "accept"], [CALL_ID, "end"]] : [[CALL_ID, "accept"]]);
});

it.each(["quiet_hours", "no_mutual_consent"] as const)("ends eligibility refusal %s immediately without GET", async (code) => {
  const h = harness();
  h.ring();
  h.api.action.mockRejectedValueOnce(new ApiError(code, 409));
  h.accept();
  await tick();
  h.expectEnd(code);
  expect(h.api.get).not.toHaveBeenCalled();
  expect(h.makeMedia).not.toHaveBeenCalled();
});

it.each([
  ["conflict", "accepted", "answeredElsewhere"],
  ["conflict", "cancelled", "cancelled"],
  ["ring_expired", "expired", "expired"],
] as const)("reconciles a %s before polling with no accepted hint (%s)", async (code, state, reason) => {
  const h = harness();
  h.ring();
  h.api.action.mockRejectedValueOnce(new ApiError(code, 409));
  h.api.get.mockResolvedValue(state === "accepted"
    ? { ...h.incoming, state, acceptedByThisSession: false }
    : { ...h.incoming, state });
  h.accept();
  await tick();
  h.expectEnd(reason);
  expect(h.api.get).toHaveBeenCalledTimes(1);
  expect(h.api.action.mock.calls).toEqual([[CALL_ID, "accept"]]);
  expect(h.makeMedia).not.toHaveBeenCalled();
});

it("owes a fresh read after a 503 even with a GET in flight", async () => {
  const h = harness();
  const old = deferred<CallView>();
  h.ring();
  h.api.get.mockReturnValueOnce(old.promise).mockResolvedValueOnce(accepted(h.incoming));
  h.api.action.mockRejectedValueOnce(new ApiError("internal", 503));
  h.accept();
  h.c.refresh();
  await tick();
  expect(h.api.get).toHaveBeenCalledTimes(1);
  old.resolve(h.incoming);
  await tick();
  expect(h.api.get).toHaveBeenCalledTimes(2);
  expect(h.c.getSnapshot().phase).toBe("joining");
  expect(h.api.action.mock.calls).toEqual([[CALL_ID, "accept"]]);
});

it("consumes a positive poll once and suppresses the late positive POST", async () => {
  const h = harness();
  const late = deferred<CallView>();
  h.api.action.mockReturnValueOnce(late.promise);
  h.api.get.mockResolvedValue(accepted(h.incoming));
  h.ring();
  h.accept();
  await jest.advanceTimersByTimeAsync(2_000);
  late.resolve(accepted(h.incoming));
  await tick();
  expect(h.makeMedia).toHaveBeenCalledTimes(1);
  expect(h.api.action.mock.calls).toEqual([[CALL_ID, "accept"]]);
});

it("joins once on the bound caller's accepted GET without reconnect or event", async () => {
  const h = harness();
  h.api.get.mockResolvedValue({ ...h.ringing, state: "accepted" });
  h.start();
  await tick();
  expect(h.c.getSnapshot().phase).toBe("outgoingRinging");
  await jest.advanceTimersByTimeAsync(2_000);
  expect(h.c.getSnapshot().phase).toBe("joining");
  h.c.event({ ...event, type: "call.accepted", callId: CALL_ID });
  expect(h.makeMedia).toHaveBeenCalledTimes(1);
});

it("preserves the captured call deadline even when a timer callback is delayed", async () => {
  const h = harness();
  const late = deferred<CallView>();
  h.api.create.mockReturnValueOnce(late.promise);
  h.start();
  jest.setSystemTime(Date.now() + 10_000);
  late.resolve(h.ringing);
  await tick();
  h.expectEnd("expired");
  expect(h.api.action.mock.calls).toEqual([[CALL_ID, "cancel"]]);
});

it.each(["incoming", "outgoing"])("expires %s ringing at equality without WebSocket delivery", async (direction) => {
  const h = harness();
  if (direction === "incoming") h.ring();
  else {
    h.start();
    await tick();
  }
  await jest.advanceTimersByTimeAsync(59_999);
  expect(h.c.getSnapshot().phase).toBe(`${direction}Ringing`);
  await jest.advanceTimersByTimeAsync(1);
  h.expectEnd("expired");
});

it.each(["caller", "callee", "accepted"])("hangs up according to authoritative state (%s)", async (role) => {
  const h = harness();
  if (role === "callee") h.ring();
  else {
    h.start();
    await tick();
  }
  if (role === "accepted") h.c.event({ ...event, type: "call.accepted", callId: CALL_ID });
  h.close();
  expect(h.api.action).toHaveBeenCalledWith(CALL_ID, { caller: "cancel", callee: "decline", accepted: "end" }[role]);
});

it("gives buffered terminal evidence precedence and cancels only the matching busy ring", async () => {
  const h = harness();
  const late = deferred<CallView>();
  h.api.create.mockReturnValueOnce(late.promise);
  h.start();
  h.c.event({ ...event, type: "call.ringing", call: { ...h.incoming, id: otherId } });
  h.c.event({ ...event, type: "call.accepted", callId: CALL_ID });
  h.c.event({ ...event, type: "call.ended", callId: CALL_ID, reason: "hangup" });
  late.resolve({ ...h.ringing, state: "accepted" });
  await tick();
  h.expectEnd("hangup");
  expect(h.makeMedia).not.toHaveBeenCalled();
  expect(h.api.action.mock.calls).toEqual([[otherId, "decline"]]);
});

it("aborts refresh on teardown, fences ignored abort and sends nothing after destruction", async () => {
  const h = harness();
  const late = deferred<CallView>();
  h.api.create.mockReturnValueOnce(late.promise);
  h.start();
  h.c.close();
  late.resolve(h.ringing);
  await tick();
  expect(h.api.action).not.toHaveBeenCalled();
  const fresh = harness();
  fresh.ring();
  fresh.api.get.mockReturnValueOnce(new Promise(() => undefined));
  fresh.c.refresh();
  const signal = fresh.api.get.mock.calls[0]?.[1];
  expect(signal?.aborted).toBe(false);
  fresh.close();
  expect(signal?.aborted).toBe(true);
});

it("stops media before blocking and fences a stale Block result", async () => {
  const h = harness();
  const block = deferred<void>();
  h.start();
  await tick();
  h.c.event({ ...event, type: "call.accepted", callId: CALL_ID });
  let stopsAtDispatch = 0;
  h.api.block.mockImplementationOnce(async () => {
    stopsAtDispatch = h.media.stop.mock.calls.length;
    return block.promise;
  });
  const result = h.c.block(FRIEND);
  expect(stopsAtDispatch).toBe(1);
  h.expectEnd("blocked");
  const newer = makeCall({ id: otherId });
  h.api.create.mockResolvedValueOnce(newer);
  h.start();
  await tick();
  block.resolve(undefined);
  await expect(result).resolves.toBe(false);
  expect(h.c.getSnapshot()).toMatchObject({ phase: "outgoingRinging", call: newer });
});

it("applies a matching block event by peer and does not need call.ended", async () => {
  const h = harness();
  h.start();
  await tick();
  h.c.event({ ...event, type: "call.accepted", callId: CALL_ID });
  h.c.event({ ...event, type: "block.applied", accountId: ME });
  expect(h.media.stop).not.toHaveBeenCalled();
  h.c.event({ ...event, type: "block.applied", accountId: FRIEND });
  h.expectEnd("blocked");
  expect(h.media.stop).toHaveBeenCalledTimes(1);
});

it("ends an accepted call after local media failure but only once", async () => {
  const h = harness();
  h.start();
  await tick();
  h.c.event({ ...event, type: "call.accepted", callId: CALL_ID });
  const callbacks = h.media.start.mock.calls[0]?.[0];
  callbacks.failed("connection_lost");
  callbacks.failed("connection_lost");
  h.expectEnd("connection_lost");
  expect(h.api.action.mock.calls).toEqual([[CALL_ID, "end"]]);
});
