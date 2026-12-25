/** The renewal through the real AppRoot and SignedInApp: the socket trigger, the check after 16 seconds, a failing load. */
import { AppState } from "react-native";

import { AppRoot } from "../App";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { DAY, HOUR, iso, KEY } from "../test-support/pr200";
import { mountShimmed } from "../test-support/reactShim";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

type Element = { type: unknown; props: Record<string, unknown> };
class FakeSocket {
  static opened: FakeSocket[] = [];
  protocol = "yaarian.v1";
  onopen: (() => void) | null = null;
  onmessage: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    FakeSocket.opened.push(this);
  }
  close(): void {}
}

const globals = globalThis as unknown as { WebSocket: unknown };
const realSocket = globals.WebSocket;

beforeEach(() => {
  FakeSocket.opened = [];
  globals.WebSocket = FakeSocket;
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation(() => ({ remove: () => undefined }) as ReturnType<typeof AppState.addEventListener>);
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
  jest.spyOn(Math, "random").mockReturnValue(0); // exact waits; their spread has its own tests (F-T-048-442)
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  globals.WebSocket = realSocket;
});

/** The signed-in app, mounted, with one day left; `renewal` answers each renewal. */
async function mountSignedIn(renewal: () => Promise<Response>) {
  const storage = memoryStorage({
    "yaarian.installId": INSTALL_ID,
    [KEY]: JSON.stringify({ ...sessionOf("A"), expiresAt: iso(Date.now() + DAY) }),
  });
  const sent = { renewals: 0 };
  const fetchImpl = (async (url: string) => {
    if (!url.endsWith("/v1/session/renew")) return new Response(null, { status: 503 });
    sent.renewals += 1;
    return renewal();
  }) as unknown as typeof fetch;
  const root = mountShimmed(AppRoot as unknown as (props: object) => Element, {
    origins: { http: "https://api.example.test", ws: "wss://api.example.test" },
    store: new SessionStore(storage, () => INSTALL_ID),
    fetchImpl,
  });
  root.render();
  await flush();
  const signedIn = root.render();
  mountShimmed(signedIn.type as (props: object) => Element, signedIn.props).render();
  const expiry = (): string => (JSON.parse(storage.data.get(KEY)!) as { expiresAt: string }).expiresAt;
  return { sent, expiry, socket: FakeSocket.opened[0]! };
}

async function passes(ms: number): Promise<void> {
  jest.advanceTimersByTime(ms);
  await flush();
}

test("offline at the start, online after 20 seconds: a renewal follows within about 15 seconds, without a return", async () => {
  const fresh = iso(Date.now() + 30 * DAY);
  let online = false;
  const app = await mountSignedIn(async () =>
    online ? jsonResponse({ expiresAt: fresh }, 200) : Promise.reject(new Error("offline")),
  );
  await passes(16_000); // in two steps: the check sets the next one only after its attempt has ended
  await passes(4_000);
  online = true;
  app.socket.onopen!();
  await flush();
  expect(app.sent.renewals).toBe(2); // the check at 16 s; the socket, 4 s after it, is within the wait
  await passes(13_000);
  expect(app.sent.renewals).toBe(3);
  expect(app.expiry()).toBe(fresh);
});

test("363 the socket opening is a trigger of its own: an hour after a success that left the sign-in due", async () => {
  const fresh = iso(Date.now() + 30 * DAY);
  let expiresAt = iso(Date.now() + DAY);
  const app = await mountSignedIn(async () => jsonResponse({ expiresAt }, 200));
  expiresAt = fresh;
  await passes(HOUR);
  app.socket.onclose!();
  await flush();
  expect(app.sent.renewals).toBe(1);
  app.socket.onopen!();
  await flush();
  expect(app.sent.renewals).toBe(2);
  expect(app.expiry()).toBe(fresh);
});

test("365 a load() that rejects is handled at the start and on \"Try again\"", async () => {
  const load = AuthController.prototype.load;
  let calls = 0;
  jest.spyOn(AuthController.prototype, "load").mockImplementation(function (this: AuthController) {
    calls += 1;
    return load.call(this).then(() => Promise.reject(new Error("subscriber")));
  });
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  storage.getItem = async () => Promise.reject(new Error("read failed"));
  const root = mountShimmed(AppRoot as unknown as (props: object) => Element, {
    origins: { http: "https://api.example.test", ws: "wss://api.example.test" },
    store: new SessionStore(storage, () => INSTALL_ID),
  });
  root.render();
  await flush();
  const screen = root.render();
  const [, tryAgain] = screen.props.children as Element[];
  (tryAgain!.props.onPress as () => void)();
  await flush();
  expect(calls).toBe(2);
});
