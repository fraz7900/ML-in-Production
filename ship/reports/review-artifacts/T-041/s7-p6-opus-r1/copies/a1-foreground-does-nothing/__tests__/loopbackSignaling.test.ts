/**
 * T-039 S1, D-241 Q2(a), D-269: the room JWT may travel over `ws://` only to a loopback address, only in a build with
 * `__DEV__`, only in the development or test environment. Everything else stays refused before SDK entry.
 * The release build itself is checked in releaseBundle.test.ts, the real SDK in liveKitSdkContainment.test.ts.
 */
import { createAudioQueue } from "../src/calls/audioQueue";
import { createCallRuntime } from "../src/calls/callRuntime";
import { callRuntimeFor } from "../src/calls/callScope";
import { SignalingError, connectRoom, type ConnectDeps } from "../src/calls/liveKitSignaling";
import type { NativeCallDeps } from "../src/calls/nativeBridges";
import type { AppEnvironment } from "../src/config";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CALL_ID, FakeApi, FakeClock, ME, incoming, iso, ringing, settle, validToken, view } from "../test-support/callFakes";
import { FakeAudioBridge, FakeCapture, FakeRoom, flush, type Log } from "../test-support/mediaFakes";

const NOW = Date.parse("2026-12-16T12:00:00.000Z");
const LOOPBACK_WS = ["ws://127.0.0.1:7880", "ws://localhost:7880", "ws://[::1]:7880"];
const LOOPBACK_WSS = ["wss://127.0.0.1:7880", "wss://localhost:7880", "wss://[::1]:7880"];
const DEV_ENVIRONMENTS: AppEnvironment[] = ["development", "test"];
/** `undefined` and "qa" cannot be written in typed code; they stand for a JavaScript caller and a new name. */
const CLOSED_ENVIRONMENTS = ["staging", "production", null, undefined, "qa"] as (AppEnvironment | null)[];

const NEVER_ALLOWED = [
  ...["ws://192.168.1.5:7880", "ws://10.0.2.2:7880", "ws://172.16.0.1:7880", "ws://169.254.1.1:7880", "ws://[fe80::1]:7880"],
  ...["ws://0.0.0.0:7880", "ws://127.0.0.2:7880", "ws://127.1:7880", "ws://2130706433:7880", "ws://[::ffff:127.0.0.1]:7880"],
  ...["ws://[0:0:0:0:0:0:0:1]:7880", "wss://192.168.1.5:7880"],
  ...["ws://rtc.example.test", "ws://localhost.:7880", "ws://rtc.localhost:7880", "ws://localhost.example.test", "ws://127.0.0.1.example.test"],
  ...["ws://127.0.0.1:7880/rtc", "ws://127.0.0.1:7880//", "ws://127.0.0.1:7880/.", "ws://127.0.0.1:7880?", "ws://127.0.0.1:7880/?access_token=x", "ws://127.0.0.1:7880/#x"],
  ...[`ws://${"name"}:${"word"}@127.0.0.1:7880`, "ws://127.0.0.1@rtc.example.test", "ws://rtc.example.test@127.0.0.1:7880"],
  ...["http://127.0.0.1:7880", "https://127.0.0.1:7880", " ws://127.0.0.1:7880", "ws://127.0.0.1:7880 ", "127.0.0.1:7880", "ws:127.0.0.1:7880"],
];

const globals = globalThis as unknown as { __DEV__: boolean };
const realDev = globals.__DEV__;
afterEach(() => {
  globals.__DEV__ = realDev;
});

async function attempt(serverUrl: string, environment: AppEnvironment | null) {
  const log: string[] = [];
  const deps: ConnectDeps = {
    room: { connect: async (url) => void log.push(`connect:${url}`) },
    serverUrl,
    environment,
    token: "synthetic-room-jwt",
    expiresAtMs: NOW + 30_000,
    signal: new AbortController().signal,
    guard: { isInstalled: () => true, protect: () => void log.push("protect") },
    sdk: { setLogLevel: () => void log.push("silent") },
    now: () => NOW,
  };
  const code = await connectRoom(deps).then(
    () => "connected",
    (error: unknown) => (error instanceof SignalingError ? error.code : "not_a_signaling_error"),
  );
  return { code, log };
}

const refused = { code: "insecure_signaling", log: [] };

describe("the loopback exception (D-241 Q2(a))", () => {
  test("control: this suite runs with __DEV__ true", () => {
    expect(realDev).toBe(true);
  });

  describe.each(DEV_ENVIRONMENTS)("a __DEV__ build in %s", (environment) => {
    test.each(LOOPBACK_WS)("accepts %s, guarding the token before the SDK sees it", async (serverUrl) => {
      expect(await attempt(serverUrl, environment)).toEqual({ code: "connected", log: ["silent", "protect", `connect:${serverUrl}`] });
    });

    test("hands the SDK the canonical origin that was validated, not the raw string", async () => {
      expect((await attempt("ws://127.0.0.1:7880/", environment)).log).toContain("connect:ws://127.0.0.1:7880");
    });

    test.each(NEVER_ALLOWED)("still refuses %j before any SDK entry", async (serverUrl) => {
      expect(await attempt(serverUrl, environment)).toEqual(refused);
    });
  });

  test.each(CLOSED_ENVIRONMENTS)("environment %s refuses every loopback address, ws and wss, even with __DEV__", async (environment) => {
    for (const serverUrl of [...LOOPBACK_WS, ...LOOPBACK_WSS]) expect(await attempt(serverUrl, environment)).toEqual(refused);
  });

  test.each([...DEV_ENVIRONMENTS, ...CLOSED_ENVIRONMENTS])("without __DEV__, environment %s refuses every loopback address", async (environment) => {
    globals.__DEV__ = false;
    for (const serverUrl of [...LOOPBACK_WS, ...LOOPBACK_WSS]) expect(await attempt(serverUrl, environment)).toEqual(refused);
  });

  test.each(["wss://192.168.1.5:7880", "wss://203.0.113.7", "wss://intranet", "wss://rtc.example.test:443", " wss://rtc.example.test"])(
    "production refuses %j, as the token schema already does",
    async (serverUrl) => {
      expect(await attempt(serverUrl, "production")).toEqual(refused);
    },
  );

  test.each([...DEV_ENVIRONMENTS, ...CLOSED_ENVIRONMENTS])("a wss DNS origin still connects in environment %s", async (environment) => {
    expect((await attempt("wss://rtc.example.test/", environment)).log).toContain("connect:wss://rtc.example.test");
  });
});

/** The native stack with fakes: everything between an accepted call and `room.connect` is the real code. */
function fakeNative() {
  const log: Log = [];
  const room = new FakeRoom(log);
  const native: NativeCallDeps = {
    audio: createAudioQueue(new FakeAudioBridge(log)),
    capture: new FakeCapture(log),
    createRoom: () => room,
    sdk: { setLogLevel: () => undefined },
    guard: { isInstalled: () => true, protect: () => undefined },
  };
  return { room, native };
}

const SERVER = "ws://127.0.0.1:7880";

describe("the environment reaches the signaling gate", () => {
  // FakeApi skips the token schema, so only the signaling gate can refuse here.
  test.each([
    ["development", [SERVER]],
    ["staging", []],
    ["production", []],
    [null, []],
  ] as const)("through createCallRuntime: %s", async (environment, expected) => {
    const clock = new FakeClock();
    const api = new FakeApi([], { mode: "auto", now: clock.now });
    const fetchToken = jest.spyOn(api, "fetchRoomToken").mockImplementation(async () => ({ ...validToken(clock.now()), serverUrl: SERVER }));
    const bus = new EventBus();
    const { room, native } = fakeNative();
    const { controller } = createCallRuntime({ api, bus, selfId: ME, environment, native, blockPeer: async () => undefined, now: clock.now, setTimer: clock.setTimer, acceptEnabled: true });
    const call = incoming(clock);
    bus.publish(ringing(call));
    controller.accept(controller.snapshot().gen, call.id);
    await settle();
    api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await flush();
    expect(fetchToken).toHaveBeenCalled();
    expect(room.connectCalls.map((entry) => entry.url)).toEqual(expected);
  });

  test.each([
    ["development", [SERVER]],
    ["staging", []],
  ] as const)("through callRuntimeFor and the real call API: %s", async (environment, expected) => {
    const clock = new FakeClock();
    const call = incoming(clock);
    const paths: string[] = [];
    // The call API checks the lifetime against the real clock. In staging its token schema already refuses `ws://`.
    const reply = { token: "aaa.bbb.ccc", serverUrl: SERVER, expiresAt: iso(Date.now() + 30_000) };
    const send = async ({ path, response }: { path: string; response: { parse(value: unknown): unknown } }) => {
      paths.push(path);
      return path.endsWith("/token") ? response.parse(reply) : view({ ...call, state: "accepted" }, true);
    };
    const scope = new SessionScope({ api: { send } as never, bus: new EventBus() });
    const { room, native } = fakeNative();
    const { controller } = callRuntimeFor(scope, { selfId: ME, environment, native, now: clock.now, setTimer: clock.setTimer, acceptEnabled: true })!;
    scope.bus.publish(ringing(call));
    controller.accept(controller.snapshot().gen, call.id);
    await flush();
    await flush();
    expect(paths).toContain(`/v1/calls/${CALL_ID}/token`);
    expect(room.connectCalls.map((entry) => entry.url)).toEqual(expected);
    scope.close();
  });
});
