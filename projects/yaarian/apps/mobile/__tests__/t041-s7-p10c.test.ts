// T-041 S7 P10c: fix pass 1 of P10b and P11: a covered card (F-T-041-2598), the panel's first second (2599), the call's
// screen (2590 to 2592).
import * as React from "react";

import type { PracticeCallApi, PracticeCallView } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import { EventBus } from "../src/events/bus";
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
async function panelOpen() {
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
  return { block, panel, close, cardShows };
}

it("a card whose length ran out under the panel is not drawn after Close (F-T-041-2598)", async () => {
  const t = await panelOpen();
  await jest.advanceTimersByTimeAsync(58_500); // past its 60 s, before the next read at 62 s
  t.close();
  expect(t.cardShows()).toBe(false);
});

it("Block does nothing in the first second of the panel (F-T-041-2599)", async () => {
  const t = await panelOpen();
  press(t.panel(), "Block");
  await jest.advanceTimersByTimeAsync(999);
  press(t.panel(), "Block");
  expect(t.block).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1);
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
  const controller = new CallController({ api: api as never, practiceApi, selfId: ME, now: clock.now, setTimer: clock.setTimer, media, acceptEnabled: true, blockPeer: never });
  controller.joinPractice({ call: CALL, request: { id: REQUEST_ID, requester: FRIEND, recipient: ME }, peerName: "sam", onConnected: () => undefined, onOver: () => undefined });
  const handle = media.handle(CONNECTED_STATE);
  media.joins[0]!.resolve(handle);
  await settle();
  const model = () => callOverlayModel(controller.snapshot(), { peerLabel: "sam", acceptEnabled: true })!;
  return { clock, handle, model };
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
