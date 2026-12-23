/** T-039 S4.2a: the test screen and the app's `CallLayer` share one runtime; socket and return to foreground refresh it. */
import * as React from "react";
import { AppState } from "react-native";

import { HarnessCall } from "../dev/HarnessCall";
import { createUnavailableNative } from "../src/calls/nativeBridges";
import { EventBus } from "../src/events/bus";
import { connectEvents, type SocketStatus } from "../src/events/eventSocket";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { ME } from "../test-support/fixtures";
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

  const tree = mountShimmed(HarnessCall, { api: scope.api, session, scope, wsOrigin: "ws://127.0.0.1:3000", environment: "test", native, onOnline, friendship: null }).render();
  const layer = find(tree, CallLayer)!;
  mountShimmed(CallLayer, layer.props as never).render();

  const runtimes = owned.mock.results.filter((_result, index) => owned.mock.calls[index]![0] === "calls").map((result) => result.value);
  expect(runtimes).toHaveLength(2);
  expect(runtimes[1]).toBe(runtimes[0]);
  expect(layer.props).toMatchObject({ friends: [], acceptEnabled: true, captureEnabled: true });

  const refresh = jest.spyOn(runtimes[0].controller, "refresh");
  const socket = jest.mocked(connectEvents).mock.calls[0]![0];
  socket.onStatus("open" as SocketStatus);
  expect([refresh.mock.calls.length, onOnline.mock.calls.length]).toEqual([1, 1]);
  foreground.forEach((listener) => listener("active"));
  expect(refresh).toHaveBeenCalledTimes(2);
  const seen = jest.fn();
  bus.subscribe(seen);
  socket.onEvent({ type: "block.applied" } as never);
  expect(seen).toHaveBeenCalled();
});
