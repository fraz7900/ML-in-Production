import { SIGNALING_CONNECT_TIMEOUT_MS, SignalingError, connectRoom, type ConnectDeps } from "../src/calls/liveKitSignaling";
import { START_MS, settle } from "../test-support/callFakes";

const URL_OK = "wss://rtc.example.test";
const ROOM_CREDENTIAL = "synthetic-room-jwt";

function setup(overrides: Partial<ConnectDeps> = {}) {
  const log: string[] = [];
  const connects: { url: string; token: string; options: unknown }[] = [];
  let now = START_MS;
  const abort = new AbortController();
  const deps: ConnectDeps = {
    room: {
      connect: (url, token, options) => {
        log.push("room:connect");
        connects.push({ url, token, options });
        return Promise.resolve();
      },
    },
    serverUrl: URL_OK,
    environment: "production",
    token: ROOM_CREDENTIAL,
    expiresAtMs: START_MS + 30_000,
    signal: abort.signal,
    guard: {
      isInstalled: () => true,
      protect: (token) => {
        log.push(`guard:protect:${token === ROOM_CREDENTIAL ? "token" : "other"}`);
      },
    },
    sdk: { setLogLevel: (level) => log.push(`sdk:log:${level}`) },
    now: () => now,
    ...overrides,
  };
  return { deps, log, connects, abort, setNow: (value: number) => (now = value) };
}

const codeOf = async (promise: Promise<unknown>): Promise<string> => {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  expect(error).toBeInstanceOf(SignalingError);
  return (error as SignalingError).code;
};

describe("room signaling adapter (D-113)", () => {
  test("connects once to a wss DNS origin with retries off and a finite timeout (success control)", async () => {
    const t = setup();
    await connectRoom(t.deps);
    expect(t.connects).toHaveLength(1);
    expect(t.connects[0]).toMatchObject({ url: URL_OK, token: ROOM_CREDENTIAL });
    expect(t.connects[0]?.options).toMatchObject({ maxRetries: 0, websocketTimeout: SIGNALING_CONNECT_TIMEOUT_MS });
    expect(Number.isFinite(SIGNALING_CONNECT_TIMEOUT_MS)).toBe(true);
    expect(SIGNALING_CONNECT_TIMEOUT_MS).toBeGreaterThan(0);
  });

  test("silences the SDK log and protects the token with the egress guard BEFORE the SDK sees it", async () => {
    const t = setup();
    await connectRoom(t.deps);
    expect(t.log).toEqual(["sdk:log:silent", "guard:protect:token", "room:connect"]);
  });

  test.each([
    ["ws loopback hostname", "ws://localhost:7880"],
    ["ws loopback address", "ws://127.0.0.1:7880"],
    ["ws loopback v6", "ws://[::1]:7880"],
    ["ws DNS", "ws://rtc.example.test"],
    ["https", "https://rtc.example.test"],
    ["http", "http://rtc.example.test"],
    ["not a URL", "rtc.example.test"],
    ["a wss URL with credentials", `wss://${"name"}:${"word"}@rtc.example.test`],
    ["a wss URL with a query", "wss://rtc.example.test/?access_token=x"],
    ["a wss URL with a fragment", "wss://rtc.example.test/#x"],
  ])("refuses %s before any SDK entry", async (_name, serverUrl) => {
    const t = setup({ serverUrl });
    expect(await codeOf(connectRoom(t.deps))).toBe("insecure_signaling");
    expect(t.log).toEqual([]);
  });

  test("withholds Room connect when the egress guard is not installed", async () => {
    const t = setup({ guard: { isInstalled: () => false, protect: () => undefined } });
    expect(await codeOf(connectRoom(t.deps))).toBe("guard_unavailable");
    expect(t.log).toEqual([]);
  });

  test("refuses credentials that expired behind audio setup, exactly at expiry, but not one millisecond before", async () => {
    const expired = setup();
    expired.setNow(START_MS + 30_000);
    expect(await codeOf(connectRoom(expired.deps))).toBe("token_expired");
    expect(expired.log).toEqual([]);
    const fresh = setup();
    fresh.setNow(START_MS + 29_999);
    await connectRoom(fresh.deps);
    expect(fresh.connects).toHaveLength(1);
  });

  test("an already aborted slot never enters the SDK", async () => {
    const t = setup();
    t.abort.abort();
    expect(await codeOf(connectRoom(t.deps))).toBe("aborted");
    expect(t.log).toEqual([]);
  });

  test("maps any SDK failure to a fixed code and never forwards the raw error, URL or token", async () => {
    const t = setup({
      room: { connect: () => Promise.reject(new Error(`WebSocket error wss://rtc.example.test/rtc?access_token=${ROOM_CREDENTIAL}`)) },
    });
    const error = await connectRoom(t.deps).then(() => null, (caught: unknown) => caught);
    expect(error).toBeInstanceOf(SignalingError);
    expect((error as SignalingError).code).toBe("connection_failed");
    expect((error as Error).message).toBe("connection_failed");
    expect(JSON.stringify(error)).not.toContain(ROOM_CREDENTIAL);
    expect((error as Error).stack).not.toContain(ROOM_CREDENTIAL);
    expect((error as { cause?: unknown }).cause).toBeUndefined();
  });

  test("an abort that lands during connect is reported as aborted, whatever the SDK says", async () => {
    const t = setup();
    t.deps.room = {
      connect: () => {
        t.abort.abort();
        return Promise.reject(new Error("closed"));
      },
    };
    expect(await codeOf(connectRoom(t.deps))).toBe("aborted");
  });

  test("an abort that lands after connect succeeded is still reported, so the caller disconnects", async () => {
    const t = setup();
    t.deps.room = {
      connect: () => {
        t.abort.abort();
        return Promise.resolve();
      },
    };
    expect(await codeOf(connectRoom(t.deps))).toBe("aborted");
    await settle();
  });

  test("a synchronous throw from the SDK is also a fixed code", async () => {
    const t = setup({
      room: {
        connect: () => {
          throw new Error(ROOM_CREDENTIAL);
        },
      },
    });
    expect(await codeOf(connectRoom(t.deps))).toBe("connection_failed");
  });
});
