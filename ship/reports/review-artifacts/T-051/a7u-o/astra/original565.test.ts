import { startApp } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/realApp/world"; // first: it settles which React the rest gets
import { connectEvents } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/events/eventSocket";
import { AuthController } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/session/authController";
import { SessionStore } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/src/session/sessionStore";
import { INSTALL_ID, ME } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/fixtures";
import { memoryStorage, sessionOf } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/apps/mobile/test-support/storageFakes";

beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());
afterEach(() => jest.restoreAllMocks());

function makeAuth() {
  const disk = memoryStorage({
    "yaarian.installId": INSTALL_ID,
    "yaarian.session": JSON.stringify(sessionOf("A", ME)),
  });
  const store = new SessionStore(disk, () => INSTALL_ID);
  const accountStatus = jest.fn(async () => ({ status: "active" as const }));
  const auth = new AuthController(store, jest.fn(), () => new Date(), undefined, {
    api: {
      renewSession: async () => sessionOf("A", ME),
      deleteSession: async () => undefined,
      accountStatus,
    },
  });
  return { auth, accountStatus, token: sessionOf("A", ME).sessionToken };
}

describe("T-048 A7k2: clock, return floor, late suspended, and App.tsx:208", () => {
  it("562: after a sleep (wall clock jumps forward 1 hour while timers stood still), a return shortens a long wait to 0.5-6 s", async () => {
    const sockets: { onopen?: () => void; onclose?: () => void; close: () => void }[] = [];
    const orig = (globalThis as { WebSocket: unknown }).WebSocket;
    (globalThis as { WebSocket: unknown }).WebSocket = class {
      onopen?: () => void;
      onclose?: () => void;
      constructor() { sockets.push(this); }
      close() {}
    };
    let fakeWall = 1_700_000_000_000;
    let onFg: (() => void) | undefined;
    jest.spyOn(Date, "now").mockImplementation(() => fakeWall);
    jest.spyOn(Math, "random").mockReturnValue(0);
    try {
      const stop = connectEvents({
        url: "wss://api.example.test/v1/events",
        token: "yr1_" + "a".repeat(43),
        onEvent: jest.fn(),
        onStatus: jest.fn(),
        onForeground: (cb) => {
          onFg = cb;
          return () => undefined;
        },
      });
      // Fail twice so next backoff is 2000 ms (longer than firstWait 1000 ms).
      sockets[0]!.onclose?.();
      await jest.advanceTimersByTimeAsync(1_000);
      sockets[1]!.onclose?.();
      fakeWall += 3_600_000; // sleep where wall clock moved on, timers stood still
      onFg?.();
      await jest.advanceTimersByTimeAsync(1_100);
      expect(sockets).toHaveLength(3);
      stop();
    } finally {
      (globalThis as { WebSocket: unknown }).WebSocket = orig;
    }
  });

  it("563: enforces the 60 s floor on returns, while Check again still asks at once", async () => {
    const { auth, accountStatus, token } = makeAuth();
    await auth.load();
    expect(auth.getView().state.kind).toBe("signedIn");
    await auth.checkAccount();
    expect(accountStatus).toHaveBeenCalledTimes(1);

    // Start a fresh watch right after lastAsked; a return 10 s later must NOT ask.
    auth.connectionRefused(token, true);
    await jest.advanceTimersByTimeAsync(10_000);
    auth.onForeground();
    await jest.advanceTimersByTimeAsync(0);
    expect(accountStatus).toHaveBeenCalledTimes(1);

    // "Check again" (direct checkAccount) still asks at once.
    await auth.checkAccount();
    expect(accountStatus).toHaveBeenCalledTimes(2);
  });

  it("565: a slow 403 suspended from before connectionAccepted() does not bar an active person", async () => {
    const { auth, accountStatus, token } = makeAuth();
    await auth.load();
    expect(auth.getView().state.kind).toBe("signedIn");
    const sentBefore = auth.currentAsked();
    auth.connectionAccepted();
    auth.suspended(token, sentBefore);
    expect(auth.getView().barred).toBeNull();

    // A current refusal (same or newer, or unspecified) still bars.
    accountStatus.mockImplementationOnce(async () => ({ status: "suspended" as const, until: null, reason: "rules" as const }) as never);
    auth.suspended(token, auth.currentAsked() + 1);
    expect(auth.getView().barred).not.toBeNull();
  });

  it("566 (App.tsx:208): losing one accepted connection triggers a status watch through AppRoot", async () => {
    const app = startApp();
    await app.pass();
    await app.online();
    await app.pass();
    app.server.refusal = "suspended";
    await app.reconnect().catch(() => undefined);
    await app.pass(15_000);
    // If App.tsx:208 drops `accepted`, a single lost accepted connection never starts the watch.
    expect(app.text()).toContain("Check again");
    expect(app.problems).toEqual([]);
    app.unmount();
  });

  it("617: returning right after a long accepted connection closes keeps the random wait from the loss", async () => {
    const sockets: { onopen?: () => void; onclose?: () => void; protocol: string; close: () => void }[] = [];
    const orig = (globalThis as { WebSocket: unknown }).WebSocket;
    (globalThis as { WebSocket: unknown }).WebSocket = class {
      onopen?: () => void;
      onclose?: () => void;
      protocol = "yaarian.v1";
      constructor() { sockets.push(this); }
      close() {}
    };
    let onFg: (() => void) | undefined;
    jest.spyOn(Math, "random").mockReturnValue(0); // firstWait = 1000 ms
    try {
      const stop = connectEvents({
        url: "wss://api.example.test/v1/events",
        token: "yr1_" + "a".repeat(43),
        onEvent: jest.fn(),
        onStatus: jest.fn(),
        onForeground: (cb) => {
          onFg = cb;
          return () => undefined;
        },
      });
      sockets[0]!.onopen?.();
      await jest.advanceTimersByTimeAsync(120_000);
      sockets[0]!.onclose?.();
      onFg?.(); // returns in the same moment as the loss
      await jest.advanceTimersByTimeAsync(100);
      // Must NOT reconnect immediately after 100 ms; the wait counts from the loss (1000 ms here).
      expect(sockets).toHaveLength(1);
      await jest.advanceTimersByTimeAsync(1_000);
      expect(sockets).toHaveLength(2);
      stop();
    } finally {
      (globalThis as { WebSocket: unknown }).WebSocket = orig;
    }
  });
});
