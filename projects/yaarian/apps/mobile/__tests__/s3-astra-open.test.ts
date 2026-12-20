// 1810. Mount helper adapted from consentV2Wiring.test.ts at 682c50f. Run in apps/mobile/__tests__.
import { SessionScope } from "../src/sync/sessionScope";
import { consentSyncFor } from "../src/viewmodel/consentSync";
import { receiptApi, state } from "../test-support/receiptHarness";
import { EventBus } from "../src/events/bus";

import { SignedInApp } from "../src/SignedInApp";
import { FRIENDSHIP, ME } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { loaderOf, setLoaders } from "../test-support/uiHarness";
import { sessionOf } from "../test-support/storageFakes";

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

test("1810 first open must resync existing consent per client-sync section 5", async () => {
  setLoaders([loaderOf({ items: [] }), loaderOf({ interests: [], languages: [] }), loaderOf({})]);
  const fake = receiptApi();
  const scope = new SessionScope({api:fake.offerApi as never, bus:new EventBus(), consentProtocol:2});
  const props = { api: {}, session: sessionOf("A", ME), wsOrigin: "", onSignOut: jest.fn(), scope };
  mountShimmed(SignedInApp, props as unknown as Parameters<typeof SignedInApp>[0]).render();
  const sync = consentSyncFor(scope, FRIENDSHIP)!;
  sync.attach();
  const load = sync.load();
  fake.gets[0]!.answer.resolve(state(true,true));
  await load;
  // A change on another session before the socket opens cannot arrive on this connection.
  mockV2Sockets[0]!.onStatus("open");
  expect(fake.gets.length).toBe(2);
});
