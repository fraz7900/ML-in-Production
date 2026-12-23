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
  connectEvents: (options: { token: string; onEvent: (event: ServerEvent) => void }) => (mockSockets.set(options.token, options.onEvent), () => undefined),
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
      api, scope, runtime, finish, mic, lines, broken, tap, notices,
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
  expect([a.words(), a.button()]).toEqual([[READY_TEXT, BLOCK_MISSED_TEXT], "Call"]);
  const before = a.runtime.controller.blockPeer;
  createCallPanel({ api: a.api as never, runtime: a.runtime, friendship: null }).start()();
  expect(a.runtime.controller.blockPeer).toBe(before); // F-T-039-1365: a stopped panel gives it back
});

test("F-T-039-1383, 1364: Blocking, then not known, then not arrived, and the good end only on the server's word", async () => {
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
  answer.reject(new ApiError("network", 0));
  expect(await done).toBe("failed");
  await settle();
  expect([a.words().includes(BLOCK_UNKNOWN_TEXT), a.button()]).toEqual([true, undefined]);
  held.reject(new ApiError("not_found", 404)); // it began before the failure: it says nothing about it
  await settle(); // and the next follows at once, not at the next poll
  expect([a.words(), a.button()]).toEqual([[READY_TEXT, BLOCK_MISSED_TEXT], "Call again"]);
  mockSockets.get(A)!({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "block.applied", accountId: B } as never);
  await wait(4); // later answers still say "mutual": the server's own word stays
  expect([a.words(), a.button()]).toEqual([[REFUSED_TEXT], undefined]);
});

test("F-T-039-1383: a Block without an answer that the server did apply ends well", async () => {
  const w = await world();
  await connect(w);
  const applied = w.a.api.block;
  w.a.api.block = async () => {
    await applied();
    throw new ApiError("network", 0);
  };
  await w.a.block()(B);
  await next(w);
  expect([w.a.words(), w.a.button()]).toEqual([[REFUSED_TEXT], undefined]);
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
  expect([a.runtime.controller.accept, a.runtime.controller.hangUp, a.runtime.controller.blockPeer, a.runtime.finish]).toEqual([CallController.prototype.accept, CallController.prototype.hangUp, CallController.prototype.blockPeer, a.finish]);
  a.api.consent = consent;
  await jest.advanceTimersByTimeAsync(400);
  a.mount();
  await wait(5);
  expect([a.mic.tracks[0]!.live, a.took()]).toEqual([true, ["reading 1 17"]]);
  expect(textsOf(a.notices())).toEqual(["0:17", "Noted."]);
  await wait(228); // F-T-039-1266: the second question, drawn with its button
  expect(textsOf(a.notices())).toContain(HEAR_AGAIN_TEXT);
  a.took();
  press(a.notices(), HEAR_LABEL);
  expect([textsOf(a.notices()).includes("Noted."), a.took()]).toEqual([true, ["tap hear 1"]]);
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
  a.mount();
  await settle();
  expect(a.took()).toEqual(["ended 1 local", "reading 1 2"]);
  appState.currentState = "active";
  await next(w);
  await connect(w);
  b.unmount();
  await jest.advanceTimersByTimeAsync(500);
  expect(b.mic.tracks.at(-1)!.live).toBe(true);
  appListeners.forEach((listener) => listener("background")); // within the second, the app goes away
  expect(b.mic.tracks.at(-1)!.live).toBe(false);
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
              const view = { ...offer, calledBefore: false, seconds: null, heard: false, askAgain: false, checking: offer.refused ? null : checking, lost: false };
              const panel = { subscribe: () => () => undefined, getSnapshot: () => view, call: () => undefined, heard: () => undefined, start: () => () => undefined };
              const tree = mountShimmed(CallControls, { panel, friendship: {} as never }).render();
              const [words, offered] = [textsOf(tree), findAll(tree, Button).length === 1];
              const said = [READY_TEXT, REFUSED_TEXT, BLOCKING_TEXT, BLOCK_UNKNOWN_TEXT, CHECKING_TEXT, STILL_CHECKING_TEXT].filter((text) => words.includes(text));
              const expected = offer.refused ? REFUSED_TEXT : blocking > 0 ? BLOCKING_TEXT : block === "failed" ? BLOCK_UNKNOWN_TEXT : checking === "yes" ? CHECKING_TEXT : checking === "long" ? STILL_CHECKING_TEXT : offered ? READY_TEXT : undefined;
              expect([offer, checking, said]).toEqual([offer, checking, expected === undefined ? [] : [expected]]);
              expect([offered, words.includes(BLOCK_MISSED_TEXT)]).toEqual([offer.canCall, offer.canCall && offer.block === "missed"]);
              expect(offered).toBe(words.includes(READY_TEXT));
              states += 1;
            }
  expect(states).toBeGreaterThan(100);
});
