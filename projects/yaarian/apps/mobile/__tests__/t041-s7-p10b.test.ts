// T-041 S7 P10b: report and block from the card of a request, through the app's own wiring, on a stand-in server.
import * as React from "react";
import { BackHandler, Keyboard } from "react-native";

import { ApiError } from "../src/api/errors";
import { EventBus } from "../src/events/bus";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { PracticeCard } from "../src/ui/PracticeCard";
import { PracticeLayer, type PracticeLayerProps } from "../src/ui/PracticeLayer";
import { PracticeReport } from "../src/ui/PracticeReport";
import { PracticeWait } from "../src/ui/PracticeWait";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { Underneath } from "../src/ui/Underneath";
import * as texts from "../src/viewmodel/practiceTexts";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { req } from "../test-support/askHarness";
import { ME, settle } from "../test-support/callFakes";
import { FRIEND } from "../test-support/fixtures";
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

const opening: SessionScope[] = [];
afterEach(() => {
  for (const scope of opening.splice(0)) scope.close();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

function world() {
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
  let answerBlock: (failure?: Error) => void = () => undefined;
  const send = jest.fn((spec: { method: string; path: string }): Promise<unknown> => {
    if (spec.path === "/v1/me/practice") return Promise.resolve({ state: "ready" });
    if (spec.method === "GET" && spec.path === "/v1/talk-requests") return Promise.resolve({ items: [REQUEST] });
    return new Promise(() => undefined);
  });
  const block = jest.fn(() => new Promise<void>((resolve, reject) => (answerBlock = (failure) => (failure ? reject(failure) : resolve()))));
  const report = jest.fn(() => Promise.resolve());
  const api = { send, block, report, forSession: () => api };
  const bus = new EventBus();
  const scope = new SessionScope({ api: api as never, bus });
  opening.push(scope);
  const props = { api, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope, environment: "test" };
  const app = mountShimmed(SignedInApp, props as never);
  const tree = () => elements(app.render());
  const prop = <T>(component: unknown) => tree().find(({ type }) => type === component)!.props as unknown as T;
  const layerProps = () => prop<PracticeLayerProps>(PracticeLayer);
  const layer = () => elements(mountShimmed(PracticeLayer, layerProps()).render());
  const has = (component: unknown) => layer().some(({ type }) => type === component);
  const publish = (status: "pending" | "closed") =>
    bus.publish({ v: 1, eventId: "evt", type: "talk.request.updated", request: { ...REQUEST, status } } as never);
  const sendAnswer = (failure?: Error) => answerBlock(failure);
  return { api, scope, props, tree, prop, layerProps, layer, has, publish, block, report, sendAnswer };
}

type World = ReturnType<typeof world>;

/** A component of the layer, mounted once, so that it keeps its state as on the phone. */
function opened(t: World, component: unknown) {
  const found = t.layer().find(({ type }) => type === component)!;
  const mounted = mountShimmed(component as (props: object) => unknown, found.props);
  const tree = () => elements(mounted.render());
  tree();
  return { tree, unmount: mounted.unmount };
}

const press = (tree: Element[], label: string) => (tree.find(({ props }) => props.label === label)!.props.onPress as () => void)();
const offers = (tree: Element[], label: string) => tree.some(({ props }) => props.label === label);

/** The card of the request, then a tap on "Report or block", then the panel's controls. */
async function reporting(t: World) {
  t.tree();
  await settle();
  const card = opened(t, PracticeCard);
  press(card.tree(), texts.REPORT_OR_BLOCK);
  card.unmount();
  const screen = opened(t, PracticeReport);
  const found = screen.tree().find(({ type }) => type === SafetyPanel)!;
  const controls = mountShimmed(SafetyPanel as (props: object) => unknown, found.props);
  const panel = () => elements(controls.render());
  panel();
  await jest.advanceTimersByTimeAsync(1_000); // "Block" does nothing in the panel's first second (F-T-041-2599)
  /** "Close", and what React does then. */
  const close = () => {
    press(screen.tree(), texts.CLOSE);
    controls.unmount();
  };
  return { panel, screen, close, target: found.props.target };
}

const cardShows = (t: World) => offers(opened(t, PracticeCard).tree(), texts.YES_BUTTON);

it("opens the profile's panel about the person who asks, in the card's place", async () => {
  const t = world();
  const p = await reporting(t);
  expect(p.target).toEqual({ accountId: FRIEND, context: "profile" });
  expect([t.has(PracticeCard), t.has(PracticeReport)]).toEqual([false, true]);
  expect(offers(p.panel(), "Report") && offers(p.panel(), "Block")).toBe(true);
  expect(t.layer()[0]!.props.style).toEqual({ flex: 1 }); // where `Underneath` was, above the box for failed requests
});

it("puts what lies under out of reach while it is open", async () => {
  const t = world();
  const dismiss = jest.spyOn(Keyboard, "dismiss");
  const p = await reporting(t);
  const under = () => t.prop<Parameters<typeof Underneath>[0]>(Underneath);
  const drawn = () => elements(mountShimmed(Underneath, under()).render()).find(({ props }) => "importantForAccessibility" in props)!.props;
  expect(drawn().importantForAccessibility).toBe("no-hide-descendants");
  expect(drawn().style).toEqual({ display: "none" });
  expect(dismiss).toHaveBeenCalled();
  p.close();
  expect(drawn().importantForAccessibility).toBe("auto");
});

it("Block: the card is gone before the server answers, and the panel closes on its yes", async () => {
  const t = world();
  const p = await reporting(t);
  press(p.panel(), "Block");
  await jest.advanceTimersByTimeAsync(510);
  press(p.panel(), "Block");
  expect(t.block).toHaveBeenCalledWith({ accountId: FRIEND });
  expect(t.layerProps().practice!.answer.snapshot()).toMatchObject({ card: null, text: null });
  expect(t.has(PracticeReport)).toBe(true);
  t.sendAnswer();
  await settle();
  expect(t.has(PracticeReport)).toBe(false);
  expect(cardShows(t)).toBe(false);
});

it("a refused Block: the panel says so, the box after Close, and the card may come back", async () => {
  const t = world();
  const p = await reporting(t);
  press(p.panel(), "Block");
  await jest.advanceTimersByTimeAsync(510);
  press(p.panel(), "Block");
  t.sendAnswer(new ApiError("conflict", 409));
  await settle();
  expect(p.panel().some(({ props }) => typeof props.text === "string" && props.text.length > 0)).toBe(true);
  expect(t.has(PracticeReport)).toBe(true);
  p.close();
  expect(safetyOutboxFor(t.scope)!.getSnapshot().map((person) => person.accountId)).toEqual([FRIEND]);
  t.publish("pending");
  await settle();
  expect(cardShows(t)).toBe(true);
});

async function report(p: Awaited<ReturnType<typeof reporting>>) {
  press(p.panel(), "Report");
  p.panel();
  await jest.advanceTimersByTimeAsync(510);
  press(p.panel(), "Spam or scam");
  press(p.panel(), "Send report");
  await settle();
}

it("Report: sent as from a profile, and the card is there again after Close", async () => {
  const t = world();
  const p = await reporting(t);
  await report(p);
  expect(t.report).toHaveBeenCalledWith({ targetAccountId: FRIEND, context: "profile", category: "spam_or_scam" });
  expect(t.has(PracticeReport)).toBe(true);
  p.close();
  expect(cardShows(t)).toBe(true);
});

it("goes on reading the request while the panel is open, also when no event comes", async () => {
  const t = world();
  await reporting(t);
  const reads = () => t.api.send.mock.calls.filter(([spec]) => spec.path === `/v1/talk-requests/${REQUEST.id}`).length;
  expect(reads()).toBe(0);
  await jest.advanceTimersByTimeAsync(63_000);
  expect(reads()).toBe(1);
});

it("the request ends while the panel is open: the panel stays, the report goes out, no dead card afterwards", async () => {
  const t = world();
  const p = await reporting(t);
  t.publish("closed");
  await settle();
  expect(t.has(PracticeReport)).toBe(true);
  await report(p);
  expect(t.report).toHaveBeenCalledTimes(1);
  p.close();
  expect(cardShows(t)).toBe(false);
});

function backHandlers() {
  const handlers: (() => unknown)[] = [];
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_name, handler) => {
    handlers.push(handler as () => unknown);
    return { remove: () => undefined } as never;
  });
  return handlers;
}

it("Android's back button closes the panel", async () => {
  const t = world();
  await reporting(t);
  const handlers = backHandlers();
  t.layer();
  expect(handlers[0]!()).toBe(true);
  expect(t.has(PracticeReport)).toBe(false);
});

it("under a call's screen: the back button is not ours, the panel stays and says nothing", async () => {
  const t = world();
  await reporting(t);
  const handlers = backHandlers();
  const calls = { snapshot: () => ({ overlay: true, phase: "active" }) as never, subscribe: () => () => undefined };
  const tree = elements(mountShimmed(PracticeLayer, { ...t.layerProps(), calls }).render());
  const panel = tree.find(({ type }) => type === PracticeReport)!;
  expect((panel.props.covered as () => boolean)()).toBe(true);
  expect(tree[0]!.props.importantForAccessibility).toBe("no-hide-descendants");
  expect(handlers).toHaveLength(0);
});

it("the waiting beneath is silent", async () => {
  const t = world();
  await reporting(t);
  const practice = t.layerProps().practice!;
  jest.spyOn(practice, "snapshot").mockReturnValue({ phase: "waiting", to: FRIEND, name: "sam", refusal: null, offline: false, canRetry: false } as never);
  expect(t.layer().find(({ type }) => type === PracticeWait)!.props.covered).toBe(true);
});

it("a panel does not outlive the session it was opened in", async () => {
  const t = world();
  await reporting(t);
  const next = new SessionScope({ api: t.api as never, bus: new EventBus() });
  opening.push(next);
  t.props.scope = next;
  expect(t.has(PracticeReport)).toBe(false);
});
