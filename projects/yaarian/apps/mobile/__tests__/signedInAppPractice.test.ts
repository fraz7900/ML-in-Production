// T-041 S7 P4c: what `SignedInApp` tells the asker's runtime, and that it does nothing with the switch off.
import { AppState } from "react-native";

import { EventBus } from "../src/events/bus";
import * as practiceScope from "../src/practice/practiceScope";
import type { PracticeSession } from "../src/practice/meeting";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { ME } from "../test-support/callFakes";
import { mountShimmed } from "../test-support/reactShim";
import { sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
const socket: { onStatus: ((status: string) => void) | null } = { onStatus: null };
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: { onStatus: (status: string) => void }) => {
    socket.onStatus = options.onStatus;
    return () => undefined;
  },
}));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => ({ data: null, loading: true, error: null, errorCode: null, reload: jest.fn(), set: jest.fn() }),
  messageFor: () => "failed",
}));

function mountApp() {
  const listeners: ((state: string) => void)[] = [];
  const remove = jest.fn();
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    listeners.push(listener as (state: string) => void);
    return { remove } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  const api = { forSession: () => api };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  const owned = jest.spyOn(scope, "owned");
  const app = mountShimmed(SignedInApp, { api, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope, environment: "test" } as never);
  app.render();
  return { app, listeners, remove, owned };
}

afterEach(() => jest.restoreAllMocks());

it("with the switch off makes no practice runtime and watches nothing for it", () => {
  const t = mountApp();
  socket.onStatus!("open");
  expect(t.owned.mock.calls.map(([key]) => key)).not.toContain("practice");
  expect(t.listeners).toHaveLength(1); // the one that reads friends again (F-T-052-252)
  expect(() => t.listeners[0]!("active")).not.toThrow();
  expect(t.owned.mock.calls.map(([key]) => key)).not.toContain("practice");
});

it("tells the runtime when the socket opens and when the app returns to the front", () => {
  const runtime = { online: jest.fn(), foreground: jest.fn() };
  const made = jest.spyOn(practiceScope, "practiceRuntimeFor").mockReturnValue(runtime as unknown as PracticeSession);
  const t = mountApp();
  expect(made.mock.calls[0]![1]).toMatchObject({ selfId: ME, calls: { controller: expect.anything() } });

  socket.onStatus!("connecting");
  expect(runtime.online).not.toHaveBeenCalled();
  socket.onStatus!("open");
  expect(runtime.online).toHaveBeenCalledTimes(1);

  expect(t.listeners).toHaveLength(1);
  t.listeners[0]!("background");
  expect(runtime.foreground).not.toHaveBeenCalled();
  t.listeners[0]!("active");
  expect(runtime.foreground).toHaveBeenCalledTimes(1);

  t.app.unmount();
  expect(t.remove).toHaveBeenCalledTimes(1);
});
