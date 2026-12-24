/** T-039 S4.2a: the test screen and the app's `CallLayer` share one runtime; socket and return to foreground refresh it. */
import * as React from "react";
import { AppState } from "react-native";

import { AppRoot } from "../App";
import CallHarness from "../dev/CallHarness";
import { CallControls, HarnessCall, LOST_TEXT } from "../dev/HarnessCall";
import { report } from "../dev/harnessReport";
import { CallOverlay } from "../src/ui/CallOverlay";
import { Notice, Screen } from "../src/ui/kit";
import { CallController } from "../src/calls/CallController";
import { createUnavailableNative } from "../src/calls/nativeBridges";
import { EventBus } from "../src/events/bus";
import { connectEvents, type SocketStatus } from "../src/events/eventSocket";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { SafetyOutbox } from "../src/viewmodel/safetyOutbox";
import { FRIEND, ME, makeCall } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: jest.fn(() => () => undefined) }));

type Found = React.ReactElement<Record<string, unknown>>;
const find = (node: unknown, type: unknown): Found | undefined => {
  if (Array.isArray(node)) return node.map((child) => find(child, type)).find((found) => found !== undefined);
  if (!React.isValidElement(node)) return undefined;
  const element = node as Found;
  return element.type === type ? element : find(element.props.children, type);
};

test("F-T-039-1081: the test screen starts only against the backend on the same computer", () => {
  const before = { ...process.env };
  process.env.EXPO_PUBLIC_APP_ENV = "development";
  for (const [url, starts] of [[undefined, true], ["http://127.0.0.1:3000", true], ["https://staging.example.org", false], ["http://127.0.0.1:3999", false]] as const) {
    if (url === undefined) delete process.env.EXPO_PUBLIC_API_URL;
    else process.env.EXPO_PUBLIC_API_URL = url;
    const tree = mountShimmed(CallHarness, {}).render();
    expect([url, find(tree, AppRoot) !== undefined]).toEqual([url, starts]);
    if (!starts) expect(find(tree, Notice)!.props.text).toBe("This build can't start: the test screen only works when the phone command on the computer starts it.");
    // F-T-039-1267: no address on the screen.
  }
  process.env = before;
});

test("F-T-039-1143: a screen that is gone for good ends the call; one that is back at once does not", () => {
  jest.useFakeTimers();
  const hangUp = jest.spyOn(CallController.prototype, "hangUp");
  const scope = new SessionScope({ api: {} as never, bus: new EventBus() });
  const native = createUnavailableNative({ guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never });
  const session = { accountId: ME, sessionToken: "token", handle: "x", expiresAt: "" } as never;
  const mount = () => {
    const screen = mountShimmed(HarnessCall, { api: scope.api, session, scope, wsOrigin: "ws://127.0.0.1:3000", environment: "test", native, friendship: null });
    screen.render();
    return screen;
  };
  mount().unmount();
  const again = mount();
  jest.advanceTimersByTime(5_000);
  expect(hangUp).not.toHaveBeenCalled();
  again.unmount();
  jest.advanceTimersByTime(5_000);
  expect(hangUp).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
  hangUp.mockRestore();
});

test("F-T-039-1086: a ringing test screen sends no accept by itself; the tap on the app's screen sends one", async () => {
  jest.useFakeTimers();
  const sent: string[] = [];
  const call = makeCall({ caller: FRIEND, callee: ME, ringExpiresAt: new Date(Date.now() + 60_000).toISOString() } as never);
  const api = {
    send: async (spec: { body?: { action?: string } }) => {
      if (spec.body?.action !== undefined) sent.push(spec.body.action);
      return { call, acceptedByThisSession: undefined };
    },
  };
  const bus = new EventBus();
  const scope = new SessionScope({ api: api as never, bus });
  const native = createUnavailableNative({ guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never });
  const session = { accountId: ME, sessionToken: "token", handle: "x", expiresAt: "" } as never;
  const tree = mountShimmed(HarnessCall, { api: api as never, session, scope, wsOrigin: "ws://127.0.0.1:3000", environment: "test", native, friendship: null }).render();
  const layer = mountShimmed(CallLayer, find(tree, CallLayer)!.props as never);
  layer.render();
  bus.publish({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", type: "call.ringing", call } as never);
  await jest.advanceTimersByTimeAsync(30_000);
  expect(sent).toEqual([]);
  (find(layer.render(), CallOverlay)!.props.onAction as (key: string) => void)("accept");
  await jest.advanceTimersByTimeAsync(0);
  expect(sent).toEqual(["accept"]);
  jest.useRealTimers();
});

test("F-T-039-1123: after a lost call one line under Call says what to do if it happens twice", () => {
  const view = { canCall: true, calledBefore: true, refused: false, seconds: null, heard: false, checking: null, lost: true };
  const panel = (lost: boolean) => ({ subscribe: () => () => undefined, getSnapshot: () => ({ ...view, lost }) }) as never;
  const said = (lost: boolean) => JSON.stringify(mountShimmed(CallControls, { panel: panel(lost), friendship: {} as never }).render());
  expect([said(true).includes(LOST_TEXT), said(false).includes(LOST_TEXT)]).toEqual([true, false]);
});

test("one runtime for the screen and CallLayer, with capture on; the socket and the foreground refresh it", () => {
  const foreground: ((state: string) => void)[] = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    foreground.push(listener as (state: string) => void);
    return { remove: () => undefined } as never;
  });
  const bus = new EventBus();
  const scope = new SessionScope({ api: {} as never, bus });
  const native = createUnavailableNative({ guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never });
  const onOnline = jest.fn();
  const session = { accountId: ME, sessionToken: "token", handle: "x", expiresAt: "" } as never;
  const owned = jest.spyOn(scope, "owned");

  const watch = jest.spyOn(report, "watch");

  const screen = mountShimmed(HarnessCall, { api: scope.api, session, scope, wsOrigin: "ws://127.0.0.1:3000", environment: "test", native, onOnline, friendship: null });
  const tree = screen.render();
  const layer = find(tree, CallLayer)!;
  const overlay = mountShimmed(CallLayer, layer.props as never);
  overlay.render();

  const runtimes = owned.mock.results.filter((_result, index) => owned.mock.calls[index]![0] === "calls").map((result) => result.value);
  expect(runtimes).toHaveLength(2);
  expect(runtimes[1]).toBe(runtimes[0]);
  expect(layer.props).toMatchObject({ friends: [], acceptEnabled: true, captureEnabled: true });
  // F-T-039-1144: the part under the call screen and the part in it read the same panel.
  const panelOf = (element: unknown) => (element as Found).props.panel;
  expect(panelOf(layer.props.notices)).toBe(panelOf(find(tree, CallControls)));
  // F-T-039-1124: Call sits in the screen's body under its words, not at the bottom edge.
  expect(find(find(tree, Screen)!.props.children, CallControls)).toBeDefined();

  const refresh = jest.spyOn(runtimes[0].controller, "refresh");
  const socket = jest.mocked(connectEvents).mock.lastCall![0];
  socket.onStatus("open" as SocketStatus);
  expect([refresh.mock.calls.length, onOnline.mock.calls.length]).toEqual([1, 1]);
  foreground.forEach((listener) => listener("active"));
  expect(refresh).toHaveBeenCalledTimes(2);
  const seen = jest.fn();
  bus.subscribe(seen);
  socket.onEvent({ type: "block.applied" } as never);
  expect(seen).toHaveBeenCalled();
  // F-T-039-1246: the calls of this runtime are what is reported.
  expect(watch.mock.calls).toEqual([[runtimes[0].controller, expect.any(Function), runtimes[0], expect.any(SafetyOutbox)]]);
  // F-T-039-1247: the screen's clocks stop, so this file also ends when it runs alone.
  overlay.unmount();
  screen.unmount();
});
