/**
 * T-052 A7b2: the half second and a touch that began inside it, what lies beneath a cover, and the points of a deletion
 * (F-T-052-251, 253, 261, 262, 263, 266, 271 to 273, 281; F-T-053-441).
 */
import { AccessibilityInfo, Platform } from "react-native";

import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { ConfirmScreen } from "../src/screens/ConfirmScreen";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { FakeClock, incoming, ringing } from "../test-support/callFakes";
import { ME } from "../test-support/fixtures";
import { DeleteScreen } from "../src/screens/DeleteScreen";
import { RegisterScreen } from "../src/screens/RegisterScreen";
import { SuspendedScreen } from "../src/screens/SuspendedScreen";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { CallOverlay } from "../src/ui/CallOverlay";
import { Button, Notice } from "../src/ui/kit";
import { SaidError } from "../src/ui/SaidError";
import { CALL_TAP_GUARD_MS, useCallArrival } from "../src/ui/useCallArrival";
import { useLeaveQuestion } from "../src/ui/useLeaveQuestion";
import { DELETE_FOR_GOOD, DELETE_SENTENCES, DELETE_UNKNOWN_TEXT, deletedText } from "../src/viewmodel/deletionTexts";
import { CODE_MISSING_TEXT } from "../src/viewmodel/invitationTexts";
import { INSTALL_ID } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

type Element = { type: unknown; props: Record<string, unknown> };
const elements = (node: unknown): Element[] => {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (node === null || typeof node !== "object") return [];
  const element = node as Element;
  return [element, ...elements(element.props?.["children"])];
};
const button = (tree: unknown, label: string) =>
  elements(tree).find((element) => element.type === Button && element.props["label"] === label)!.props as { onPress: () => void; onPressIn?: () => void };
const lines = (tree: unknown) => elements(tree).filter((element) => element.type === Notice).map((element) => element.props["text"]);
const mount = (component: unknown, props: object) => mountShimmed(component as (p: object) => unknown, props);
const ERASE_BY = "2027-01-31T00:00:00.000Z";
const BARRED = { status: { status: "banned", reason: "adults_only" }, unanswered: false };

afterEach(() => jest.restoreAllMocks());

describe("261 and 262: the half second is elapsed time, and a touch begun inside it does not count", () => {
  const screens: [string, unknown, object, string, "onPress" | null][] = [
    ["the delete screen", DeleteScreen, { calls: null, deletion: null, onKeep: jest.fn() }, DELETE_FOR_GOOD, null],
    ["a confirmation", ConfirmScreen, { title: "t", text: "x", keepLabel: "No", onKeep: jest.fn(), goLabel: "Yes" }, "Yes", null],
    ["the suspended screen", SuspendedScreen, { barred: BARRED, onCheck: jest.fn() }, "Yes, sign out", "onPress"],
  ];
  it.each(screens)("%s", (_, component, props, label, ask) => {
    let ms = 1_000;
    jest.spyOn(performance, "now").mockImplementation(() => ms);
    const wall = jest.spyOn(Date, "now").mockReturnValue(5_000_000);
    const done = jest.fn();
    const screen = mount(component, { ...props, onDelete: done, onGo: done, onSignOut: done });
    const open = () => {
      if (ask !== null) button(screen.render(), "Sign out").onPress();
      return button(screen.render(), label);
    };
    const early = open();
    wall.mockReturnValue(1); // the phone's time is corrected either way
    early.onPress();
    wall.mockReturnValue(9_000_000);
    early.onPress();
    ms += CALL_TAP_GUARD_MS - 1;
    early.onPressIn!();
    ms += CALL_TAP_GUARD_MS;
    early.onPress(); // begun inside, lifted after
    expect(done).not.toHaveBeenCalled();
    button(screen.render(), label).onPress();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("a call's screen: the same, and the half second begins when a hidden one is seen (266)", () => {
    let ms = 1_000;
    const props = { hidden: false };
    const shown = { phase: "incomingRinging", callId: "c", overlay: true };
    const controller = { snapshot: () => shown, subscribe: () => () => undefined };
    const host = mountShimmed((p: typeof props) => useCallArrival(controller as never, () => ms, false, p.hidden), props, { followDeps: true });
    const ready = () => host.render();
    ready(); // the call's screen comes now
    ms += CALL_TAP_GUARD_MS - 1;
    ready().pressIn();
    ms += 1;
    expect(ready()()).toBe(false);
    expect(ready()()).toBe(true);
    props.hidden = true;
    ready();
    ms += 10_000;
    props.hidden = false;
    expect(ready()()).toBe(false);
    ms += CALL_TAP_GUARD_MS;
    expect(ready()()).toBe(true);
  });

  it("the call's buttons tell the guard when a touch begins", () => {
    const ready = Object.assign(() => true, { pressIn: jest.fn() });
    const model = { actions: [{ key: "decline", label: "Decline", kind: "danger" }] };
    button(CallOverlay({ model: model as never, onAction: () => undefined, safety: null, ready }), "Decline").onPressIn!();
    expect(ready.pressIn).toHaveBeenCalledTimes(1);
  });
});

it("266 and 273: a call beneath a cover says nothing, and is said and guarded from when it is seen", () => {
  Platform.OS = "ios";
  const said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  said.mockClear(); // the screens above were announced to the same stand-in
  const clock = new FakeClock();
  const scope = new SessionScope({ api: {} as never, bus: new EventBus() });
  const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
  callRuntimeFor(scope, options); // the session's call runtime, on the fake clock
  const props = { scope, api: scope.api, friends: [], ...options, unreachable: true };
  const layer = mountShimmed(CallLayer, props, { followDeps: true });
  layer.render();
  scope.bus.publish(ringing(incoming(clock)));
  const ready = () => (layer.render() as unknown as { props: { ready: () => boolean } }).props.ready();
  ready();
  clock.advance(CALL_TAP_GUARD_MS);
  expect(said).not.toHaveBeenCalled();
  props.unreachable = false;
  ready(); // seen now
  expect(said).toHaveBeenCalledTimes(1);
  expect(ready()).toBe(false);
  clock.advance(CALL_TAP_GUARD_MS);
  expect(ready()).toBe(true);
});

it("271: a suspended person reads that nobody knows whether the account was deleted", () => {
  const props = { barred: BARRED, onCheck: jest.fn(), onSignOut: jest.fn(), unknown: true };
  const tree = mount(SuspendedScreen, props).render(); // `SaidError` draws and says it
  expect(elements(tree).filter((element) => element.type === SaidError).map((element) => element.props["text"])).toEqual([DELETE_UNKNOWN_TEXT]);
});

/** A controller signed in as A, with the timers it sets and our server's answers to a deletion. */
async function deleting() {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(sessionOf("A")) });
  const timers: { run: () => void; ms: number }[] = [];
  const quiet = () => new Promise<never>(() => undefined);
  const api = { deleteAccount: async () => ({ eraseBy: ERASE_BY }), deleteSession: async () => undefined, renewSession: quiet, accountStatus: quiet };
  const auth = new AuthController(new SessionStore(storage, () => INSTALL_ID), quiet, undefined, undefined, {
    api: api as never,
    schedule: (run, ms) => {
      timers.push({ run, ms });
      return () => undefined;
    },
  });
  await auth.load();
  await flush();
  return { auth, storage, timers };
}

it("253: a phone that is slow to clear shows the date after a limit, and registration waits for the end", async () => {
  const t = await deleting();
  let release!: () => void;
  t.storage.gates.set("delete yaarian.session", new Promise<void>((done) => (release = done)));
  const gone = t.auth.deleteAccount();
  await flush();
  expect(t.auth.getView()).toMatchObject({ state: { kind: "signingOut" }, error: null });
  t.timers.filter((timer) => timer.ms === 10_000).at(-1)!.run(); // the newest: the wait for the clearing
  expect(t.auth.getView()).toMatchObject({ state: { kind: "signingOut", failed: false }, error: deletedText(ERASE_BY), goodNews: true });
  release();
  await gone;
  expect(t.auth.getView()).toMatchObject({ state: { kind: "signedOut" }, error: deletedText(ERASE_BY) });
});

it("281: nothing of an ended sign-in stays in the controller", async () => {
  const t = await deleting();
  const { sessionToken } = sessionOf("A");
  const gone = t.auth.deleteAccount();
  void t.auth.sessionRejected(sessionToken); // held while the request is out
  await gone;
  expect(Object.values(t.auth).filter((value) => String(JSON.stringify(value)).includes(sessionToken))).toEqual([]);
});

it("272: 'Not now' on one screen closes the question on the other", () => {
  const view = { state: { kind: "signedIn", session: sessionOf("A") }, barred: null, deletion: "unknown" as "unknown" | null };
  let forgotten = 0;
  const other = mount(() => useLeaveQuestion(view as never, () => view as never, () => forgotten), {});
  const question = () => (other.render() as ReturnType<typeof useLeaveQuestion>).question;
  expect(question()?.kind).toBe("delete");
  view.deletion = null;
  forgotten += 1; // the first screen's 'Not now'
  expect(question()).toBeNull();
});

it("441: the line for an empty code is there again on a form that was built anew", () => {
  const form = mount(RegisterScreen, { busy: false, error: CODE_MISSING_TEXT, invited: true, onSubmit: async () => null });
  form.render();
  expect(lines(form.render())).toContain(CODE_MISSING_TEXT);
});

it("251 and 263: one stop for each sentence, and the report that is kept is named as the exception", () => {
  for (const sentence of DELETE_SENTENCES) expect(sentence.match(/[.?!]/g)).toHaveLength(1);
  expect(DELETE_SENTENCES.join(" ")).toContain("A report that we have to keep as evidence");
  expect(deletedText(ERASE_BY)).toMatch(/^Your account is deleted\.\nYour chats are erased within 3 days, your profile, requests and calls by /);
});
