/**
 * T-039 S4.2f: two phones, each with the test screen's own parts mounted as the app mounts them (`HarnessCall` with the
 * app's `CallLayer`, call screen and controller). The person's taps go through the buttons of those parts.
 */
import type { AccountId, Call, ServerEvent } from "@yaarian/shared";
import * as React from "react";
import { AppState } from "react-native";

import { HarnessPairing } from "../dev/CallHarness";
import { blockAnswered, blockSent, callBegan, memoryFor } from "../dev/callMemory";
import { createCallPanel, offerOf } from "../dev/callPanel";
import { pairPhones } from "../dev/pairing";
import { BLOCK_CABLE_TEXT, BLOCK_MISSED_TEXT, BLOCK_UNKNOWN_TEXT, BLOCKING_TEXT, CallControls, CallNotices, HarnessCall, HEAR_AGAIN_TEXT, HEAR_LABEL, READY_TEXT, REFUSED_TEXT, STILL_CHECKING_TEXT, CHECKING_TEXT } from "../dev/HarnessCall";
import { createLineWriter } from "../dev/harnessLine";
import { createReport } from "../dev/harnessReport";
import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { createAudioQueue } from "../src/calls/audioQueue";
import { CallController } from "../src/calls/CallController";
import { callRuntimeFor } from "../src/calls/callScope";
import type { NativeCallDeps } from "../src/calls/nativeBridges";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { CallOverlay } from "../src/ui/CallOverlay";
import { Button } from "../src/ui/kit";
import { SafetyNotices } from "../src/ui/SafetyNotices";
import { SafetyOutbox, safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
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
  connectEvents: (options: { token: string; onEvent: (event: ServerEvent) => void }) => (mockSockets.set(options.token, options.onEvent), () => undefined),
}));

const A = ME as AccountId;
const B = FRIEND as AccountId;
const BOX = "We don't know if this person is blocked. Try again.";
// The screen's own factory runs; only what stands under it (the SDK and Android's parts) is a stand-in.
jest.mock("livekit-client", () => ({ setLogLevel: jest.fn(), Room: class {} }));
jest.mock("@livekit/react-native", () => ({}));
jest.mock("../src/calls/fetchGuard", () => ({ ...jest.requireActual<object>("../src/calls/fetchGuard"), installFetchGuard: () => ({}) }));
jest.mock("../src/calls/nativeBridges", () => ({
  ...jest.requireActual<object>("../src/calls/nativeBridges"),
  createAndroidDevNative: () => ({ capture: { requestPermission: jest.fn(), acquire: async () => ({ live: true }) } }),
}));
jest.mock("../dev/pairing", () => ({ pairPhones: jest.fn() }));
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
  const publish = (to: AccountId[], event: object) => queueMicrotask(() => to.forEach((id) => mockSockets.get(id)!({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", ...event } as ServerEvent)));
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
      lateSuccess: new Set<(request: unknown) => void>(),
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
    /** The words of the red safety box, wherever it stands; "" when there is none. */
    const box = () => {
      const call = overlay();
      const tree = call === undefined ? parts.layer.render() : call.props.notices;
      const inner = findAll(tree, CallNotices)[0];
      const shown = findAll(inner === undefined ? undefined : mountShimmed(CallNotices, inner.props as never).render(), SafetyNotices)[0];
      return shown === undefined ? "" : textsOf(mountShimmed(SafetyNotices, shown.props as never).render()).join("");
    };
    return {
      api, scope, runtime, finish, mic, lines, broken, tap, notices, box, controls,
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
  return { ...phones, rooms };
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

test.each(["event", "room"] as const)("F-T-039-1365, 1388: every line of both phones over six calls and a Block (%s first)", async (order) => {
  const w = await world(order);
  const { a, b, rooms } = w;
  const took = () => ({ a: a.took(), b: b.took() });
  /** What the other phone says of an end that was not its own. */
  const far = order === "event" ? "remote" : "lost";
  const talk = (c: number) => [`connecting ${c}`, `connected ${c}`];

  await connect(w); // a good call with a short drop; End on A
  rooms.get(A)!.at(-1)!.setPeer(false);
  await wait(3);
  rooms.get(A)!.at(-1)!.setPeer(true);
  await wait(3);
  a.tap("hangup");
  await settle();
  expect(took()).toEqual({
    a: ["tap call", "calling 1", ...talk(1), "reading 1 5", "tap end 1", "ended 1 local", "reading 1 6"],
    b: ["ringing 1", "tap accept 1", ...talk(1), "reading 1 5", `ended 1 ${far}`, "reading 1 6"],
  });
  await next(w);

  await connect(w); // End on B
  b.tap("hangup");
  await settle();
  expect(took()).toEqual({
    a: ["tap call 1", "calling 2", ...talk(2), `ended 2 ${far}`, "reading 2 0"],
    b: ["ringing 2", "tap accept 2", ...talk(2), "tap end 2", "ended 2 local", "reading 2 0"],
  });
  await next(w);

  a.call(); // nobody answers
  await wait(70);
  expect(took()).toEqual({ a: ["tap call 2", "calling 3", "ended 3 missed"], b: ["ringing 3", "ended 3 missed"] });

  await connect(w); // straight from the ring that ran out; then A loses its connection
  rooms.get(A)!.at(-1)!.emitDisconnected();
  await wait(1);
  expect(took()).toEqual({
    a: ["tap call 3", "calling 4", ...talk(4), "ended 4 lost", "reading 4 0"],
    b: ["ringing 4", "tap accept 4", ...talk(4), `ended 4 ${far}`, "reading 4 0"],
  });
  await next(w);

  a.call(); // B declines
  await settle();
  b.tap("decline");
  await settle();
  expect(took()).toEqual({ a: ["tap call 4", "calling 5", "ended 5 refused"], b: ["ringing 5", "tap end 5", "ended 5 local"] });
  await next(w);

  a.call(); // A cancels
  await settle();
  a.tap("cancel");
  await settle();
  expect(took()).toEqual({ a: ["tap call 5", "calling 6", "tap end 6", "ended 6 local"], b: ["ringing 6", "ended 6 remote"] });
  await next(w);

  await connect(w); // Block on A
  await a.block()(B);
  await wait(1);
  expect(took()).toEqual({
    a: ["tap call 6", "calling 7", ...talk(7), "tap block 7", "ended 7 local", "reading 7 0", "blocked 7"],
    b: ["ringing 7", "tap accept 7", ...talk(7), `ended 7 ${far}`, "reading 7 0"],
  });
  await next(w);
  for (const phone of [a, b]) {
    expect([phone.button(), phone.words().includes(REFUSED_TEXT), phone.mic.tracks.some((track) => track.live)]).toEqual([undefined, true, false]);
  }
});

test("F-T-039-1381: with a line writer that throws, Accept, End and Block still reach the controller", async () => {
  const w = await world();
  const { a, b } = w;
  a.broken.writer = b.broken.writer = true;
  a.panel().subscribe(() => {
    throw new Error("a screen's listener");
  });
  await connect(w);
  expect([a.mic.tracks[0]!.live, b.mic.tracks[0]!.live]).toEqual([true, true]);
  a.tap("hangup");
  expect(a.mic.tracks[0]!.live).toBe(false);
  await next(w);
  await connect(w);
  const sent = jest.spyOn(a.api, "block");
  await a.block()(B);
  expect([a.mic.tracks[1]!.live, sent.mock.calls.length]).toEqual([false, 1]);
});

test("F-T-039-1382: a Block that throws inside gives its count back, and the server is asked at once", async () => {
  jest.spyOn(CallController.prototype, "blockPeer").mockRejectedValue(new Error("inside"));
  const { a } = await world();
  expect(await a.runtime.controller.blockPeer(B)).toBe("failed");
  await settle(); // no poll: the answer that began after the failure
  expect([a.words(), a.button()]).toEqual([[BLOCK_UNKNOWN_TEXT], undefined]); // F-T-039-1542: what failed inside is not known
  const before = a.runtime.controller.blockPeer;
  createCallPanel({ api: a.api as never, runtime: a.runtime, friendship: null }).start()();
  expect(a.runtime.controller.blockPeer).toBe(before); // F-T-039-1365: a stopped panel gives it back
});

test("F-T-039-1383, 1364: Blocking, then refused and so not arrived, and the good end only on the server's word", async () => {
  const w = await world();
  const { a } = w;
  await connect(w);
  const answer = deferred<void>();
  a.api.block = () => answer.promise;
  const done = a.block()(B);
  a.close();
  await wait(4); // a poll says "mutual" meanwhile
  expect([a.words(), a.button()]).toEqual([[BLOCKING_TEXT], undefined]);
  const held = deferred<never>();
  const consent = a.api.consent;
  a.api.consent = () => held.promise;
  await wait(3); // this read is under way when the Block fails
  a.api.consent = consent;
  answer.reject(new ApiError("rate_limited", 429)); // the server's own "no": this request can no longer succeed
  expect(await done).toBe("failed");
  await settle();
  expect([a.words(), a.button()]).toEqual([[CHECKING_TEXT], undefined]);
  held.reject(new ApiError("not_found", 404)); // it began before the failure: it says nothing about it
  await settle(); // and the next follows at once, not at the next poll
  expect([a.words(), a.button()]).toEqual([[READY_TEXT, BLOCK_MISSED_TEXT], "Call again"]);
  mockSockets.get(A)!({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "block.applied", accountId: B } as never);
  await wait(4); // later answers still say "mutual": the server's own word stays
  expect([a.words(), a.button()]).toEqual([[REFUSED_TEXT], undefined]);
});

test("F-T-039-1383, 1548: a Block without an answer that the server did apply ends well once that is known", async () => {
  const w = await world();
  await connect(w);
  const applied = w.a.api.block;
  w.a.api.block = async () => {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    await applied();
    throw new ApiError("network", 0);
  };
  void w.a.block()(B);
  w.a.close(); // before the answer: then the box says it
  await wait(15); // past the time after which a server that does not answer is a matter of the cable
  expect([w.a.words(), w.a.button(), w.a.box()]).toEqual([[BLOCK_UNKNOWN_TEXT], undefined, BOX]);
  w.a.api.block = applied;
  await safetyOutboxFor(w.a.scope)!.retry(B, (peer) => w.a.runtime.controller.blockPeer(peer)); // the box's "Try again"
  await settle();
  expect([w.a.words(), w.a.button(), w.a.box()]).toEqual([[REFUSED_TEXT], undefined, ""]);
});

test("F-T-039-1141, 1241: a screen built anew during a call goes on where the old one was", async () => {
  const w = await world();
  const { a } = w;
  await connect(w);
  press(a.notices(), HEAR_LABEL);
  await wait(9);
  let signal: AbortSignal | undefined;
  const consent = a.api.consent;
  a.api.consent = (given) => ((signal = given), new Promise(() => undefined));
  await wait(3);
  a.took();
  a.unmount();
  expect(signal!.aborted).toBe(true); // F-T-039-1144: the screen that is gone cancels its read
  // The report's hold is the session's (F-T-039-1545): it stays without a screen. The panel's own is given back.
  expect([a.runtime.controller.accept === CallController.prototype.accept, a.runtime.finish === a.finish]).toEqual([false, false]);
  a.api.consent = consent;
  await jest.advanceTimersByTimeAsync(400);
  a.mount();
  await wait(5);
  expect([a.mic.tracks[0]!.live, a.took()]).toEqual([true, ["reading 1 15"]]); // on the call's own 5 s, not the screen's
  expect(textsOf(a.notices())).toEqual(["0:17", "Noted."]);
  await wait(228); // F-T-039-1266: the second question, drawn with its button
  expect(textsOf(a.notices())).toContain(HEAR_AGAIN_TEXT);
  a.took();
  press(a.notices(), HEAR_LABEL);
  expect([textsOf(a.notices()).includes("Noted."), a.took()]).toEqual([true, ["tap hear 1"]]);
  a.scope.close(); // and the session gives the controller its own actions back
  expect([a.runtime.controller.accept, a.runtime.controller.hangUp, a.runtime.controller.blockPeer, a.runtime.finish]).toEqual([CallController.prototype.accept, CallController.prototype.hangUp, CallController.prototype.blockPeer, a.finish]);
});

test("F-T-039-1141, 1387: a Block on its way survives a new screen, and a screen that is gone starts no read", async () => {
  const w = await world();
  const { a, b } = w;
  await connect(w);
  const [first, second] = [deferred<void>(), deferred<void>()];
  a.api.block = () => first.promise;
  b.api.block = () => second.promise;
  const done = a.block()(B);
  a.unmount();
  a.mount();
  a.close();
  await wait(4);
  expect([a.words(), a.button()]).toEqual([[BLOCKING_TEXT], undefined]);
  first.resolve();
  await done;
  await settle();
  expect([a.words(), a.lines.includes("blocked 1")]).toEqual([[REFUSED_TEXT], true]);
  const late = b.block()(A);
  b.unmount();
  b.scope.close();
  const reads = jest.spyOn(b.api, "consent");
  second.reject(new ApiError("network", 0));
  await late;
  await wait(40);
  expect(reads).not.toHaveBeenCalled();
});

test("F-T-039-1366: a screen taken away in the background ends the call at once; one that is back does not", async () => {
  const w = await world();
  const { a, b } = w;
  await connect(w);
  a.unmount();
  a.mount(); // back at once: the later move to the background is nothing to it
  appListeners.forEach((listener) => listener("background"));
  await wait(2);
  expect(a.mic.tracks[0]!.live).toBe(true);
  appState.currentState = "background";
  a.took();
  a.unmount();
  expect(a.mic.tracks[0]!.live).toBe(false); // no timer had to run
  await settle();
  expect(a.took()).toEqual(["ended 1 local", "reading 1 2"]);
  a.mount();
  appState.currentState = "active";
  await next(w);
  await connect(w);
  b.unmount();
  await jest.advanceTimersByTimeAsync(500);
  expect(b.mic.tracks.at(-1)!.live).toBe(true);
  appListeners.forEach((listener) => listener("background")); // within the second, the app goes away
  expect(b.mic.tracks.at(-1)!.live).toBe(false);
});

test("F-T-039-1545: the end of a removed screen's call is written at that moment, with its own time", async () => {
  const w = await world();
  const { a } = w;
  await connect(w);
  await wait(3);
  a.took();
  appState.currentState = "background";
  a.unmount();
  await settle();
  expect(a.took()).toEqual(["ended 1 local", "reading 1 3"]);
  await wait(60);
  a.mount();
  await settle();
  expect(a.took()).toEqual([]);
});

test("F-T-039-1541, 1551: a rebuilt parent makes no second set of native parts and pairs no second time", async () => {
  const friendship = { id: FRIENDSHIP, friend: B };
  jest.mocked(pairPhones).mockResolvedValue({ ok: true, friendship } as never);
  const scope = new SessionScope({ api: {} as never, bus: new EventBus() });
  const parent = async () => {
    const screen = mountShimmed(HarnessPairing, { api: {}, session: { accountId: A, sessionToken: A }, scope, wsOrigin: "ws://127.0.0.1:3000" } as never);
    screen.render();
    await settle();
    const made = findAll(screen.render(), HarnessCall)[0]!.props;
    screen.unmount();
    return made;
  };
  const first = await parent();
  const track = await (first.native as NativeCallDeps).capture.acquire({} as never); // the microphone of a call
  const second = await parent();
  expect([second.native === first.native, (second.native as { probed: () => { track: unknown } }).probed().track === track]).toEqual([true, true]);
  expect([second.friendship, jest.mocked(pairPhones).mock.calls.length]).toEqual([friendship, 1]);
});

test("F-T-039-1542: a Block past its 30 s is not known, whatever the server says of calls, until it has arrived", async () => {
  const w = await world();
  const { a } = w;
  await connect(w);
  const fetched = deferred<void>();
  const client = new ApiClient({ baseUrl: "http://127.0.0.1:3000", getToken: () => "test", fetchImpl: (async () => (await fetched.promise, { status: 204, ok: true })) as unknown as typeof fetch });
  client.lateSuccess.add((request) => a.api.lateSuccess.forEach((listener) => listener(request)));
  a.api.block = () => client.block({ accountId: B });
  const done = a.block()(B);
  a.close();
  await wait(31);
  await done;
  await wait(4);
  expect([a.words(), a.button(), a.box()]).toEqual([[BLOCK_UNKNOWN_TEXT], undefined, BOX]);
  fetched.resolve();
  await settle();
  expect([a.words(), a.button(), a.box()]).toEqual([[REFUSED_TEXT], undefined, ""]);
  expect(a.lines.filter((line) => line.startsWith("blocked"))).toEqual(["blocked 1"]); // F-T-039-1552
});

test("F-T-039-1546, 1547: the 5 s are the call's own, and a session that is gone writes nothing more", async () => {
  const w = await world();
  const { a } = w;
  await connect(w);
  a.took();
  await wait(4.8);
  a.unmount();
  await jest.advanceTimersByTimeAsync(100);
  a.mount();
  await wait(5.3);
  expect(a.took()).toEqual(["reading 1 5", "reading 1 10"]);
  const answer = deferred<void>();
  a.api.block = () => answer.promise;
  const late = a.block()(B);
  a.scope.close();
  await settle();
  a.took();
  const reads = jest.spyOn(a.api, "consent");
  answer.resolve();
  await late;
  await wait(10);
  expect([a.took(), reads.mock.calls.length]).toEqual([[], 0]); // F-T-039-1550: also before the screen is removed
});

test("F-T-039-1544, 1549: a button of a screen that is gone does nothing and writes nothing", async () => {
  const w = await world();
  const { a } = w;
  const oldCall = a.controls();
  await connect(w);
  const oldHear = a.notices();
  a.unmount();
  a.mount();
  a.tap("hangup");
  await next(w);
  a.took();
  press(oldCall, "Call");
  expect([a.runtime.controller.snapshot().phase, a.took()]).toEqual(["idle", []]);
  await connect(w);
  a.took();
  press(oldHear, HEAR_LABEL);
  expect([a.took(), textsOf(a.notices())]).toEqual([[], ["0:00"]]);
});

test("F-T-039-1543, 1524: only a Block of this pair counts; a new call clears an old failed one, not a confirmed one", async () => {
  const w = await world();
  const { a, b } = w;
  const heard = (phone: typeof a, token: AccountId, accountId: string) => mockSockets.get(token)!({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "block.applied", accountId } as never);
  heard(a, A, "usr_other");
  safetyOutboxFor(a.scope)!.sent({ kind: "report", report: { targetAccountId: B, context: "call", category: "other" } } as never);
  await wait(4);
  expect([a.words(), a.button()]).toEqual([[READY_TEXT], "Call"]);
  await connect(w);
  b.api.block = () => new Promise((_resolve, reject) => setTimeout(() => reject(new ApiError("network", 0)), 2_000));
  void b.block()(A);
  b.close();
  await wait(3);
  a.tap("hangup"); // the Block did not arrive: the call is still on, and after it these two call again
  await next(w);
  await connect(w);
  b.tap("hangup");
  await next(w);
  expect([b.words(), b.button(), b.box()]).toEqual([[READY_TEXT], "Call again", ""]);
  b.took();
  heard(b, B, A); // the first Block is confirmed after all, two calls later
  await settle();
  expect(b.took()).toEqual(["blocked 1"]); // F-T-039-1552: the call it belonged to
  a.call();
  await settle();
  a.tap("cancel"); // the stand-in server still lets blocked people ring
  await next(w);
  expect([b.words(), b.button()]).toEqual([[REFUSED_TEXT], undefined]);
});

const lost = () => new ApiError("network", 0);
test.each([
  ["arrived", null, [[REFUSED_TEXT], undefined, ""]],
  ["got no answer and did not arrive", lost(), [[BLOCK_UNKNOWN_TEXT], undefined, BOX]],
  ["was refused", new ApiError("rate_limited", 429), [[READY_TEXT, BLOCK_MISSED_TEXT], "Call again", ""]],
  ["got no answer with the cable out", "cable", [[BLOCK_CABLE_TEXT], undefined, BOX]],
] as const)("F-T-039-1521, 1522: words, button and safety box agree when a Block %s", async (_name, failure, end) => {
  const w = await world();
  const { a } = w;
  await connect(w);
  const applied = a.api.block;
  a.api.block = async () => {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    if (failure === null) return applied();
    throw failure === "cable" ? lost() : failure;
  };
  if (failure === "cable") a.api.consent = () => Promise.reject(lost());
  void a.block()(B);
  a.close();
  expect([a.words(), a.button(), a.box()]).toEqual([[BLOCKING_TEXT], undefined, ""]);
  await wait(15);
  expect([a.words(), a.button(), a.box()]).toEqual(end);
});

test("the words and the button never contradict each other, in any state", () => {
  let states = 0;
  for (const block of ["none", "failed", "missed", "confirmed"] as const)
    for (const blocking of [0, 1])
      for (const refusedByServer of [false, true])
        for (const free of [false, true])
          for (const checking of [null, "yes", "long"] as const)
            for (const callable of checking === null && !refusedByServer ? [false, true] : [false]) {
              const offer = offerOf({ block, blocking }, refusedByServer, free, callable);
              const view = { ...offer, calledBefore: false, seconds: null, heard: false, askAgain: false, checking: offer.refused ? null : checking, lost: false, call: null };
              const panel = { subscribe: () => () => undefined, getSnapshot: () => view, retired: () => false, call: () => undefined, heard: () => undefined, start: () => () => undefined };
              const tree = mountShimmed(CallControls, { panel, friendship: {} as never }).render();
              const [words, offered] = [textsOf(tree), findAll(tree, Button).length === 1];
              const said = [READY_TEXT, REFUSED_TEXT, BLOCKING_TEXT, BLOCK_UNKNOWN_TEXT, BLOCK_CABLE_TEXT, CHECKING_TEXT, STILL_CHECKING_TEXT].filter((text) => words.includes(text));
              const unknown = checking === "long" ? BLOCK_CABLE_TEXT : BLOCK_UNKNOWN_TEXT;
              const expected = offer.refused ? REFUSED_TEXT : blocking > 0 ? BLOCKING_TEXT : block === "failed" ? unknown : checking === "yes" ? CHECKING_TEXT : checking === "long" ? STILL_CHECKING_TEXT : offered ? READY_TEXT : undefined;
              expect([offer, checking, said]).toEqual([offer, checking, expected === undefined ? [] : [expected]]);
              expect([offered, words.includes(BLOCK_MISSED_TEXT)]).toEqual([offer.canCall, offer.canCall && offer.block === "missed"]);
              expect(offered).toBe(words.includes(READY_TEXT));
              states += 1;
            }
  expect(states).toBeGreaterThan(100);
});

test("F-T-039-1521: the safety box never says other than the words, over every three things that befall a Block", () => {
  const events = ["ok", "refused", "unknown", "call"] as const;
  const request = { kind: "block", accountId: B } as const;
  for (const sequence of events.flatMap((x) => events.flatMap((y) => events.map((z) => [x, y, z])))) {
    const outbox = new SafetyOutbox({ block: jest.fn(), report: jest.fn() }, new EventBus());
    const memory = memoryFor({} as never, outbox);
    memory.peer = B;
    for (const event of sequence) {
      if (event === "call") callBegan(memory, outbox);
      else {
        const since = outbox.started(request);
        blockSent(memory);
        blockAnswered(memory, event);
        if (event === "ok") outbox.sent(request);
        else outbox.keep(request, null, since);
      }
      const view = { ...offerOf(memory, false, true, true), calledBefore: false, seconds: null, heard: false, askAgain: false, checking: null, lost: false, call: null };
      const panel = { subscribe: () => () => undefined, getSnapshot: () => view };
      const tree = mountShimmed(CallControls, { panel: panel as never, friendship: {} as never }).render();
      const box = textsOf(mountShimmed(SafetyNotices, { outbox }).render()).join("");
      const both = [textsOf(tree).includes(BLOCK_UNKNOWN_TEXT), findAll(tree, Button).length === 0];
      if (box !== "") expect([sequence, box, both]).toEqual([sequence, BOX, [true, true]]);
    }
  }
  // A Report that may not have been sent stays in the box when the Block's entry goes.
  const outbox = new SafetyOutbox({ block: jest.fn(), report: jest.fn() }, new EventBus());
  const memory = memoryFor({} as never, outbox);
  memory.peer = B;
  outbox.keep({ kind: "report", report: { targetAccountId: B, context: "call", category: "other" } } as never, null);
  blockSent(memory);
  blockAnswered(memory, "refused");
  outbox.keep(request, null);
  expect(outbox.getSnapshot().flatMap((person) => person.requests.map((item) => item.kind))).toEqual(["report"]);
  // A "no" to a second request says nothing of a first that got no answer.
  for (const result of ["unknown", "refused"] as const) {
    blockSent(memory);
    blockAnswered(memory, result);
  }
  expect(offerOf(memory, false, true, true)).toEqual({ refused: false, block: "unknown", canCall: false });
});
