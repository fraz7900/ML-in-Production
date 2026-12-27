/**
 * T-048 A6a, F-T-048-442: the random part of the waiting times. The check that three failed connections ask for (441 and
 * F-T-053-352 once stood here) is one rule of its own since A7d: a7dFixes.
 */
import { connectEvents, type SocketFactory } from "../src/events/eventSocket";
import { AuthController, type SessionApi } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { ApiError } from "../src/api/errors";
import { INSTALL_ID, TOKEN } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const KEY = "yaarian.session";

/** A sign-in that ends soon, so that its renewal is due. */
async function signedIn(chance: () => number) {
  const expiresAt = new Date(Date.now() + 1000).toISOString();
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify({ ...sessionOf("A"), expiresAt }) });
  const reply = deferred<{ expiresAt: string }>();
  const timers: number[] = [];
  const auth = new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => Promise.reject(new Error("no")), undefined, undefined, {
    api: { renewSession: () => reply.promise, deleteSession: async () => undefined } as unknown as SessionApi,
    schedule: (_run, delayMs) => {
      timers.push(delayMs);
      return () => undefined;
    },
    chance,
  });
  await auth.load();
  await flush();
  return { reply, timers };
}

describe("442: phones that lost the server together do not ask again together", () => {
  const socketDelays = (chance: () => number) => {
    jest.useFakeTimers();
    const sockets: { onclose: (() => void) | null }[] = [];
    const createSocket = (() => {
      const made = { onopen: null, onmessage: null, onclose: null, onerror: null, close: () => undefined };
      sockets.push(made);
      return made;
    }) as unknown as SocketFactory;
    const stop = connectEvents({ url: "wss://x.test/v1/events", token: TOKEN, onEvent: jest.fn(), onStatus: jest.fn(), createSocket, chance });
    const delays = [0, 1, 2, 3, 4, 5, 6].map(() => {
      const before = sockets.length;
      sockets.at(-1)!.onclose!();
      const start = Date.now();
      jest.advanceTimersToNextTimer();
      expect(sockets).toHaveLength(before + 1);
      return Date.now() - start;
    });
    stop();
    jest.useRealTimers();
    return delays;
  };

  it("the socket's waits are shortened by a random part, never lengthened past the cap", () => {
    expect(socketDelays(() => 0)).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
    expect(socketDelays(() => 0.999)).toEqual([501 + 4995, 1001 + 4995, 2002 + 4995, 4004, 8008, 15015, 15015]); // first three: A7f, A7i
  });

  it.each([
    [0, 16_000],
    [0.5, 23_000],
  ])("the next look at a due renewal waits a random part longer (chance %d)", async (chance, delayMs) => {
    const t = await signedIn(() => chance);
    t.reply.reject(new ApiError("network", 0));
    await flush();
    expect(t.timers).toContain(delayMs);
  });
});
