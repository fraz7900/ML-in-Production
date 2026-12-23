/**
 * T-039 S4.2d: the test screen's own wiring: pairing and its lines, Try again, the buttons, the Android parts and
 * `AppRoot` with the harness's screens (F-T-039-1125, 1064, and points 4 and 5 of S4.2b).
 */
import * as React from "react";
import { AppState } from "react-native";

import { AppRoot } from "../App";
import { HarnessPairing, HarnessStart, STEP_TEXT, STOP_TEXT } from "../dev/CallHarness";
import { CallControls, CallNotices, HarnessCall, HEAR_LABEL, REFUSED_TEXT } from "../dev/HarnessCall";
import { report } from "../dev/harnessReport";
import { pairPhones, type PairingResult } from "../dev/pairing";
import { createAndroidDevNative } from "../src/calls/nativeBridges";
import { EventBus } from "../src/events/bus";
import { SessionStore } from "../src/session/sessionStore";
import { SessionScope } from "../src/sync/sessionScope";
import { Button } from "../src/ui/kit";
import { SafetyNotices } from "../src/ui/SafetyNotices";
import { errorText } from "../src/viewmodel/errorText";
import { INSTALL_ID, jsonResponse, ME } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

const mockLoaded: string[] = [];
jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../dev/pairing", () => ({ pairPhones: jest.fn() }));
jest.mock("../dev/harnessReport", () => ({ report: { phase: jest.fn(), tap: jest.fn(), watch: jest.fn(() => () => undefined) } }));
jest.mock("../dev/harnessNative", () => ({ createHarnessNative: () => ({ capture: { requestPermission: jest.fn() } }) }));
jest.mock("livekit-client", () => (mockLoaded.push("livekit-client"), { setLogLevel: jest.fn(), Room: class {} }));
jest.mock("@livekit/react-native", () => (mockLoaded.push("@livekit/react-native"), {}));
jest.mock("../src/calls/fetchGuard", () => ({ installFetchGuard: () => ({}) }));
jest.mock("../src/calls/nativeBridges", () => ({
  ...(jest.requireActual("../src/calls/nativeBridges") as object),
  createAndroidDevNative: jest.fn(() => ({ audio: "android", capture: {} })),
}));

type Found = React.ReactElement<Record<string, unknown>>;
const findAll = (node: unknown, match: (element: Found) => boolean): Found[] => {
  if (Array.isArray(node)) return node.flatMap((child) => findAll(child, match));
  if (!React.isValidElement(node)) return [];
  const element = node as Found;
  return [...(match(element) ? [element] : []), ...Object.values(element.props).flatMap((value) => findAll(value, match))];
};
const texts = (tree: unknown) => findAll(tree, (element) => typeof element.props.text === "string").map((element) => element.props.text);
const button = (tree: unknown, label: string) => findAll(tree, (element) => element.type === Button && element.props.label === label)[0];
const press = (tree: unknown, label: string) => (button(tree, label)!.props.onPress as () => void)();
const session = { accountId: ME, sessionToken: "token", handle: "x", expiresAt: "" } as never;

test("pairing starts, says its step and its stop, Try again starts it anew, and the call part gets the friendship", async () => {
  const runs: ReturnType<typeof deferred<PairingResult>>[] = [];
  jest.mocked(pairPhones).mockImplementation(() => {
    runs.push(deferred<PairingResult>());
    return runs.at(-1)!.promise;
  });
  const scope = new SessionScope({ api: {} as never, bus: new EventBus() });
  const screen = mountShimmed(HarnessPairing, { api: scope.api, session, scope, wsOrigin: "ws://127.0.0.1:3000" } as never, { rerunEffects: true });
  const friendshipShown = (tree: unknown) => findAll(tree, (element) => element.type === HarnessCall)[0]!.props.friendship;
  screen.render();
  jest.mocked(pairPhones).mock.lastCall![0].onStep!("search");
  expect(texts(screen.render())).toContain(STEP_TEXT.search);
  expect(friendshipShown(screen.render())).toBeNull(); // the call part is there before Ready
  runs[0]!.resolve({ ok: false, step: "search", reason: "refused" });
  await flush();
  expect(texts(screen.render())).toContain(STOP_TEXT.refused);
  press(screen.render(), "Try again");
  screen.render();
  expect(runs).toHaveLength(2);
  const friendship = { id: "f" } as never;
  runs[1]!.resolve({ ok: true, friendship });
  await flush();
  const ready = screen.render();
  expect([friendshipShown(ready), button(ready, "Try again")]).toEqual([friendship, undefined]);
  expect(jest.mocked(report.phase).mock.calls.map((call) => call.join(" "))).toEqual(["registered", "profile", "stopped refused", "registered", "microphone", "ready"]);
});

const view = { canCall: true, calledBefore: false, refused: false, seconds: 65, heard: false, checking: null, lost: false };
const fakePanel = (next: object = {}) => {
  const snapshot = { ...view, ...next };
  return { subscribe: () => () => undefined, getSnapshot: () => snapshot, call: jest.fn(), heard: jest.fn() };
};

test("Call calls and 'I hear the other side' is noted, each with its line before the act", () => {
  const panel = fakePanel();
  const scope = new SessionScope({ api: {} as never, bus: new EventBus() });
  press(mountShimmed(CallControls, { panel: panel as never, friendship: {} as never }).render(), "Call");
  const notices = mountShimmed(CallNotices, { panel: panel as never, runtime: {} as never, scope }).render();
  expect(findAll(notices, (element) => element.props.children === "1:05")).toHaveLength(1);
  press(notices, HEAR_LABEL);
  expect([panel.call.mock.calls.length, panel.heard.mock.calls.length]).toEqual([1, 1]);
  expect(jest.mocked(report.tap).mock.calls).toEqual([["call"], ["hear"]]);
  const before = (tap: number, act: jest.Mock) => jest.mocked(report.tap).mock.invocationCallOrder[tap]! < act.mock.invocationCallOrder[0]!;
  expect([before(0, panel.call), before(1, panel.heard)]).toEqual([true, true]);
  expect(findAll(notices, (element) => element.type === SafetyNotices)).toHaveLength(1); // the box for a failed block
  expect(texts(mountShimmed(CallControls, { panel: fakePanel({ refused: true }) as never, friendship: {} as never }).render())).toContain(REFUSED_TEXT);
});

test("F-T-039-1246: a Start that fails is written as stopped, with its reason", () => {
  jest.mocked(report.phase).mockClear();
  const screen = mountShimmed(HarnessStart, { busy: false, error: errorText("network"), onSubmit: jest.fn() } as never).render();
  const failure = findAll(screen, (element) => (element.type as { name?: string }).name === "ReportedFailure")[0]!;
  mountShimmed(failure.type as (props: object) => null, failure.props).render();
  expect(jest.mocked(report.phase).mock.calls).toEqual([["stopped", "no_connection"]]);
});

test("the Android parts are the real ones,and the sound libraries are loaded before the first call", () => {
  const { createHarnessNative } = jest.requireActual<typeof import("../dev/harnessNative")>("../dev/harnessNative");
  expect(createHarnessNative()).toMatchObject({ audio: "android" });
  expect(jest.mocked(createAndroidDevNative)).toHaveBeenCalledTimes(1);
  expect([...mockLoaded].sort()).toEqual(["@livekit/react-native", "livekit-client"]);
});

test("AppRoot shows the screens it is given: signed out, then signed in after Start", async () => {
  jest.spyOn(AppState, "addEventListener").mockImplementation(() => ({ remove: () => undefined }) as never);
  const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID }), () => INSTALL_ID);
  const fetchImpl = (async () => jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201)) as unknown as typeof fetch;
  const screens = { signedOut: () => null, signedIn: () => null };
  const root = mountShimmed(AppRoot, { origins: { http: "http://127.0.0.1:3000", ws: "ws://127.0.0.1:3000" }, store, fetchImpl, screens });
  const now = () => root.render() as unknown as Found;
  now();
  await flush();
  expect(now().type).toBe(screens.signedOut);
  (now().props.onSubmit as (form: typeof REGISTER_FORM) => void)(REGISTER_FORM);
  await flush();
  expect(now().type).toBe(screens.signedIn);
});
