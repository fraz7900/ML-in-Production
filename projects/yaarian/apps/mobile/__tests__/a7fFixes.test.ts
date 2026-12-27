/** T-052 A7f: phones that a restarting server lets go at once do not come back in one second (F-T-052-290). */
import { connectEvents, type SocketFactory } from "../src/events/eventSocket";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { INSTALL_ID, TOKEN } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { memoryStorage, sessionOf, tokenFor } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

afterEach(() => jest.useRealTimers());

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
  expect(waits).toEqual([501 + 4995, 1001 + 4995]);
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
