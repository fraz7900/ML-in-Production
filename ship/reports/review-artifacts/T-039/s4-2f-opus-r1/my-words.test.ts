/**
 * T-039 S4.2f: two phones, each with the test screen's own parts mounted as the app mounts them (`HarnessCall` with the
 * app's `CallLayer`, call screen and controller). The person's taps go through the buttons of those parts.
 */
import type { AccountId, Call, ServerEvent } from "@yaarian/shared";
import * as React from "react";
import { AppState } from "react-native";

import { createCallPanel, offerOf } from "../dev/callPanel";
import { BLOCK_MISSED_TEXT, BLOCK_UNKNOWN_TEXT, BLOCKING_TEXT, CallControls, CallNotices, HarnessCall, HEAR_AGAIN_TEXT, HEAR_LABEL, READY_TEXT, REFUSED_TEXT, STILL_CHECKING_TEXT, CHECKING_TEXT } from "../dev/HarnessCall";
import { createLineWriter } from "../dev/harnessLine";
import { createReport } from "../dev/harnessReport";
import { ApiError } from "../src/api/errors";
import { createAudioQueue } from "../src/calls/audioQueue";
import { CallController } from "../src/calls/CallController";
import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { CallOverlay } from "../src/ui/CallOverlay";
import { Button } from "../src/ui/kit";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, makeCall } from "../test-support/fixtures";
import { FakeAudioBridge, FakeCapture, FakeRoom } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred } from "../test-support/storageFakes";

const mockSockets = new Map<string, (event: ServerEvent) => void>();
jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: { token: string; onEvent: (event: ServerEvent) => void; onStatus: (status: string) => void }) => (mockSockets.set(options.token, options.onEvent), queueMicrotask(() => options.onStatus("open")), () => void mockSockets.delete(options.token)),
}));

const A = ME as AccountId;
const B = FRIEND as AccountId;
const settle = () => jest.advanceTimersByTimeAsync(0);
const wait = (seconds: number) => jest.advanceTimersByTimeAsync(seconds * 1_000);
const appState = AppState as unknown as { currentState: unknown };
let appListeners: ((state: string) => void)[] = [];

beforeEach(() => {
  jest.useFakeTimers();
  appState.currentState = "active";
  appListeners = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    appListeners.push(listener as (state: string) => void);
    return { remove: () => void (appListeners = appListeners.filter((item) => item !== listener)) } as never;
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

type Found = React.ReactElement<Record<string, unknown>>;
const findAll = (node: unknown, type: unknown): Found[] => {
  if (Array.isArray(node)) return node.flatMap((child) => findAll(child, type));
  if (!React.isValidElement(node)) return [];
  const element = node as Found;
  return [...(element.type === type ? [element] : []), ...Object.values(element.props).flatMap((value) => findAll(value, type))];
};
const textsOf = (node: unknown): string[] => {
  if (Array.isArray(node)) return node.flatMap(textsOf);
  if (typeof node === "string") return [node];
  if (!React.isValidElement(node)) return [];
  const { text, children } = (node as Found).props;
  return [...(typeof text === "string" ? [text] : []), ...textsOf(children)];
};
const press = (tree: unknown, label: string) => (findAll(tree, Button).find((item) => item.props.label === label)!.props.onPress as () => void)();

/** `order`: what reaches the other phone first when a call ends, the closed room or the event. */
async function world(order: "event" | "room" = "event") {
  let friends = true;
  let call: Call | null = null;
  let calls = 0;
  const rooms = new Map<AccountId, FakeRoom[]>([[A, []], [B, []]]);
  const publish = (to: AccountId[], event: object) => queueMicrotask(() => to.forEach((id) => mockSockets.get(id)?.({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", ...event } as ServerEvent)));
  const end = (by: AccountId, state: Call["state"], type: string) => {
    if (call === null || (call.state !== "ringing" && call.state !== "accepted")) return;
    call = { ...call, state };
    const closeRoom = () => {
      const room = rooms.get(by === A ? B : A)!.at(-1);
      if (room?.connected) room.emitDisconnected();
    };
    if (order === "room") closeRoom();
    publish([A, B], { type, callId: call.id, reason: "hangup" });
    if (order === "event") queueMicrotask(() => queueMicrotask(closeRoom));
  };
  const send = (me: AccountId) => async (spec: { path: string; body?: unknown }) => {
    if (spec.path === "/v1/calls") {
      if (!friends) throw new ApiError("not_found", 404);
      calls += 1;
      call = makeCall({ id: `${CALL_ID.slice(0, -1)}${calls}`, caller: me, callee: me === A ? B : A, ringExpiresAt: new Date(Date.now() + 60_000).toISOString() } as never);
      publish([call.callee as AccountId], { type: "call.ringing", call });
    } else if (spec.path.endsWith("/token")) {
      return { token: "jwt", serverUrl: "ws://127.0.0.1:17880", expiresAt: new Date(Date.now() + 30_000).toISOString() };
    } else if (spec.path.endsWith("/actions")) {
      const { action } = spec.body as { action: string };
      if (action === "accept") {
        call = { ...call!, state: "accepted" };
        publish([A, B], { type: "call.accepted", callId: call.id });
        return { call, acceptedByThisSession: true };
      }
      if (action === "decline") end(me, "declined", "call.declined");
      else if (action === "cancel") end(me, "cancelled", "call.cancelled");
      else end(me, "ended", "call.ended");
    }
    return { call: call!, acceptedByThisSession: undefined };
  };

  const phone = (me: AccountId) => {
    const lines: string[] = [];
    const broken = { writer: false };
    const report = createReport(
      createLineWriter((line) => {
        if (broken.writer) throw new Error("console");
        const { k, p, b, c, why, s } = JSON.parse(line.slice("YHARNESS1 ".length)) as Record<string, string | number | null>;
        lines.push([k === "tap" ? `tap ${b}` : (p ?? k), c, why ?? s].filter((word) => word !== null && word !== undefined).join(" "));
      }),
      Date.now,
    );
    const api = {
      send: async (spec: { path: string; body?: unknown; signal?: AbortSignal }): Promise<unknown> => {
        if (!spec.path.endsWith("/call-consent")) return send(me)(spec);
        const aborted = new Promise<never>((_resolve, reject) => spec.signal?.addEventListener("abort", () => reject(new ApiError("network", 0))));
        return Promise.race([api.consent(spec.signal), aborted]);
      },
      consent: async (signal?: AbortSignal) => {
        if (signal?.aborted) throw new ApiError("network", 0);
        if (!friends) throw new ApiError("not_found", 404);
        return { friendshipId: FRIENDSHIP, mine: true, mutual: true, warmedUp: true };
      },
      block: async (): Promise<void> => {
        friends = false;
        end(me, "ended", "call.ended");
      },
    };
    const log: string[] = [];
    const mic = new FakeCapture(log);
    const scope = new SessionScope({ api: api as never, bus: new EventBus() });
    const native = {
      audio: createAudioQueue(new FakeAudioBridge(log)),
      capture: mic,
      createRoom: () => (rooms.get(me)!.push(new FakeRoom(log)), rooms.get(me)!.at(-1)!),
      guard: { isInstalled: () => true, protect: () => undefined },
      sdk: { setLogLevel: () => undefined },
      // B's readings fail: the line is still written (F-T-039-1264).
      ...(me === B ? { probed: () => ({ room: null, get track(): never { throw new Error("native"); } }) } : {}),
    };
    const runtime = callRuntimeFor(scope, { selfId: me, environment: "test", native, acceptEnabled: true, captureEnabled: true })!;
    const finish = runtime.finish;
    const friendship = { id: FRIENDSHIP, friend: me === A ? B : A, friendHandle: "x", since: "" } as never;
    const session = { accountId: me, sessionToken: me, handle: "x", expiresAt: "" } as never;
    const props = { api: api as never, session, scope, wsOrigin: "ws://127.0.0.1:3000", environment: "test" as const, native, friendship, report };
    const mount = () => {
      const screen = mountShimmed(HarnessCall, props, { rerunEffects: true });
      const tree = screen.render();
      const layer = mountShimmed(CallLayer, findAll(tree, CallLayer)[0]!.props as never);
      layer.render();
      return { screen, layer, controls: findAll(tree, CallControls)[0]!.props as never };
    };
    let parts = mount();
    const overlay = () => findAll(parts.layer.render(), CallOverlay)[0];
    const controls = () => mountShimmed(CallControls, parts.controls).render();
    const notices = () => mountShimmed(CallNotices, findAll(overlay(), CallNotices)[0]!.props as never).render();
    const tap = (key: string) => {
      const shown = overlay()!;
      const actions = (shown.props.model as { actions: { key: string }[] }).actions.map((action) => action.key);
      expect(actions).toContain(key);
      (shown.props.onAction as (key: string) => void)(key);
    };
    return {
      overlay, api, scope, runtime, finish, mic, lines, broken, tap, notices,
      panel: () => (parts.controls as unknown as { panel: { subscribe: (listener: () => void) => void } }).panel,
      words: () => textsOf(controls()),
      button: () => findAll(controls(), Button)[0]?.props.label,
      call: () => press(controls(), findAll(controls(), Button)[0]!.props.label as string),
      block: () => (overlay()!.props.safety as Found).props.blockPeer as (peer: string) => Promise<string>,
      close: () => {
        if (overlay() !== undefined) tap("dismiss");
      },
      took: () => lines.splice(0),
      unmount: () => parts.screen.unmount(),
      mount: () => void (parts = mount()),
    };
  };
  const phones = { a: phone(A), b: phone(B) };
  await settle();
  return { ...phones, rooms, friends: () => friends, call: () => call };
}
type World = Awaited<ReturnType<typeof world>>;

async function connect({ a, b, rooms }: World) {
  a.call();
  await settle();
  b.tap("accept");
  await wait(1);
  for (const id of [A, B]) rooms.get(id)!.at(-1)!.setPeer(true);
  await settle();
}
const next = async ({ a, b }: World) => {
  await wait(1);
  a.close();
  b.close();
  await wait(1);
};


import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";

const boxSays = (phone: World["a"]) => safetyOutboxFor(phone.scope)!.getSnapshot().map((person) => person.requests.map((request) => request.kind));

test("1521: a Block that failed after Close: do the sentence and the red box agree?", async () => {
  const w = await world();
  await connect(w);
  w.b.api.block = () => new Promise((_resolve, reject) => setTimeout(() => reject(new ApiError("network", 0)), 2_000));
  void w.b.block()(A);
  w.b.close();
  await wait(6);
  // The box: "We don't know if this person is blocked. Try again."
  expect([w.b.words().includes(BLOCK_MISSED_TEXT), boxSays(w.b)]).toEqual([true, []]);
});

test("1521: the 30 s are over and the request is still on its way: 'did not arrive' is said, and then it arrives", async () => {
  const w = await world();
  await connect(w);
  w.b.api.block = () => new Promise((_resolve, reject) => setTimeout(() => reject(new ApiError("network", 0)), 30_000));
  void w.b.block()(A);
  w.b.close();
  await wait(34);
  const said = w.b.words();
  mockSockets.get(B)!({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "block.applied", accountId: A } as never);
  await settle();
  expect([said.includes(BLOCK_MISSED_TEXT), w.b.words()]).toEqual([false, [REFUSED_TEXT]]);
});

test("1522: the cable is out after a Block: does the screen say so?", async () => {
  const w = await world();
  await connect(w);
  w.b.api.consent = async () => {
    throw new ApiError("network", 0);
  };
  w.b.api.block = async () => {
    throw new ApiError("network", 0);
  };
  await w.b.block()(A);
  w.b.close();
  await wait(60);
  // What can be tapped while this sentence stands there: nothing (the call screen with Block is closed, the box is empty).
  expect([w.b.button(), boxSays(w.b), w.b.overlay()]).toEqual([undefined, [], undefined]);
  expect(w.b.words()).toEqual([STILL_CHECKING_TEXT]);
});

test("1523: after a Block that did not arrive, the other phone is still in the call; Call again from here", async () => {
  const w = await world();
  await connect(w);
  w.b.api.block = async () => {
    throw new ApiError("network", 0);
  };
  await w.b.block()(A);
  w.b.close();
  await wait(5);
  const other = w.a.runtime.controller.snapshot().phase;
  const microphone = w.a.mic.tracks[0]!.live;
  const state = (w.call() as { state: string }).state;
  console.info("the other phone:", other, "its microphone:", microphone, "the call on the server:", state, "B offers:", w.b.button());
  expect([other, microphone, state]).toEqual(["ended", false, "ended"]);
});

test("a Report that was sent is no Block", async () => {
  const w = await world();
  safetyOutboxFor(w.a.scope)!.sent({ kind: "report", report: { targetAccountId: B, context: "call", category: "other" } } as never);
  await settle();
  expect([w.a.words(), w.a.button()]).toEqual([[READY_TEXT], "Call"]);
});
