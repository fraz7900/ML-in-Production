// T-041 S7 P10c: fix pass 1 of P10b and P11: a covered card (F-T-041-2598), the panel's first second (2599), the call's
// screen (2590 to 2592).
import * as React from "react";

import { ApiError } from "../src/api/errors";
import type { PracticeCallApi, PracticeCallView } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import { EventBus } from "../src/events/bus";
import { createAnswerRuntime } from "../src/practice/AnswerRuntime";
import { CallOverlay } from "../src/ui/CallOverlay";
import { Underneath } from "../src/ui/Underneath";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { PracticeCard } from "../src/ui/PracticeCard";
import { PracticeLayer, type PracticeLayerProps } from "../src/ui/PracticeLayer";
import { PracticeReport } from "../src/ui/PracticeReport";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { callOverlayModel } from "../src/viewmodel/callUi";
import * as texts from "../src/viewmodel/practiceTexts";
import { req } from "../test-support/askHarness";
import { CONNECTED_STATE, elapse, FakeApi, FakeClock, FakeMedia, ME, settle } from "../test-support/callFakes";
import { CALL_ID, FRIEND } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { sessionOf } from "../test-support/storageFakes";

const mockSwitch = { on: true };
jest.mock("../src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual("../src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => mockSwitch.on }),
);
jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => ({ data: { items: [], handle: "me", interests: [], languages: ["ur"] }, loading: false, error: null, errorCode: null, reload: jest.fn(), set: jest.fn() }),
  messageFor: () => "failed",
}));

interface Element { type: unknown; props: Record<string, unknown> }

function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Record<string, unknown>;
  return [{ type: node.type, props }, ...elements(props.children)];
}

const REQUEST = req({ requester: FRIEND, recipient: ME });
const press = (tree: Element[], label: string) => (tree.find(({ props }) => props.label === label)!.props.onPress as () => void)();
const offers = (tree: Element[], label: string) => tree.some(({ props }) => props.label === label);

const opening: SessionScope[] = [];
afterEach(() => {
  for (const scope of opening.splice(0)) scope.close();
  jest.useRealTimers();
});

/** The app with a request waiting for me, and the card's panel opened; no word about the request comes after that. */
async function panelOpen(inChat = false) {
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
  const send = jest.fn((spec: { method: string; path: string }): Promise<unknown> => {
    if (spec.path === "/v1/me/practice") return Promise.resolve({ state: "ready" });
    if (spec.method === "GET" && spec.path === "/v1/talk-requests") return Promise.resolve({ items: [REQUEST] });
    return new Promise(() => undefined);
  });
  const block = jest.fn(() => new Promise<void>(() => undefined));
  const api = { send, block, forSession: () => api };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  opening.push(scope);
  const app = mountShimmed(SignedInApp, { api, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope, environment: "test" } as never);
  const layerProps = () => elements(app.render()).find(({ type }) => type === PracticeLayer)!.props as unknown as PracticeLayerProps;
  const layer = () => elements(mountShimmed(PracticeLayer, layerProps()).render());
  const opened = (component: unknown) => {
    const found = layer().find(({ type }) => type === component)!;
    const mounted = mountShimmed(component as (props: object) => unknown, found.props);
    const tree = () => elements(mounted.render());
    tree();
    return tree;
  };
  layerProps();
  if (inChat) {
    const friends = elements(app.render()).find(({ props }) => typeof props.onOpen === "function")!;
    (friends.props.onOpen as (friendship: unknown) => void)({ id: "f", friend: FRIEND, friendHandle: "sam" });
  }
  await jest.advanceTimersByTimeAsync(2_000);
  await settle();
  press(opened(PracticeCard)(), texts.REPORT_OR_BLOCK);
  const screen = opened(PracticeReport);
  const found = screen().find(({ type }) => type === SafetyPanel)!;
  const controls = mountShimmed(SafetyPanel as (props: object) => unknown, found.props);
  const panel = () => elements(controls.render());
  panel();
  const close = () => press(screen(), texts.CLOSE);
  const cardShows = () => offers(opened(PracticeCard)(), texts.YES_BUTTON);
  const under = () => elements(app.render()).find(({ type }) => type === Underneath)!.props as unknown as Parameters<typeof Underneath>[0];
  return { block, panel, close, cardShows, under };
}

it.each([false, true])("what lies under the panel is out of reach and silent (in a chat: %s)", async (inChat) => {
  const t = await panelOpen(inChat);
  expect(t.under().panel).toBe(true);
  const provider = mountShimmed(Underneath, t.under()).render() as React.ReactElement<{ value: () => boolean }>;
  expect(provider.props.value()).toBe(true);
});

it("the panel names the person, is silent under a call, and keeps Close outside the scrolling part", () => {
  const reporting = { api: {} as never, outbox: {} as never, blockPeer: () => Promise.resolve("ok" as const), open: null, set: jest.fn() };
  const covered = () => true;
  const reported = { requestId: REQUEST.id, accountId: FRIEND, name: "sam" };
  const tree = elements(mountShimmed(PracticeReport, { reporting, reported, covered }).render());
  expect(tree[0]!.props.value).toBe(covered);
  expect(tree.find(({ props }) => props.accessibilityRole === "header")!.props.children).toBe("sam");
  expect(tree.find(({ type }) => type === SafetyPanel)!.props.name).toBe("sam");
  const scroll = tree.find(({ props }) => "contentContainerStyle" in props)!;
  expect([offers(elements(scroll.props.children), texts.CLOSE), offers(tree, texts.CLOSE)]).toEqual([false, true]);
});

const B = { ...REQUEST, id: `treq_${"U".repeat(22)}`, createdAt: "2026-12-16T12:00:01.000Z", expiresAt: "2026-12-16T12:01:01.000Z" };

/** The real runtime of the asked person with two requests, A in front; `status` is what the server now says of both. */
async function asked() {
  const clock = new FakeClock();
  const bus = new EventBus();
  const server = { status: "pending", accept: (): Promise<unknown> => Promise.reject(new ApiError("not_found", 404)) };
  const of = (request: typeof REQUEST) => ({ ...request, status: server.status }) as typeof REQUEST;
  const runtime = createAnswerRuntime({
    api: {
      list: () => Promise.resolve(server.status === "pending" ? [REQUEST, B] : []),
      one: (id: string) => Promise.resolve(of(id === B.id ? B : REQUEST)),
      act: () => new Promise(() => undefined),
    } as never,
    calls: { accept: () => server.accept(), get: () => new Promise(() => undefined), end: () => Promise.resolve() } as never,
    bus, selfId: ME, now: clock.now, setTimer: clock.setTimer,
    joiner: { join: () => undefined, busy: () => undefined, stop: () => null, close: () => undefined },
    readProfile: () => Promise.resolve({ handle: "x" }),
    subscribeBlocks: () => () => undefined,
  });
  await settle();
  return { clock, server, runtime };
}

type Asked = Awaited<ReturnType<typeof asked>>;
/** Everything that covers a card today: each puts something over it and returns what takes that away again. */
const COVERS: [string, (t: Asked) => Promise<() => void>][] = [
  ["a friend's ring", async ({ runtime }) => (runtime.callSlot("ringing"), () => runtime.callSlot("free"))],
  ["a call", async ({ runtime }) => (runtime.callSlot("talking"), () => runtime.callSlot("free"))],
  ["\"Connecting\"", async ({ runtime, server }) => {
    server.accept = () => Promise.resolve({ call: { ...CALL, requestId: REQUEST.id, caller: FRIEND, callee: ME }, acceptedByThisSession: true });
    runtime.yes(REQUEST.id);
    await settle();
    expect(runtime.snapshot().connecting).toBe(true);
    return () => runtime.cancel();
  }],
  ["a text", async ({ runtime }) => {
    runtime.yes(REQUEST.id);
    await settle();
    expect(runtime.snapshot().text).not.toBeNull();
    return () => runtime.dismiss(REQUEST.id);
  }],
  ["the panel", async ({ runtime }) => (runtime.covered(true), () => runtime.covered(false))],
  ["the app in the back", async ({ runtime }) => () => runtime.foreground()],
];

it.each(COVERS)("no dead card after its length, covered by %s (F-T-041-2598)", async (_what, cover) => {
  const t = await asked();
  await elapse(t.clock, 50_000);
  const uncover = await cover(t);
  await elapse(t.clock, 10_500);
  t.server.status = "closed"; // and no word of it comes
  uncover();
  expect(t.runtime.snapshot().card).toBeNull();
  await elapse(t.clock, 1_000);
  expect(t.runtime.snapshot().card).toBeNull();
  t.runtime.close();
});

it.each([
  [29_999, texts.TWO_MINUTES_TEXT],
  [30_000, "This call ends by itself after 30 minutes."],
])("a warning that runs %d ms late is said only with more than 90 s left (F-T-041-2591)", async (late, shown) => {
  const t = await inCall();
  await elapse(t.clock, 28 * MINUTE - 1);
  t.wait(late); // the phone's clock went on while the timers rested
  await elapse(t.clock, 1);
  expect(t.model().time).toBe(shown);
});

it("a practice call's screen keeps its button clear of the lower system bar (F-T-041-2592)", async () => {
  const t = await inCall();
  const tree = elements(CallOverlay({ model: t.model(), onAction: () => undefined, safety: null }));
  expect([tree[0]!.type, tree[0]!.props.edges]).toEqual(["SafeAreaView", ["bottom"]]);
});

it("a card whose length ran out under the panel is not drawn after Close (F-T-041-2598)", async () => {
  const t = await panelOpen();
  await jest.advanceTimersByTimeAsync(58_500); // past its 60 s, before the next read at 62 s
  t.close();
  expect(t.cardShows()).toBe(false);
});

it("Block does nothing in the first second of the panel, then asks once before blocking (F-T-041-2599, D-538)", async () => {
  const t = await panelOpen();
  press(t.panel(), "Block");
  await jest.advanceTimersByTimeAsync(999);
  press(t.panel(), "Block");
  expect(t.block).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1);
  press(t.panel(), "Block");
  // Opens the confirmation question; does not block yet.
  expect(t.block).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(510);
  press(t.panel(), "Block");
  expect(t.block).toHaveBeenCalledTimes(1);
});

const MINUTE = 60_000;
const REQUEST_ID = `treq_${"T".repeat(22)}`;
const CALL = {
  id: CALL_ID, kind: "practice", requestId: REQUEST_ID, caller: FRIEND, callee: ME, language: "ur", state: "accepted",
  createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z",
} as PracticeCallView["call"];

/** A practice call of 30 minutes, connected. */
async function inCall() {
  const clock = new FakeClock();
  const media = new FakeMedia([]);
  const never = () => new Promise<never>(() => undefined);
  const practiceApi: PracticeCallApi = { accept: never, get: never, end: never };
  const api = new FakeApi([], { mode: "manual", now: clock.now });
  let rested = 0;
  const now = () => clock.now() + rested;
  const controller = new CallController({ api: api as never, practiceApi, selfId: ME, now, setTimer: clock.setTimer, media, acceptEnabled: true, blockPeer: never });
  controller.joinPractice({ call: CALL, request: { id: REQUEST_ID, requester: FRIEND, recipient: ME }, peerName: "sam", onConnected: () => undefined, onOver: () => undefined });
  const handle = media.handle(CONNECTED_STATE);
  media.joins[0]!.resolve(handle);
  await settle();
  const model = () => callOverlayModel(controller.snapshot(), { peerLabel: "sam", acceptEnabled: true })!;
  return { clock, handle, model, wait: (ms: number) => void (rested += ms) };
}

it.each([
  ["at the end of the time", 30 * MINUTE, texts.TIME_OVER_TEXT],
  ["long before it", 10 * MINUTE, "The call lost its connection."],
])("the room closes before the event %s (F-T-041-2590)", async (_when, after, status) => {
  const t = await inCall();
  await elapse(t.clock, after);
  t.handle.change({ ...CONNECTED_STATE, roomConnected: false });
  await settle();
  expect(t.model().status).toBe(status);
});
