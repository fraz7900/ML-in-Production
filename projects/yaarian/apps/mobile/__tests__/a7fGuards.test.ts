/** T-052 A7f: what is said when it is seen, and the guards (F-T-052-289, 291, 302, 303). */
import * as React from "react";
import { AccessibilityInfo, Platform, Pressable } from "react-native";

import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { RegisterScreen } from "../src/screens/RegisterScreen";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { PracticeCard } from "../src/ui/PracticeCard";
import { PracticeReport } from "../src/ui/PracticeReport";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { SaidError } from "../src/ui/SaidError";
import { CoveredContext } from "../src/ui/Underneath";
import { Button, Field, Notice } from "../src/ui/kit";
import * as callUi from "../src/viewmodel/callUi";
import { createPracticeCard } from "../src/viewmodel/practiceCard";
import { CODE_MISSING_TEXT } from "../src/viewmodel/invitationTexts";
import { req } from "../test-support/askHarness";
import { FakeClock, incoming, ringing } from "../test-support/callFakes";
import { FRIEND, INSTALL_ID, ME } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the props of whatever component was drawn
type Element = { type: unknown; props: Record<string, any> };
const elements = (node: unknown): Element[] => {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element;
  if (typeof element.type === "function" && element.type.name === "CardButton") return elements((element.type as (p: unknown) => unknown)(element.props));
  return [element, ...elements(element.props["children"])];
};
const find = (tree: unknown, type: unknown, label?: string) =>
  elements(tree).find((element) => element.type === type && (label === undefined || element.props["label"] === label))!.props;

let ms = 1_000;
const ownClock = () => jest.spyOn(performance, "now").mockImplementation(() => ms);
afterEach(() => jest.restoreAllMocks());

it("289: an error that comes beneath a call is drawn and said when it is seen, once", () => {
  Platform.OS = "ios";
  const said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  said.mockClear();
  const context = CoveredContext as unknown as { _currentValue: () => boolean };
  const open = context._currentValue;
  const line = mountShimmed(SaidError, { text: "gone" }, { followDeps: true });
  const at = (hidden: boolean) => {
    context._currentValue = () => hidden;
    line.render();
    return find(line.render(), Notice)["text"];
  };
  expect([at(true), said.mock.calls.length]).toEqual([null, 0]);
  expect([at(false), said.mock.calls.length]).toEqual(["gone", 1]);
  expect([at(true), at(false), said.mock.calls.length]).toEqual(["gone", "gone", 1]);
  context._currentValue = open;
});

it("302 g8: a call's guard does not move with the phone's clock", () => {
  ownClock();
  const wall = jest.spyOn(Date, "now").mockReturnValue(5_000_000);
  const clock = new FakeClock();
  const scope = new SessionScope({ api: {} as never, bus: new EventBus() });
  const options = { selfId: ME, environment: "test" as const, setTimer: clock.setTimer };
  callRuntimeFor(scope, { ...options, now: clock.now });
  const layer = mountShimmed(CallLayer, { scope, api: scope.api, friends: [], ...options }, { followDeps: true });
  layer.render();
  scope.bus.publish(ringing(incoming(clock)));
  const ready = () => (layer.render() as unknown as { props: { ready: () => boolean } }).props.ready();
  ready();
  wall.mockReturnValue(9_000_000);
  expect(ready()).toBe(false);
  ms += 500;
  wall.mockReturnValue(1);
  expect(ready()).toBe(true);
});

it("302 g13: the shared button passes the beginning and the end of a touch on", () => {
  const [onPressIn, onPressOut] = [jest.fn(), jest.fn()];
  expect(find(Button({ label: "x", onPress: jest.fn(), onPressIn, onPressOut }), Pressable)).toMatchObject({ onPressIn, onPressOut });
});

it("302 g6: the time of a call is not said beneath a cover", () => {
  Platform.OS = "ios";
  const said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  said.mockClear();
  jest.spyOn(callUi, "callOverlayModel").mockReturnValue({ status: null, time: "two minutes left", actions: [], showSafety: false } as never);
  const clock = new FakeClock();
  const scope = new SessionScope({ api: {} as never, bus: new EventBus() });
  const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
  callRuntimeFor(scope, options);
  const props = { scope, api: scope.api, friends: [], ...options, unreachable: true };
  const layer = mountShimmed(CallLayer, props, { followDeps: true });
  layer.render();
  scope.bus.publish(ringing(incoming(clock)));
  layer.render();
  expect(said).not.toHaveBeenCalled();
  props.unreachable = false;
  layer.render();
  expect(said).toHaveBeenCalledWith("two minutes left", { queue: true });
});

/** A controller signed in as A whose timers can be run and called off, with a server that answers a deletion. */
async function deleting() {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(sessionOf("A")) });
  const timers: { ms: number; run: () => void; off: boolean }[] = [];
  const quiet = () => new Promise<never>(() => undefined);
  const api = { deleteAccount: async () => ({ eraseBy: "2027-01-31T00:00:00.000Z" }), deleteSession: async () => undefined, renewSession: quiet, accountStatus: quiet };
  const auth = new AuthController(new SessionStore(storage, () => INSTALL_ID), quiet, undefined, undefined, {
    api: api as never,
    schedule: (run, wait) => {
      const timer = { ms: wait, run, off: false };
      timers.push(timer);
      return () => void (timer.off = true);
    },
  });
  await auth.load();
  await flush();
  return { auth, storage, limit: () => timers.filter((timer) => timer.ms === 10_000).at(-1)! };
}

it("302 h3: the wait for the clearing is called off when it ends", async () => {
  const t = await deleting();
  await t.auth.deleteAccount();
  expect(t.limit().off).toBe(true);
});

it("302 h4: a clearing that fails after the limit is no good news", async () => {
  const t = await deleting();
  let fail!: (error: Error) => void;
  t.storage.gates.set("delete yaarian.session", new Promise<void>((_, reject) => (fail = reject)));
  const gone = t.auth.deleteAccount();
  await flush();
  t.limit().run();
  expect(t.auth.getView().goodNews).toBe(true);
  fail(new Error("no"));
  await gone;
  expect(t.auth.getView()).toMatchObject({ state: { kind: "signingOut", failed: true }, goodNews: false });
});

it("302 h6: a 401 leaves nothing of the old sign-in in the controller", async () => {
  const t = await deleting();
  const { sessionToken } = sessionOf("A");
  (t.auth as unknown as { refused: unknown }).refused = sessionToken; // as a held 401 leaves it
  await t.auth.sessionRejected(sessionToken);
  expect(Object.values(t.auth).filter((value) => String(JSON.stringify(value)).includes(sessionToken))).toEqual([]);
});

it("302 h10: the line for an empty code goes while a code is typed", () => {
  const form = mountShimmed(RegisterScreen as (p: object) => unknown, { busy: false, error: CODE_MISSING_TEXT, invited: true, onSubmit: async () => null }, { followDeps: true });
  const lines = () => elements(form.render()).filter((element) => element.type === Notice).map((element) => element.props["text"]);
  form.render(); // the line comes after the screen
  expect(lines()).toContain(CODE_MISSING_TEXT);
  const code = elements(form.render()).filter((element) => element.type === Field).at(-1)!.props;
  code["onChangeText"]("abc");
  expect(lines()).not.toContain(CODE_MISSING_TEXT);
});

describe("303: a touch that began inside a guard of one second does not count after it", () => {
  it.each(["Yes, start the call", "Not now"])("'%s' on a request's card", async (label) => {
    const clock = new FakeClock();
    const card = req({ requester: FRIEND, recipient: ME });
    const snapshot = { card, name: "calm_fox", more: 0, inCall: false, answering: null, connecting: false, text: null };
    const done = jest.fn();
    const door = { yes: done, notNow: done, microphone: async () => true, snapshot: () => snapshot, subscribe: () => () => undefined };
    const mount = mountShimmed(PracticeCard, { door: door as never, onReport: jest.fn(), setTimer: clock.setTimer });
    const button = () =>
      elements(mount.render()).find((element) => element.props["accessibilityRole"] === "button" && elements(element.props["children"])[0]?.props["children"] === label)!.props;
    button()["onPressIn"](); // inside the first second
    clock.advance(1_000);
    button()["onPress"]();
    await flush();
    expect(done).not.toHaveBeenCalled();
    button()["onPressIn"]();
    button()["onPress"]();
    await flush();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("a touch that was dragged away leaves nothing behind for a screen reader", async () => {
    const clock = new FakeClock();
    const card = req({ requester: FRIEND, recipient: ME });
    const snapshot = { card, name: "calm_fox", more: 0, inCall: false, answering: null, connecting: false, text: null };
    const door = { notNow: jest.fn(), snapshot: () => snapshot, subscribe: () => () => undefined };
    const model = createPracticeCard(door as never, clock.setTimer);
    model.start();
    model.touch(); // inside the first second, and no tap comes of it
    model.lift();
    await new Promise((turn) => setTimeout(turn, 5));
    clock.advance(1_000);
    model.notNow(card.id);
    expect(door.notNow).toHaveBeenCalledTimes(1);
  });

  it("'Report or block' on a card that has moved under the finger", () => {
    const clock = new FakeClock();
    const card = req({ requester: FRIEND, recipient: ME });
    let snapshot = { card, name: "calm_fox", more: 0, inCall: false, answering: null, connecting: false, text: null };
    let heard: () => void = () => undefined;
    const door = { snapshot: () => snapshot, subscribe: (next: () => void) => ((heard = next), () => undefined) };
    const model = createPracticeCard(door as never, clock.setTimer);
    model.start();
    clock.advance(1_000);
    snapshot = { ...snapshot, inCall: true }; // a line comes above the button
    heard();
    model.touch();
    clock.advance(1_000);
    expect(model.reported(card.id)).toBeNull();
    model.touch();
    expect(model.reported(card.id)).toBe(card);
  });

  // F-T-052-346: the finger came down on a card that was ready, which then moved under it.
  it("a touch that began on the card as it lay before does not answer where it lies now", () => {
    const clock = new FakeClock();
    const card = req({ requester: FRIEND, recipient: ME });
    let snapshot = { card, name: "calm_fox", more: 0, inCall: false, answering: null, connecting: false, text: null };
    let heard: () => void = () => undefined;
    const door = { notNow: jest.fn(), snapshot: () => snapshot, subscribe: (next: () => void) => ((heard = next), () => undefined) };
    const model = createPracticeCard(door as never, clock.setTimer);
    model.start();
    clock.advance(1_000);
    model.touch();
    snapshot = { ...snapshot, inCall: true };
    heard();
    clock.advance(1_000);
    model.notNow(card.id);
    expect(door.notNow).not.toHaveBeenCalled();
  });

  it("the tap that follows the lifting of the finger still knows where the touch began", () => {
    const clock = new FakeClock();
    const card = req({ requester: FRIEND, recipient: ME });
    const snapshot = { card, name: "calm_fox", more: 0, inCall: false, answering: null, connecting: false, text: null };
    const door = { notNow: jest.fn(), snapshot: () => snapshot, subscribe: () => () => undefined };
    const model = createPracticeCard(door as never, clock.setTimer);
    model.start();
    model.touch(); // inside the first second
    clock.advance(1_000);
    model.lift(); // React Native ends the touch first, then tells the tap
    model.notNow(card.id);
    expect(door.notNow).not.toHaveBeenCalled();
  });

  it("'Report or block' on a request's card is guarded by the touch too", () => {
    const card = req({ requester: FRIEND, recipient: ME });
    const snapshot = { card, name: "calm_fox", more: 0, inCall: false, answering: null, connecting: false, text: null };
    const door = { snapshot: () => snapshot, subscribe: () => () => undefined };
    const mount = mountShimmed(PracticeCard, { door: door as never, onReport: jest.fn(), setTimer: new FakeClock().setTimer });
    const button = elements(mount.render()).find(
      (element) => element.props["accessibilityRole"] === "button" && elements(element.props["children"])[0]?.props["children"] === "Report or block",
    )!.props;
    expect([typeof button["onPressIn"], typeof button["onPressOut"]]).toEqual(["function", "function"]);
  });

  it("the panel's Block tells its guard when a touch begins and ends", () => {
    const blockReady = Object.assign(() => true, { pressIn: jest.fn(), pressOut: jest.fn() });
    const panel = mountShimmed(SafetyPanel, { api: {} as never, target: { accountId: FRIEND, context: "profile" }, onBlocked: jest.fn(), blockReady });
    expect(find(panel.render(), Button, "Block")).toMatchObject({ onPressIn: blockReady.pressIn, onPressOut: blockReady.pressOut });
  });

  it("'Block' on the report of a request", () => {
    ownClock();
    const reporting = { api: {}, outbox: { giveUpDraft: jest.fn() }, blockPeer: jest.fn(), open: null, set: jest.fn() };
    const mount = mountShimmed(PracticeReport, { reporting: reporting as never, reported: { requestId: "r", accountId: FRIEND, name: "calm_fox" }, covered: () => false });
    const ready = () => find(mount.render(), SafetyPanel)["blockReady"];
    ready().pressIn(); // the second tap of a double tap
    ms += 1_000;
    expect(ready()()).toBe(false);
    ready().pressIn();
    expect(ready()()).toBe(true);
  });
});
