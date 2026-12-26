/** T-052 A7f: the small points of the reviews (F-T-052-289, 290, 291, 302, 303). */
import * as React from "react";
import { AccessibilityInfo, Platform, Pressable } from "react-native";

import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { connectEvents, type SocketFactory } from "../src/events/eventSocket";
import { RegisterScreen } from "../src/screens/RegisterScreen";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { PracticeCard } from "../src/ui/PracticeCard";
import { PracticeReport } from "../src/ui/PracticeReport";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { SaidError } from "../src/ui/SaidError";
import { HiddenContext } from "../src/ui/Underneath";
import { Button, Field, Notice } from "../src/ui/kit";
import * as callUi from "../src/viewmodel/callUi";
import { CODE_MISSING_TEXT } from "../src/viewmodel/invitationTexts";
import { req } from "../test-support/askHarness";
import { FakeClock, incoming, ringing } from "../test-support/callFakes";
import { FRIEND, INSTALL_ID, ME, TOKEN } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { memoryStorage, sessionOf, tokenFor } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));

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
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it("289: an error that comes beneath a call is drawn and said when it is seen, once", () => {
  Platform.OS = "ios";
  const said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  said.mockClear();
  const context = HiddenContext as unknown as { _currentValue: boolean };
  const line = mountShimmed(SaidError, { text: "gone" }, { followDeps: true });
  const at = (hidden: boolean) => {
    context._currentValue = hidden;
    line.render();
    return find(line.render(), Notice)["text"];
  };
  expect([at(true), said.mock.calls.length]).toEqual([null, 0]);
  expect([at(false), said.mock.calls.length]).toEqual(["gone", 1]);
  expect([at(true), at(false), said.mock.calls.length]).toEqual(["gone", "gone", 1]);
});

it("290: the first wait after a connection gets up to 5 s more; the later ones do not", () => {
  jest.useFakeTimers();
  const sockets: { onclose: (() => void) | null }[] = [];
  const createSocket = (() => {
    const made = { onopen: null, onmessage: null, onclose: null, onerror: null, close: () => undefined };
    sockets.push(made);
    return made;
  }) as unknown as SocketFactory;
  const stop = connectEvents({ url: "wss://x.test/v1/events", token: TOKEN, onEvent: jest.fn(), onStatus: jest.fn(), createSocket, chance: () => 0.999 });
  const waits = [0, 1].map(() => {
    sockets.at(-1)!.onclose!();
    const start = Date.now();
    jest.advanceTimersToNextTimer();
    return Date.now() - start;
  });
  stop();
  expect(waits).toEqual([501 + 4995, 1001]);
});

it("290: the first question while the connection is refused waits up to 10 s", async () => {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(sessionOf("A")) });
  const timers: { ms: number; run: () => void }[] = [];
  const status = jest.fn(async () => ({ status: "active" as const }));
  const auth = new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => Promise.reject(new Error("no")), undefined, undefined, {
    api: { renewSession: () => new Promise(() => undefined), accountStatus: status } as never,
    schedule: (run, wait) => (timers.push({ run, ms: wait }), () => undefined),
    chance: () => 0.5,
  });
  await auth.load();
  await flush();
  auth.connectionRefused(tokenFor("A"));
  await flush();
  expect(status).not.toHaveBeenCalled();
  timers.find((timer) => timer.ms === 5_000)!.run();
  await flush();
  expect(status).toHaveBeenCalledTimes(1);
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
