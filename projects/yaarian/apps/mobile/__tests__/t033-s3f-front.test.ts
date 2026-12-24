/**
 * T-033 S3f, second pass: only the place in front speaks (F-T-033-721), a warning is not cut off (722), an older thanks
 * takes no newer failure away (723) and a failed Block on a call is announced once a try (725).
 */
import type { AccountId } from "@yaarian/shared";
import * as React from "react";
import { AccessibilityInfo, Platform } from "react-native";

import { ApiError } from "../src/api/errors";
import { callRuntimeFor } from "../src/calls/callScope";
import { createUnavailableNative } from "../src/calls/nativeBridges";
import { EventBus } from "../src/events/bus";
import { ChatScreen } from "../src/screens/ChatScreen";
import { FriendsScreen } from "../src/screens/FriendsScreen";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { Notice } from "../src/ui/kit";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { CoveredContext, Underneath } from "../src/ui/Underneath";
import { BLOCK_FAILED_TEXT } from "../src/viewmodel/block";
import { errorText } from "../src/viewmodel/errorText";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { FakeClock, incoming, ringing } from "../test-support/callFakes";
import { FRIEND, FRIENDSHIP, ME } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));

/** Both ways of announcing, so that "nothing was said" means nothing. */
const spoken: { text: string; queue: boolean }[] = [];
jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation((text) => void spoken.push({ text, queue: false }));
jest
  .spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions")
  .mockImplementation((text, options) => void spoken.push({ text, queue: options.queue === true }));
afterEach(() => void spoken.splice(0));

const SAM = FRIEND as AccountId;
const OFFLINE = errorText("network");
const THANKS = "Thanks, we received your report.";
const said = () => spoken.map((item) => item.text);

type Found = React.ReactElement<Record<string, unknown>>;
function find(node: unknown, match: (element: Found) => boolean): Found[] {
  if (Array.isArray(node)) return node.flatMap((child) => find(child, match));
  if (!React.isValidElement(node)) return [];
  const element = node as Found;
  return [...(match(element) ? [element] : []), ...Object.values(element.props).flatMap((value) => find(value, match))];
}
const press = (tree: unknown, label: string) => (find(tree, (element) => element.props.label === label)[0]!.props.onPress as () => void)();

type PanelProps = Parameters<typeof SafetyPanel>[0];

function world() {
  const sent: ReturnType<typeof deferred<void>>[] = [];
  const request = () => {
    const reply = deferred<void>();
    sent.push(reply);
    return reply.promise;
  };
  const scope = new SessionScope({ api: { block: request, report: request } as never, bus: new EventBus() });
  const clock = new FakeClock();
  const native = createUnavailableNative({ guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never });
  const options = { selfId: ME, environment: "test" as const, native, now: clock.now, setTimer: clock.setTimer };
  const { controller } = callRuntimeFor(scope, options)!;
  const friends = [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "Sam" }] as never;
  const layer = mountShimmed(CallLayer, { scope, api: scope.api, friends, ...options });
  const under = mountShimmed(Underneath, { calls: controller, children: "the chat" });
  /** What the wrapper round the chat hands down, and how it treats the screen reader. */
  const below = () => {
    const provider = under.render() as Found;
    const view = provider.props.children as Found;
    return { covered: provider.props.value as () => boolean, hidden: view.props.accessibilityElementsHidden, android: view.props.importantForAccessibility };
  };

  const panel = (props: PanelProps, covered?: () => boolean) => {
    const mounted = mountShimmed(SafetyPanel, props);
    const context = CoveredContext as unknown as { _currentValue: () => boolean };
    const render = () => {
      const outside = context._currentValue;
      context._currentValue = covered ?? outside;
      try {
        return mounted.render();
      } finally {
        context._currentValue = outside;
      }
    };
    const report = (category = "Harassment") => {
      if (find(render(), (element) => element.props.label === "Send report").length === 0) press(render(), "Report");
      press(render(), category);
      press(render(), "Send report");
    };
    const notices = () => find(render(), (element) => element.type === Notice);
    const formOpen = () => find(render(), (element) => element.props.label === "Send report").length > 0;
    return { report, formOpen, block: () => press(render(), "Block"), lines: () => notices().map((n) => n.props.text), live: () => notices().map((n) => n.props.live) };
  };
  const chat = (covered = below().covered) =>
    panel({ api: scope.api, target: { accountId: SAM, context: "chat" }, name: "Sam", outbox: safetyOutboxFor(scope), onBlocked: jest.fn() }, covered);
  /** The controls on the call's screen, as the screen has them now. */
  const onCall = () => panel(((layer.render() as Found).props.safety as Found).props as unknown as PanelProps);

  const fail = async (index: number) => {
    sent[index]!.reject(new ApiError("network", 0));
    await flush();
  };
  const succeed = async (index: number) => {
    sent[index]!.resolve();
    await flush();
  };
  const ring = () => scope.bus.publish(ringing(incoming(clock)));
  const hangUp = () => controller.hangUp(controller.snapshot().gen, controller.snapshot().callId);
  const close = () => controller.dismiss(controller.snapshot().gen);
  return { chat, onCall, below, fail, succeed, ring, hangUp, close };
}

describe("721 only the place in front speaks", () => {
  test("a chat under a call is silent and hidden; its line stays and is not read out later", async () => {
    const w = world();
    const chat = w.chat();
    chat.block();
    w.ring();
    expect(w.below()).toMatchObject({ hidden: true, android: "no-hide-descendants" });
    await w.fail(0);
    expect(chat.lines()).toEqual([OFFLINE, null]);
    w.hangUp();
    w.close();
    expect(w.below()).toMatchObject({ hidden: false, android: "auto" });
    expect(chat.lines()).toEqual([OFFLINE, null]);
    expect(spoken).toEqual([]);
  });

  test("a success under a call says nothing over it", async () => {
    const w = world();
    const chat = w.chat();
    chat.block();
    w.ring();
    await w.succeed(0);
    expect(spoken).toEqual([]);
  });

  test("the chat in front speaks when a call behind it has ended and is closed", async () => {
    const w = world();
    const chat = w.chat();
    chat.block();
    w.ring();
    w.hangUp();
    w.close();
    await w.fail(0);
    expect(said()).toEqual([OFFLINE]);
  });
});

test("721 the app puts the tabs and an open chat under the call's screen", () => {
  const api = { listFriends: async () => ({ items: [] }), getCatalog: async () => ({}), getMyProfile: async () => ({ accountId: ME }) };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  const app = mountShimmed(SignedInApp, { api: {} as never, session: { ...sessionOf("A"), accountId: SAM }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope });
  const under = (tree: unknown, type: unknown) => find(find(tree, (e) => e.type === Underneath), (e) => e.type === type);
  app.render(); // the first render starts the loading
  return flush().then(() => {
    const [friends] = under(app.render(), FriendsScreen);
    (friends!.props.onOpen as (friendship: unknown) => void)({ id: FRIENDSHIP, friend: FRIEND, friendHandle: "Sam" });
    expect(under(app.render(), ChatScreen)).toHaveLength(1);
  });
});

describe("722 a warning is spoken first and not cut off", () => {
  test.each(["warning first", "thanks first"])("%s: what comes second never interrupts the warning", async (order) => {
    const w = world();
    const chat = w.chat();
    chat.report();
    chat.block();
    if (order === "warning first") await w.fail(1);
    await w.succeed(0);
    if (order === "thanks first") await w.fail(1);
    const warning = { text: OFFLINE, queue: false };
    const thanks = { text: THANKS, queue: true };
    expect(spoken).toEqual(order === "warning first" ? [warning, thanks] : [thanks, warning]);
  });

  test("a second warning waits for the first", async () => {
    const w = world();
    const chat = w.chat();
    chat.report();
    chat.block();
    await w.fail(1);
    await w.fail(0);
    expect(spoken).toEqual([{ text: OFFLINE, queue: false }, { text: OFFLINE, queue: true }]);
  });
});

test("723 an older report's success leaves the newer report's failure and the form", async () => {
  const w = world();
  const chat = w.chat();
  chat.report("Harassment");
  chat.report("Someone under 18");
  await w.fail(1);
  await w.succeed(0);
  expect(chat.lines()).toEqual([null, OFFLINE]);
  expect(chat.formOpen()).toBe(true);
  expect(said()).toEqual([OFFLINE]);
});

describe("725 a failed Block on a call is announced once a try", () => {
  test.each(["ios", "android"] as const)("%s: the first try and the retry, each once", async (system) => {
    const os = jest.replaceProperty(Platform, "OS", system);
    const w = world();
    w.ring();
    const first = w.onCall(); // gone from the screen as soon as Block ends the call
    first.block();
    await w.fail(0);
    expect(said()).toEqual([BLOCK_FAILED_TEXT]);
    const second = w.onCall();
    second.block();
    await w.fail(1);
    expect(said()).toEqual([BLOCK_FAILED_TEXT, BLOCK_FAILED_TEXT]);
    expect(second.lines()).toEqual([BLOCK_FAILED_TEXT, null]);
    expect(second.live()).toEqual([false, true]); // announced by hand, so Android must not read it a second time
    os.restore();
  });

  test("a failure that comes after the person has closed the call is not announced by it", async () => {
    const w = world();
    w.ring();
    w.onCall().block();
    w.close();
    await w.fail(0);
    expect(spoken).toEqual([]);
  });
});
