// T-041 S7 P2b: the call screen of a practice call. Its name and times, and no profile or friends read at any end.
import type * as React from "react";

import { ApiClient } from "../src/api/client";
import { createAudioQueue } from "../src/calls/audioQueue";
import { callRuntimeFor } from "../src/calls/callScope";
import { PRACTICE_JOIN_LIMIT_MS, type PracticeJoin } from "../src/calls/CallController";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { FakeClock, blockEvent, endedEvent, settle } from "../test-support/callFakes";
import { CALL_ID, FRIEND, ME, TOKEN, jsonResponse } from "../test-support/fixtures";
import { FakeAudioBridge, FakeCapture, FakeRoom } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

/** A reply's body is read over real event-loop turns, not only microtasks. The call's own clock is the fake one. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

const REQUEST_ID =`treq_${"T".repeat(22)}`;
const CALL = {
  id: CALL_ID, kind: "practice", requestId: REQUEST_ID, caller: FRIEND, callee: ME, language: "ur",
  state: "accepted", createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z",
} as const;

function world() {
  const clock = new FakeClock();
  const paths: string[] = [];
  let refuseToken = false;
  let blockStatus = 204;
  const fetchImpl = (async (url: string) => {
    const path = new URL(url).pathname;
    paths.push(path);
    if (path === "/v1/blocks") return new Response(null, { status: blockStatus });
    if (!path.endsWith("/token")) return jsonResponse(CALL);
    if (refuseToken) return jsonResponse({ error: "not_accepted" }, 403);
    return jsonResponse({ token: "aaa.bbb.ccc", serverUrl: "wss://lk.example.invalid", expiresAt: new Date(Date.now() + 30_000).toISOString() }); // the adapter reads the real clock
  }) as unknown as typeof fetch;
  const api = new ApiClient({ baseUrl: "https://api.example.invalid", getToken: () => TOKEN, fetchImpl });
  const scope = new SessionScope({ api, bus: new EventBus() });
  const log: string[] = [];
  const room = new FakeRoom(log);
  const bridge = new FakeAudioBridge(log);
  const native = {
    audio: createAudioQueue(bridge),capture: new FakeCapture(log), createRoom: () => room,
    guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined },
  };
  const options = { selfId: ME, environment: "test" as const, native, now: clock.now, setTimer: clock.setTimer };
  const runtime = callRuntimeFor(scope, options)!;
  const { controller } = runtime;
  /** One new mount is a call screen that the phone has just built. */
  const title = () => {
    const mounted = mountShimmed(CallLayer, { scope, api: scope.api, friends: [], ...options } as never);
    return (mounted.render() as React.ReactElement<{ model: { title: string } }> | null)?.props.model.title ?? null;
  };
  const connected = jest.fn();
  const join = (changes: Partial<PracticeJoin> = {}) =>
    controller.joinPractice({ call: CALL, request: { id: REQUEST_ID, requester: FRIEND, recipient: ME }, peerName: "sam", onConnected: connected, onOver: jest.fn(), ...changes });
  const hangUp = () => controller.hangUp(controller.snapshot().gen, controller.snapshot().callId);
  return { clock, bridge, scope, options, room, controller, paths, title, join, connected, hangUp, refuse: () => (refuseToken = true), refuseBlock: () => (blockStatus = 503) };
}

describe("the name and the times of a practice call", () => {
  it("shows the name it was joined with, also on a screen built after the end, and forgets it on Close", async () => {
    const t = world();
    t.join();
    expect(t.title()).toBe("sam");
    await flush(); // connected: only then does an end leave a screen
    t.hangUp();
    expect(t.title()).toBe("sam");
    t.controller.dismiss(t.controller.snapshot().gen);
    t.join({ peerName: null });
    expect(t.title()).toBe("Someone");
  });

  it("has the server's two times as they came, also when the call has ended", async () => {
    const t = world();
    t.join();
    const practice = { createdAt: CALL.createdAt, endsAt: CALL.endsAt, peerName: "sam" };
    expect(t.controller.snapshot().practice).toEqual(practice);
    await flush();
    t.hangUp();
    expect(t.controller.snapshot()).toMatchObject({ phase: "ended", practice });
  });
});

describe("a Block pressed while connecting that the server refuses", () => {
  it("is kept in the box, as no call screen is left to say it", async () => {
    const t = world();
    t.refuseBlock();
    t.join();
    const mounted = mountShimmed(CallLayer, { scope: t.scope, api: t.scope.api, friends: [], ...t.options } as never);
    const shown = mounted.render() as React.ReactElement<{ safety: React.ReactElement<{ blockPeer(id: string): Promise<string> }> }>;
    await expect(shown.props.safety.props.blockPeer(FRIEND)).resolves.toBe("failed");
    expect(t.controller.snapshot().phase).toBe("idle");
    expect(safetyOutboxFor(t.scope)!.getSnapshot()).toHaveLength(1);
  });
});

describe("the whole join has a limit", () => {
  it("an audio start that never returns: after 20 s one End, no screen, over", async () => {
    const t = world();
    t.bridge.start = () => new Promise(() => undefined);
    const over = jest.fn();
    t.join({ onOver: over });
    t.clock.advance(PRACTICE_JOIN_LIMIT_MS - 1);
    await flush();
    expect(t.title()).toBe("sam");
    expect(over).not.toHaveBeenCalled();
    t.clock.advance(1);
    await flush();
    expect(PRACTICE_JOIN_LIMIT_MS).toBe(20_000);
    expect(over.mock.calls).toEqual([[false]]);
    expect(t.title()).toBeNull();
    expect(t.paths).toEqual([`/v1/calls/${CALL_ID}/actions`]);
    expect(t.connected).not.toHaveBeenCalled();
  });
});

describe("no end of a practice call reads a profile or the friends", () => {
  type World = ReturnType<typeof world>;
  it.each([
    ["the server ends it", (t: World) => t.scope.bus.publish(endedEvent() as never)],
    ["End call", (t: World) => t.hangUp()],
    ["a block from elsewhere", (t: World) => t.scope.bus.publish(blockEvent(FRIEND) as never)],
    ["Block is pressed", (t: World) => void t.controller.blockPeer(FRIEND)],
    ["the room is lost", (t: World) => t.room.emitDisconnected()],
    ["sign-out", (t: World) => t.scope.close()],
  ])("%s, after it was connected", async (_name, end) => {
    const t = world();
    t.join();
    t.title();
    await flush();
    expect(t.connected).toHaveBeenCalledTimes(1);
    end(t);
    await flush();
    t.title();
    await settle();
    expect(t.paths).toContain(`/v1/calls/${CALL_ID}/token`);
    expect(t.paths.filter((path) => !path.startsWith(`/v1/calls/${CALL_ID}`) && path !== "/v1/blocks")).toEqual([]);
  });

  it("the token is refused", async () => {
    const t = world();
    t.refuse();
    t.join();
    t.title();
    await flush();
    expect(t.title()).toBeNull();
    expect(t.paths).toEqual([`/v1/calls/${CALL_ID}/token`]);
  });
});
