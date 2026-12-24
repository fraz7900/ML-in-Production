/**
 * T-033 S3f, second pass: only the place in front speaks (F-T-033-721), a warning is not cut off (722), an older thanks
 * takes no newer failure away (723). Third pass (D-457): a failed Block on a call speaks by the ordinary rule again
 * (781, 801, 802), and an older failed report does not keep a newer one from being thanked (783).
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
import { CALL_B, FakeClock, incoming, ringing } from "../test-support/callFakes";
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
    const block = () => press(render(), "Block");
    return { report, formOpen, block, unmount: mounted.unmount, lines: () => notices().map((n) => n.props.text), live: () => notices().map((n) => n.props.live) };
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
  const ring = (over: Parameters<typeof incoming>[1] = {}) => scope.bus.publish(ringing(incoming(clock, over)));
  const hangUp = () => controller.hangUp(controller.snapshot().gen, controller.snapshot().callId);
  const close = () => controller.dismiss(controller.snapshot().gen);
  return { chat, onCall, below, fail, succeed, ring, hangUp, close, box: () => safetyOutboxFor(scope)!.getSnapshot() };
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

describe("783 an older failed report does not keep a newer one from being thanked", () => {
  test("the newer report is thanked and the form closes; going back, the box still has the older one", async () => {
    const w = world();
    const chat = w.chat();
    chat.report("Harassment");
    chat.report("Someone under 18");
    await w.fail(0);
    await w.succeed(1);
    expect(chat.lines()).toEqual([null, THANKS]);
    expect(chat.formOpen()).toBe(false);
    expect(said()).toEqual([OFFLINE, THANKS]);
    chat.unmount();
    expect(w.box()).toMatchObject([{ accountId: SAM, requests: [{ kind: "report", report: { category: "harassment" } }] }]);
  });

  test("an older failure that arrives last does not hide that a later report failed", async () => {
    const w = world();
    const chat = w.chat();
    chat.report("Harassment");
    chat.report("Spam or scam");
    chat.report("Someone under 18");
    await w.fail(2);
    await w.fail(0);
    await w.succeed(1);
    expect(chat.lines()).toEqual([null, OFFLINE]);
    expect(chat.formOpen()).toBe(true);
  });
});

/*
 * 725 (a first failed Block on a call has no announcement of its own on iOS) is open until calls are switched on: D-457.
 * The two tests that demanded it are replaced. "the first try and the retry, each once" now says what holds: only a
 * retry is announced, on iOS, and Android reads the live region. "a failure after the call was closed" stays, below.
 */
describe("a failed Block on a call speaks by the ordinary rule (D-457)", () => {
  test.each([
    ["ios", [BLOCK_FAILED_TEXT]],
    ["android", []],
  ] as const)("%s: the retry's panel says it by the ordinary rule; the first try's panel is gone", async (system, byHand) => {
    const os = jest.replaceProperty(Platform, "OS", system);
    const w = world();
    w.ring();
    const first = w.onCall();
    first.lines();
    first.block();
    first.unmount(); // Block ended the ringing call, which took its controls away
    await w.fail(0);
    expect(spoken).toEqual([]);
    const second = w.onCall();
    second.block();
    await w.fail(1);
    expect(said()).toEqual(byHand);
    expect(second.lines()).toEqual([BLOCK_FAILED_TEXT, null]);
    expect(second.live()).toEqual([true, true]);
    os.restore();
  });

  /** The controls of an ended call stay on screen, for the same person, also when that person rings again. */
  const onEndedCall = (w: ReturnType<typeof world>) => {
    w.ring();
    w.hangUp();
    const panel = w.onCall();
    panel.lines();
    return panel;
  };

  test("781 the same person rings again before the answer: the failure is still said, once", async () => {
    const w = world();
    onEndedCall(w).block();
    w.ring({ id: CALL_B });
    await w.fail(0);
    expect(said()).toEqual([BLOCK_FAILED_TEXT]);
  });

  test("801 a late failure from a dismissed call is not said again over another person's call", async () => {
    const w = world();
    const sam = onEndedCall(w);
    sam.block();
    w.close();
    sam.unmount();
    w.ring({ id: CALL_B, caller: ME });
    w.hangUp();
    const other = w.onCall();
    other.lines();
    other.block();
    await w.fail(1);
    await w.fail(0);
    expect(said()).toEqual([BLOCK_FAILED_TEXT]);
  });

  test("802 the call's controls are gone before the answer: nothing is asked to speak", async () => {
    const w = world();
    const panel = onEndedCall(w);
    panel.block();
    panel.unmount();
    await w.fail(0);
    expect(spoken).toEqual([]);
  });

  test("a failure that comes after the person has closed the call is not announced by it", async () => {
    const w = world();
    const panel = onEndedCall(w);
    panel.block();
    w.close();
    panel.unmount();
    await w.fail(0);
    expect(spoken).toEqual([]);
  });
});
