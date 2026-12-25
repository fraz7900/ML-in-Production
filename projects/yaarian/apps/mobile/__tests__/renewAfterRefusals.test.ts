/**
 * T-048 A6a, F-T-048-441, F-T-053-352 and F-T-048-442: the check that three failed connections ask for, and the random
 * part of the waiting times.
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
const FRESH = () => ({ expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString() });

async function signedIn(chance?: () => number, endsInMs?: number) {
  const expiry = endsInMs === undefined ? FRESH() : { expiresAt: new Date(Date.now() + endsInMs).toISOString() };
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify({ ...sessionOf("A"), ...expiry }) });
  const replies: ReturnType<typeof deferred<{ expiresAt: string }>>[] = [];
  const statuses = jest.fn(async () => ({ status: "suspended" as const, until: null, reason: "rules" as const }));
  const timers: { delayMs: number; run: () => void }[] = [];
  const api = {
    renewSession: () => {
      const reply = deferred<{ expiresAt: string }>();
      replies.push(reply);
      return reply.promise;
    },
    accountStatus: statuses,
    deleteSession: async () => undefined,
  } as unknown as SessionApi;
  const auth = new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => Promise.reject(new Error("no")), undefined, undefined, {
    api,
    schedule: (run, delayMs) => {
      timers.push({ delayMs, run });
      return () => undefined;
    },
    ...(chance === undefined ? {} : { chance }),
  });
  await auth.load();
  await flush();
  const token = sessionOf("A").sessionToken;
  const succeed = async (index: number) => {
    replies[index]!.resolve(FRESH());
    await flush();
  };
  return { auth, token, replies, statuses, timers, storage, succeed };
}

describe("441: three failed connections lead to one check that is sent after them", () => {
  it("a renewal that was out before does not count: one more follows it, never two at once", async () => {
    const t = await signedIn();
    expect(t.replies).toHaveLength(1); // the start's own
    const first = t.auth.renewNow(t.token);
    const second = t.auth.renewNow(t.token);
    expect(t.replies).toHaveLength(1);
    await t.succeed(0);
    expect(t.replies).toHaveLength(2);
    t.replies[1]!.reject(new ApiError("unauthorized", 401));
    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
    await t.auth.settled();
    expect(t.replies).toHaveLength(2);
    expect([t.auth.getView().state.kind, t.storage.data.has(KEY)]).toEqual(["signedOut", false]);
  });

  it("the follow-up that gets no answer says so, and nothing loops", async () => {
    const t = await signedIn();
    const asked = [t.auth.renewNow(t.token), t.auth.renewNow(t.token)];
    await t.succeed(0);
    t.replies[1]!.reject(new ApiError("network", 0));
    await expect(Promise.all(asked)).resolves.toEqual([false, false]);
    await flush();
    expect(t.replies).toHaveLength(2);
  });
});

describe("352: a renewal that the refused connections asked for also asks how the account stands", () => {
  it("once, and only after that renewal", async () => {
    const t = await signedIn();
    void t.auth.renewNow(t.token);
    await t.succeed(0);
    expect(t.statuses).toHaveBeenCalledTimes(0); // the earlier one is not the check
    await t.succeed(1);
    expect(t.statuses).toHaveBeenCalledTimes(1);
    expect(t.auth.getView().barred).not.toBeNull();
  });

  it("a later renewal of another kind asks no more", async () => {
    const t = await signedIn();
    await t.succeed(0);
    t.statuses.mockResolvedValue({ status: "active" } as never);
    void t.auth.renewNow(t.token);
    await t.succeed(1);
    jest.spyOn(performance, "now").mockReturnValue(performance.now() + 2 * 60 * 60 * 1000); // past the hour
    t.auth.checkSignIn(t.token);
    await t.succeed(2);
    expect(t.statuses).toHaveBeenCalledTimes(1);
    jest.restoreAllMocks();
  });

  it("a renewal of another kind asks nothing", async () => {
    const t = await signedIn();
    await t.succeed(0);
    t.auth.checkSignIn(t.token);
    await flush();
    expect(t.statuses).toHaveBeenCalledTimes(0);
  });
});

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
    expect(socketDelays(() => 0.999)).toEqual([501, 1001, 2002, 4004, 8008, 15015, 15015]);
  });

  it.each([
    [0, 16_000],
    [0.5, 23_000],
  ])("the next look at a due renewal waits a random part longer (chance %d)", async (chance, delayMs) => {
    const t = await signedIn(() => chance, 1000); // due: the sign-in ends soon
    t.replies[0]!.reject(new ApiError("network", 0));
    await flush();
    expect(t.timers.map((timer) => timer.delayMs)).toContain(delayMs);
  });
});
