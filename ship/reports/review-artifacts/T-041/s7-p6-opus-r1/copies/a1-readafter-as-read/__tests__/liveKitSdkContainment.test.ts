/**
 * @jest-environment node
 *
 * D-113 / acceptance probe #106 against the REAL pinned livekit-client 2.26.3: a failed WebSocket upgrade makes the SDK
 * fall back to an HTTPS `/rtc/v1/validate?access_token=...` request. Only synthetic credentials and intercepted
 * transports are used: no network, no device.
 */
import { installFetchGuard } from "../src/calls/fetchGuard";
import { SignalingError, connectRoom } from "../src/calls/liveKitSignaling";
import type { AppEnvironment } from "../src/config";
import { START_MS } from "../test-support/callFakes";

const ROOM_CREDENTIAL = ["synthetic", "room", "credential", "A1b2C3d4"].join(".");
const ORIGIN = "wss://" + ["synthetic", "invalid"].join(".");
const CLOUD_ORIGIN = "wss://" + ["synthetic", "livekit", "cloud"].join(".");
const SINKS = ["log", "info", "warn", "error", "debug", "trace"] as const;

type Globals = Record<string, unknown>;
const g = globalThis as unknown as Globals;

interface World {
  fetched: { url: string; authorization: string | null }[];
  sockets: string[];
  sinkOutput: string[];
}

/** A fresh world per test: RTC and WebSocket stand-ins, an UNGUARDED spy fetch, and spies on every console sink. */
function makeWorld(upgrade: "fail-now" | "fail-later"): World {
  const world: World = { fetched: [], sockets: [], sinkOutput: [] };
  g.RTCPeerConnection = class {
    createDataChannel() {
      return { close() {} };
    }
    close() {}
    getSenders() {
      return [];
    }
    async createOffer() {
      return { type: "offer", sdp: "v=0\r\n" };
    }
    async setLocalDescription() {}
    addTrack() {}
    addTransceiver() {}
  };
  g.LiveKitReactNativeGlobal = { platform: "android" };
  g.WebSocket = class extends EventTarget {
    constructor(url: string) {
      super();
      world.sockets.push(String(url));
      const fail = (): void => {
        const event = new Event("error");
        (this as unknown as { onerror?: (e: Event) => void }).onerror?.(event);
        this.dispatchEvent(event);
      };
      if (upgrade === "fail-now") queueMicrotask(fail);
      else setTimeout(fail, 50);
    }
    close() {}
  };
  g.fetch = async (input: unknown, init?: { headers?: Record<string, string> }) => {
    const headers = new Headers(init?.headers);
    world.fetched.push({ url: String(input), authorization: headers.get("authorization") });
    return new Response("", { status: 401 });
  };
  for (const sink of SINKS) {
    jest.spyOn(console, sink).mockImplementation((...args: unknown[]) => {
      world.sinkOutput.push(args.map(String).join(" "));
    });
  }
  return world;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const loadSdk = (): typeof import("livekit-client") => require("livekit-client");

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ["queueMicrotask", "nextTick", "setImmediate"] });
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function guardedConnect(world: World, serverUrl: string, token: string = ROOM_CREDENTIAL, environment: AppEnvironment = "production") {
  installFetchGuard({ target: globalThis, now: () => START_MS });
  const lk = loadSdk();
  const room = new lk.Room();
  const abort = new AbortController();
  const outcome = connectRoom({
    room,
    serverUrl,
    environment,
    token,
    expiresAtMs: Date.now() + 30_000,
    signal: abort.signal,
    guard: installFetchGuard({ target: globalThis }),
    sdk: lk,
    now: Date.now,
  });
  return { room, abort, outcome, world };
}

describe("pinned livekit-client 2.26.3 credential containment", () => {
  test("control: WITHOUT the guard the failed upgrade really sends the room JWT over HTTPS (acceptance probe #106)", async () => {
    const world = makeWorld("fail-now");
    const lk = loadSdk();
    lk.setLogLevel("silent");
    const room = new lk.Room();
    await expect(room.connect(ORIGIN, ROOM_CREDENTIAL, { maxRetries: 0, websocketTimeout: 500 })).rejects.toBeDefined();
    await room.disconnect();
    const leaked = world.fetched.filter((entry) => entry.url.startsWith("https:") && entry.url.includes("access_token="));
    expect(leaked.length).toBeGreaterThan(0);
    expect(leaked[0]?.url).toContain("/validate");
    expect(leaked[0]?.url).toContain(ROOM_CREDENTIAL);
  });

  test("with the guard: a failed upgrade ends in a fixed connection error and no HTTP(S) request carries the JWT", async () => {
    const world = makeWorld("fail-now");
    const run = await guardedConnect(world, ORIGIN);
    const error = await run.outcome.then(() => null, (caught: unknown) => caught);
    await run.room.disconnect();
    expect(error).toBeInstanceOf(SignalingError);
    expect((error as SignalingError).code).toBe("connection_failed");
    expect(world.fetched).toEqual([]);
    expect(JSON.stringify(error)).not.toContain(ROOM_CREDENTIAL);
  });

  test("with the guard: no log sink sees the JWT, even though the SDK logs at its default level elsewhere", async () => {
    const world = makeWorld("fail-now");
    const run = await guardedConnect(world, ORIGIN);
    await run.outcome.catch(() => undefined);
    await run.room.disconnect();
    expect(world.sinkOutput.join("\n")).not.toContain(ROOM_CREDENTIAL);
  });

  test("positive control: the allowed wss signaling upgrade is where the JWT goes, and unrelated authenticated REST still passes", async () => {
    const world = makeWorld("fail-now");
    const run = await guardedConnect(world, ORIGIN);
    await run.outcome.catch(() => undefined);
    await run.room.disconnect();
    expect(world.sockets.length).toBeGreaterThan(0);
    expect(world.sockets.every((url) => url.startsWith("wss://"))).toBe(true);
    expect(world.sockets.some((url) => url.includes(`access_token=${ROOM_CREDENTIAL}`))).toBe(true);
    await fetch("https://api.example.test/v1/calls/call_x", { method: "POST", headers: { authorization: "Bearer yr1_session" } });
    expect(world.fetched).toEqual([{ url: "https://api.example.test/v1/calls/call_x", authorization: "Bearer yr1_session" }]);
  });

  test("a late fallback after teardown is still refused: the guard outlives abort and disconnect", async () => {
    const world = makeWorld("fail-later");
    const run = await guardedConnect(world, ORIGIN);
    run.abort.abort();
    await run.room.disconnect();
    jest.advanceTimersByTime(5000);
    await run.outcome.catch(() => undefined);
    jest.advanceTimersByTime(5000);
    await Promise.resolve();
    expect(world.fetched).toEqual([]);
    expect(installFetchGuard({ target: globalThis }).isInstalled()).toBe(true);
  });

  test("a loopback ws:// origin that passes build validation still cannot carry the JWT: the SDK is never entered", async () => {
    const world = makeWorld("fail-now");
    const run = await guardedConnect(world, "ws://localhost:7880");
    const error = await run.outcome.then(() => null, (caught: unknown) => caught);
    expect((error as SignalingError).code).toBe("insecure_signaling");
    expect(world.sockets).toEqual([]);
    expect(world.fetched).toEqual([]);
  });

  test("a LiveKit Cloud origin cannot make the SDK send the bearer-token region lookup", async () => {
    const world = makeWorld("fail-now");
    const run = await guardedConnect(world, CLOUD_ORIGIN);
    await run.outcome.catch(() => undefined);
    await run.room.disconnect();
    jest.advanceTimersByTime(10_000);
    await Promise.resolve();
    expect(world.fetched.filter((entry) => entry.url.includes("/settings/regions") || (entry.authorization ?? "").includes(ROOM_CREDENTIAL))).toEqual([]);
    expect(world.fetched).toEqual([]);
  });

  // D-241 Q2(a): the one ws:// case. The SDK's fallback for it is plain http://, which must never see the JWT.
  describe.each(["ws://127.0.0.1:7880", "ws://localhost:7880", "ws://[::1]:7880"])("development over %s", (serverUrl) => {
    test("control: WITHOUT the guard the failed upgrade sends the room JWT over http://", async () => {
      const world = makeWorld("fail-now");
      const lk = loadSdk();
      lk.setLogLevel("silent");
      const room = new lk.Room();
      await expect(room.connect(serverUrl, ROOM_CREDENTIAL, { maxRetries: 0, websocketTimeout: 500 })).rejects.toBeDefined();
      await room.disconnect();
      expect(world.fetched.some((entry) => entry.url.startsWith("http://") && entry.url.includes(ROOM_CREDENTIAL))).toBe(true);
    });

    test("with the guard: the JWT goes only to the ws:// signaling address, and nothing goes over HTTP", async () => {
      const world = makeWorld("fail-now");
      const run = await guardedConnect(world, serverUrl, ROOM_CREDENTIAL, "development");
      const error = await run.outcome.then(() => null, (caught: unknown) => caught);
      await run.room.disconnect();
      jest.advanceTimersByTime(10_000);
      await Promise.resolve();
      expect((error as SignalingError).code).toBe("connection_failed");
      expect(world.sockets.some((url) => url.includes(`access_token=${ROOM_CREDENTIAL}`))).toBe(true);
      expect(world.sockets.every((url) => url.startsWith(`${serverUrl}/`))).toBe(true);
      expect(world.fetched).toEqual([]);
      expect(world.sinkOutput.join("\n")).not.toContain(ROOM_CREDENTIAL);
    });
  });
});
