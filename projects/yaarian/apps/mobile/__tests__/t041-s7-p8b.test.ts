// T-041 S7 P8b: through the app's own wiring, from a tap on a profile to "Sending your request…".
import * as React from "react";

import { EventBus } from "../src/events/bus";
import { DiscoveryScreen } from "../src/screens/DiscoveryScreen";
import { SettingsHome } from "../src/screens/NotYet";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { PracticeLayer } from "../src/ui/PracticeLayer";
import { PracticePart, PracticeStateLine } from "../src/ui/PracticePart";
import { PracticeWait } from "../src/ui/PracticeWait";
import { DISCOVERY_LABELS } from "../src/viewmodel/labels";
import * as texts from "../src/viewmodel/practiceTexts";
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
// Capture is switched off, so the real question answers "denied" and nothing would be sent.
jest.mock("../src/practice/microphone", () => ({ createMicrophone: () => () => Promise.resolve(true) }));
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
  const { type } = node;
  const props = node.props as Record<string, unknown>;
  if (typeof type === "function" && type.name === "ChoiceButton") return elements((type as (p: unknown) => unknown)(props));
  return [{ type, props }, ...elements(props.children)];
}

const press = (element: Element) => (element.props.onPress as () => void)();
const labelled = (tree: Element[], label: string) =>
  tree.find(({ props }) => props.label === label || (props.onPress !== undefined && elements(props.children)[0]?.props.children === label))!;
/** A component of a tree, mounted by itself with the props the tree gives it. */
const opened = (tree: Element[], component: unknown) => {
  const found = tree.find(({ type }) => type === component)!;
  const mounted = mountShimmed(component as (props: object) => unknown, found.props);
  return () => elements(mounted.render());
};

const PROFILE = { accountId: FRIEND, handle: "sana", languages: ["ur"], interests: [] as string[] };

const opening: SessionScope[] = [];
/** The runtime's timers and the request that never answers end with the session. */
afterEach(() => {
  for (const scope of opening.splice(0)) scope.close();
  jest.useRealTimers();
});

function world() {
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
  const sent: string[] = [];
  const send = jest.fn((spec: { method: string; path: string }) => {
    sent.push(`${spec.method} ${spec.path}`);
    if (spec.path === "/v1/me/practice") return Promise.resolve({ state: "ready" });
    return new Promise(() => undefined);
  });
  const api = { send, discover: () => Promise.resolve({ items: [PROFILE], nextCursor: null }), getProfile: () => new Promise<never>(() => undefined), forSession: () => api };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  opening.push(scope);
  const app = mountShimmed(SignedInApp, { api, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope, environment: "test" } as never);
  const tree = () => elements(app.render());
  return { sent, tree };
}

async function profileOf(t: ReturnType<typeof world>) {
  press(labelled(t.tree(), "Find friends"));
  const found = opened(t.tree(), DiscoveryScreen);
  press(labelled(found(), "Urdu"));
  press(labelled(found(), DISCOVERY_LABELS.search));
  await settle();
  press(found().find(({ props }) => props.accessibilityRole === "button" && elements(props.children).some((child) => child.props.children === "sana"))!);
  return opened(found(), ProfileScreen);
}

it("from the tap on a profile to Sending your request…", async () => {
  mockSwitch.on = true;
  const t = world();
  await settle();
  const profile = await profileOf(t);
  const part = opened(profile(), PracticePart);
  press(labelled(part(), "Would you like to practise speaking Urdu together?"));
  press(labelled(part(), texts.ASK_BUTTON));
  await settle();
  expect(t.sent).toContain("POST /v1/talk-requests");
  const wait = opened(opened(t.tree(), PracticeLayer)(), PracticeWait);
  expect(wait().some(({ props }) => props.children === texts.SENDING_TEXT)).toBe(true);
});

it("gives Settings my own state", async () => {
  mockSwitch.on = true;
  const t = world();
  press(labelled(t.tree(), "Settings"));
  const line = opened(t.tree(), SettingsHome)().find(({ type }) => type === PracticeStateLine)!;
  expect(line.props.own).not.toBeNull();
});

it("with the switch off: no part, no screen and no request", async () => {
  mockSwitch.on = false;
  const t = world();
  const profile = await profileOf(t);
  expect(profile().filter(({ type }) => type === PracticePart)).toEqual([]);
  expect(mountShimmed(PracticeLayer, t.tree().find(({ type }) => type === PracticeLayer)!.props as never).render()).toBeNull();
  press(labelled(t.tree(), "Settings"));
  expect(t.tree().find(({ type }) => type === SettingsHome)!.props.practiceOwn).toBeNull();
  expect(t.sent).toEqual([]);
});
