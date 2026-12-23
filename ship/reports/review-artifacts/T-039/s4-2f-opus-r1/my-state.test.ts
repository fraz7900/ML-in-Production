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

/** Question 2: a screen built anew in every phase gives the same end as one that stayed. */
const PHASES = ["calling", "accepted", "connected", "ended", "closed", "blocking", "blocked", "failed", "missed"] as const;
async function run(at: (typeof PHASES)[number] | null, order: "event" | "room") {
  const w = await world(order);
  const { a, b, rooms } = w;
  const swap = async (phase: (typeof PHASES)[number]) => {
    if (phase !== at) return void (await jest.advanceTimersByTimeAsync(400));
    a.unmount();
    await jest.advanceTimersByTimeAsync(400);
    a.mount();
  };
  const seen: unknown[] = [];
  const note = (what: string) => seen.push([what, a.words(), a.button(), a.mic.tracks.map((track) => track.live)]);
  a.call();
  await settle();
  await swap("calling");
  b.tap("accept");
  await settle();
  await swap("accepted");
  await wait(1);
  for (const id of [A, B]) rooms.get(id)!.at(-1)!.setPeer(true);
  await settle();
  await swap("connected");
  await wait(2);
  note("talking");
  a.tap("hangup");
  await settle();
  await swap("ended");
  await wait(1);
  a.close();
  b.close();
  await wait(1);
  note("after End");
  await swap("closed");
  await wait(1);
  await connect(w);
  const [answer, answer2] = [deferred<void>(), deferred<void>()];
  const real = a.api.block;
  a.api.block = () => answer.promise;
  const sending = a.block()(B);
  a.close();
  await swap("blocking");
  await wait(4);
  note("blocking");
  const consent = a.api.consent;
  a.api.consent = async () => {
    throw new ApiError("network", 0);
  };
  answer.reject(new ApiError("network", 0));
  await sending;
  await wait(4);
  await swap("failed");
  await wait(1);
  note("failed, no answers");
  a.api.consent = consent;
  await wait(4);
  note("missed");
  await swap("missed");
  await wait(4);
  note("missed later");
  a.api.block = () => answer2.promise.then(real);
  const again = safetyOutboxFor(a.scope)!.retry(B, (peer) => a.runtime.controller.blockPeer(peer));
  await wait(1);
  note("trying again");
  answer2.resolve();
  await again;
  await swap("blocked");
  await wait(4);
  note("blocked");
  return { seen, lines: a.took() };
}
test.each(["event", "room"] as const)("a new screen in each phase changes neither words, button, microphone nor lines (%s first)", async (order) => {
  const plain = await run(null, order);
  console.info(JSON.stringify(plain, null, 1));
  const differences: unknown[] = [];
  for (const phase of PHASES) {
    const other = await run(phase, order);
    if (JSON.stringify(other) !== JSON.stringify(plain)) differences.push([phase, other]);
  }
  expect(differences).toEqual([]);
});

test("two sessions one after the other on the same phone: nothing of the first reaches the second", async () => {
  const first = await world();
  await connect(first);
  press(first.a.notices(), HEAR_LABEL);
  await first.a.block()(B);
  await next(first);
  expect(first.a.words()).toEqual([REFUSED_TEXT]);
  first.a.scope.close();
  first.a.unmount();
  const second = await world();
  expect([second.a.words(), second.a.button()]).toEqual([[READY_TEXT], "Call"]);
  await connect(second);
  expect(textsOf(second.a.notices())).toEqual(["0:00", HEAR_LABEL].filter((text) => textsOf(second.a.notices()).includes(text)));
  expect(textsOf(second.a.notices())).not.toContain("Noted.");
});

test("a Block that no one ever answers does not keep Call away for ever", async () => {
  const w = await world();
  await connect(w);
  // as the app's client: given up after 30 s, the request itself runs on
  w.a.api.block = () => new Promise((_resolve, reject) => setTimeout(() => reject(new ApiError("network", 0)), 30_000));
  void w.a.block()(B);
  w.a.close();
  await wait(29);
  expect([w.a.words(), w.a.button()]).toEqual([[BLOCKING_TEXT], undefined]);
  await wait(5);
  expect([w.a.words(), w.a.button()]).toEqual([[READY_TEXT, BLOCK_MISSED_TEXT], "Call again"]);
  console.info("the box says beside it:", JSON.stringify(safetyOutboxFor(w.a.scope)!.getSnapshot()));
  // The server applies it at 40 s after all.
  mockSockets.get(A)!({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "block.applied", accountId: B } as never);
  await settle();
  expect([w.a.words(), w.a.button()]).toEqual([[REFUSED_TEXT], undefined]);
});

test("a Block that is confirmed only late: which lines stand there?", async () => {
  const w = await world();
  await connect(w);
  w.a.api.block = () => new Promise((_resolve, reject) => setTimeout(() => reject(new ApiError("network", 0)), 30_000));
  void w.a.block()(B);
  await wait(31);
  mockSockets.get(A)!({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "block.applied", accountId: B } as never);
  await wait(4);
  console.info("late Block lines:", JSON.stringify(w.a.took()));
});

test("the screen goes in the background during a ring and while connecting: nothing goes on, nobody is accepted", async () => {
  for (const when of ["ring", "connecting"] as const) {
    appState.currentState = "active";
    const w = await world();
    w.a.call();
    await settle();
    if (when === "connecting") w.b.tap("accept");
    appState.currentState = "background";
    w.b.unmount();
    await settle();
    expect([when, w.b.runtime.controller.snapshot().phase, w.b.mic.tracks.some((track) => track.live)]).toEqual([when, "ended", false]);
  }
});

test("in the background with the screen still there, the call goes on; back again it is as before", async () => {
  const w = await world();
  await connect(w);
  appState.currentState = "background"; // a permission question, another app for a moment
  appListeners.forEach((listener) => listener("background"));
  await wait(3);
  appState.currentState = "active";
  appListeners.forEach((listener) => listener("active"));
  await wait(1);
  expect([w.a.mic.tracks[0]!.live, textsOf(w.a.notices()).slice(0, 1)]).toEqual([true, ["0:04"]]);
});
