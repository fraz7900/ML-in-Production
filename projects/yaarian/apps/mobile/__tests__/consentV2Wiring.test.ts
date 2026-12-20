import { AppState } from "react-native";

import { AppRoot } from "../App";
import { EventBus } from "../src/events/bus";
import { SessionStore } from "../src/session/sessionStore";
import { SignedInApp } from "../src/SignedInApp";
import { INSTALL_ID, ME } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { loaderOf, setLoaders } from "../test-support/uiHarness";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

// T-028 slice 3b-ii (F-T-028-1703): the production v2 opt-in and the v2 socket and resync wiring. REST and the socket
// must move together: v2 REST over a v1 socket would never receive a live offer, and v1 in production would silently
// drop the receipt protocol.

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

type SocketOptions = { onStatus: (status: string) => void; onEvent: (event: unknown) => void };
const mockV1Sockets: SocketOptions[] = [];
const mockV2Sockets: SocketOptions[] = [];
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: SocketOptions) => (mockV1Sockets.push(options), () => undefined),
  connectEventsV2: (options: SocketOptions) => (mockV2Sockets.push(options), () => undefined),
}));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => (jest.requireActual("../test-support/uiHarness") as typeof import("../test-support/uiHarness")).nextLoader(),
  messageFor: () => "failed",
}));
const mockOwnerArguments: unknown[][] = [];
jest.mock("../src/sync/sessionScope", () => {
  const actual = jest.requireActual("../src/sync/sessionScope") as typeof import("../src/sync/sessionScope");
  class RecordingOwner extends actual.ScopeOwner {
    constructor(...args: ConstructorParameters<typeof actual.ScopeOwner>) {
      super(...args);
      mockOwnerArguments.push(args);
    }
  }
  return { ...actual, ScopeOwner: RecordingOwner };
});

const settle = async () => {
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

function mountSignedIn(consentProtocol: 1 | 2) {
  mockV1Sockets.length = 0;
  mockV2Sockets.length = 0;
  setLoaders([loaderOf({ items: [] }), loaderOf({ interests: [], languages: [] }), loaderOf({ handle: "chai_lover" })]);
  const resync = jest.fn();
  const scope = { api: {}, bus: new EventBus(), consentProtocol, resync };
  const props = { api: { forSession: () => ({}) }, session: sessionOf("A", ME), wsOrigin: "ws://127.0.0.1:3000", onSignOut: jest.fn(), scope };
  mountShimmed(SignedInApp, props as unknown as Parameters<typeof SignedInApp>[0]).render();
  return { resync };
}

describe("the v2 socket and resync wiring follows the scope's protocol", () => {
  it("a v2 scope opens the v2 socket and never the v1 socket", () => {
    mountSignedIn(2);
    expect(mockV2Sockets).toHaveLength(1);
    expect(mockV1Sockets).toHaveLength(0);
  });

  it("a v1 scope keeps the v1 socket and never resyncs, on reconnect or on foreground", async () => {
    const listeners: ((status: string) => void)[] = [];
    const listen = jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
      listeners.push(listener as (status: string) => void);
      return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
    });
    try {
      const { resync } = mountSignedIn(1);
      expect(mockV1Sockets).toHaveLength(1);
      expect(mockV2Sockets).toHaveLength(0);
      mockV1Sockets[0]!.onStatus("closed");
      mockV1Sockets[0]!.onStatus("open");
      for (const listener of listeners) listener("active");
      await settle();
      expect(resync).not.toHaveBeenCalled();
    } finally {
      listen.mockRestore();
    }
  });

  // F-T-028-1810: this test used to assert that the FIRST open does not resync, which contradicts PROJECT.md (clients
  // resync over REST on (re)connect) and client-sync section 5; the finding proves that assertion wrong.
  it("a v2 socket resyncs the scope each time it opens, the first open included, and not again for a repeated open", async () => {
    const { resync } = mountSignedIn(2);
    mockV2Sockets[0]!.onStatus("connecting");
    expect(resync).not.toHaveBeenCalled(); // connecting reads nothing
    mockV2Sockets[0]!.onStatus("open");
    await settle();
    expect(resync).toHaveBeenCalledTimes(1);
    mockV2Sockets[0]!.onStatus("closed");
    await settle();
    expect(resync).toHaveBeenCalledTimes(1); // a close alone reads nothing
    mockV2Sockets[0]!.onStatus("open");
    await settle();
    expect(resync).toHaveBeenCalledTimes(2);
    mockV2Sockets[0]!.onStatus("open");
    expect(resync).toHaveBeenCalledTimes(2); // only a transition to open
  });

  it("returning to the foreground resyncs a v2 scope; moving to the background does not", async () => {
    const listeners: ((status: string) => void)[] = [];
    const listen = jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
      listeners.push(listener as (status: string) => void);
      return { remove: () => undefined } as ReturnType<typeof AppState.addEventListener>;
    });
    try {
      const { resync } = mountSignedIn(2);
      expect(listeners).toHaveLength(1);
      listeners[0]!("background");
      expect(resync).not.toHaveBeenCalled();
      listeners[0]!("active");
      await settle();
      expect(resync).toHaveBeenCalledTimes(1);
    } finally {
      listen.mockRestore();
    }
  });
});

describe("production opts into receipt-confirmed consent", () => {
  it("the app root opens its scopes with consentProtocol 2", () => {
    mockOwnerArguments.length = 0;
    const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID }), () => INSTALL_ID);
    mountShimmed(AppRoot, { origins: { http: "http://127.0.0.1:3000", ws: "ws://127.0.0.1:3000" }, store }).render();
    expect(mockOwnerArguments).toHaveLength(1);
    expect(mockOwnerArguments[0]![3]).toEqual({ consentProtocol: 2 });
  });
});
