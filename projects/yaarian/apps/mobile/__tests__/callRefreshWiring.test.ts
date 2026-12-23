/**
 * F-T-015-602: `controller.refresh()` must run on every socket open and on every app foreground, so a lost cancel or end
 * on a ringing call, and a joining or active call, are re-checked over REST (docs/call-lifecycle.md, "Reconciliation
 * ordering"). The saved reproduction (p2-opus-repro-602) checks the source; these tests drive the behaviour.
 */
import { createCallRuntime, type CallRuntimeDeps } from "../src/calls/callRuntime";
import type { NativeCallDeps } from "../src/calls/nativeBridges";
import { refreshOnSocketStatus, watchForeground, type AppStateLike } from "../src/calls/refreshTriggers";
import { createAudioQueue } from "../src/calls/audioQueue";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { CALL_ID, ME } from "../test-support/fixtures";
import { FakeApi, FakeClock, callEvent, incoming, ringing, settle, view } from "../test-support/callFakes";
import { FakeAudioBridge, FakeCapture, FakeRoom, flush, type Log } from "../test-support/mediaFakes";
import { SignedInApp } from "../src/SignedInApp";
import { mountShimmed } from "../test-support/reactShim";
import { loaderOf, setLoaders } from "../test-support/uiHarness";
import { sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => (jest.requireActual("../test-support/uiHarness") as typeof import("../test-support/uiHarness")).nextLoader(),
  messageFor: () => "failed",
}));
const socket: { onStatus: ((status: string) => void) | null } = { onStatus: null };
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: { onStatus: (status: string) => void }) => {
    socket.onStatus = options.onStatus;
    return () => undefined;
  },
}));

function setup() {
  const log: Log = [];
  const clock = new FakeClock();
  const api = new FakeApi(log, { mode: "auto", now: clock.now });
  const bus = new EventBus();
  const room = new FakeRoom(log);
  const native: NativeCallDeps = {
    audio: createAudioQueue(new FakeAudioBridge(log)),
    capture: new FakeCapture(log),
    createRoom: () => room,
    sdk: { setLogLevel: () => undefined },
    guard: { isInstalled: () => true, protect: () => undefined },
  };
  const deps: CallRuntimeDeps = { api, bus, selfId: ME, environment: "production", blockPeer: async () => undefined, native, now: clock.now, setTimer: clock.setTimer, acceptEnabled: true };
  const runtime = createCallRuntime(deps);
  return { log, clock, api, bus, runtime };
}

const gets = (t: ReturnType<typeof setup>) => t.api.of("get");

describe("socket open refreshes the live call", () => {
  test("a ringing call whose cancel was lost in a socket gap is re-read, and retired when the server says it ended", async () => {
    const t = setup();
    t.bus.publish(ringing(incoming(t.clock)));
    expect(gets(t)).toHaveLength(0);
    refreshOnSocketStatus(t.runtime, "open");
    expect(gets(t)).toHaveLength(1);
    expect(gets(t)[0]!.args).toEqual([CALL_ID]);
    gets(t)[0]!.resolve(view({ ...incoming(t.clock), state: "cancelled" }));
    await settle();
    expect(t.runtime.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "cancelled" });
  });

  test("joining and active calls are re-read too", async () => {
    const t = setup();
    const call = incoming(t.clock);
    t.bus.publish(ringing(call));
    t.runtime.controller.accept(t.runtime.controller.snapshot().gen, call.id);
    await settle();
    t.api.last("accept").resolve(view({ ...call, state: "accepted" }, true));
    await flush();
    expect(t.runtime.controller.snapshot().phase).toBe("active");
    refreshOnSocketStatus(t.runtime, "open");
    expect(gets(t)).toHaveLength(1);
  });

  test("only an OPEN socket refreshes (connecting, closed and update_required do not)", () => {
    const t = setup();
    t.bus.publish(ringing(incoming(t.clock)));
    for (const status of ["connecting", "closed", "update_required"] as const) refreshOnSocketStatus(t.runtime, status);
    expect(gets(t)).toHaveLength(0);
  });

  test("no runtime (no scope) is a no-op", () => {
    expect(() => refreshOnSocketStatus(null, "open")).not.toThrow();
  });

  test("a closed runtime sends nothing", () => {
    const t = setup();
    t.bus.publish(ringing(incoming(t.clock)));
    t.runtime.close();
    refreshOnSocketStatus(t.runtime, "open");
    expect(gets(t)).toHaveLength(0);
  });
});

describe("foreground refreshes the live call", () => {
  function fakeAppState() {
    const handlers: ((state: string) => void)[] = [];
    let removed = 0;
    const appState: AppStateLike = {
      addEventListener: (type, handler) => {
        expect(type).toBe("change");
        handlers.push(handler);
        return { remove: () => void (removed += 1) };
      },
    };
    return { appState, emit: (state: string) => handlers.forEach((handler) => handler(state)), removed: () => removed, count: () => handlers.length };
  }

  test("only the active state counts as foreground", () => {
    const fake = fakeAppState();
    const onForeground = jest.fn();
    watchForeground(fake.appState, onForeground);
    for (const state of ["background", "inactive"]) fake.emit(state);
    expect(onForeground).not.toHaveBeenCalled();
    fake.emit("active");
    expect(onForeground).toHaveBeenCalledTimes(1);
  });

  test("the returned cleanup removes the subscription", () => {
    const fake = fakeAppState();
    watchForeground(fake.appState, jest.fn())();
    expect(fake.removed()).toBe(1);
  });

  test("the call layer subscribes on mount and a foreground re-reads the live call", async () => {
    const t = setup();
    const scope = new SessionScope({ api: {} as never, bus: t.bus });
    scope.owned("calls", () => t.runtime);
    const fake = fakeAppState();
    mountShimmed(CallLayer, { scope, api: {} as never, friends: [], selfId: ME, environment: "test", appState: fake.appState } as never).render();
    expect(fake.count()).toBe(1);
    t.bus.publish(ringing(incoming(t.clock)));
    fake.emit("active");
    expect(gets(t)).toHaveLength(1);
    t.bus.publish(callEvent("call.cancelled"));
  });

  test("a scope without a runtime subscribes to nothing", () => {
    const scope = new SessionScope({ api: {} as never, bus: new EventBus() });
    scope.close();
    const fake = fakeAppState();
    mountShimmed(CallLayer, { scope, api: {} as never, friends: [], selfId: ME, environment: "test", appState: fake.appState } as never).render();
    expect(fake.count()).toBe(0);
  });
});

describe("SignedInApp wires the socket status to the call refresh", () => {
  function mountApp() {
    const t = setup();
    const scope = new SessionScope({ api: {} as never, bus: t.bus });
    scope.owned("calls", () => t.runtime);
    setLoaders([loaderOf({ items: [] }), loaderOf({ interests: [], languages: [] }), loaderOf({ handle: "me" })]);
    socket.onStatus = null;
    const session = { ...sessionOf("A"), accountId: ME };
    const app = mountShimmed(SignedInApp, { api: {} as never, session, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope } as never);
    app.render();
    return { ...t, app };
  }

  const text = (tree: unknown): string => JSON.stringify(tree, (_key, value) => (typeof value === "function" ? undefined : value));

  test("the socket status is still shown (update_required notice) after the wiring change", () => {
    const t = mountApp();
    expect(text(t.app.render())).not.toContain("Please update Yaarian");
    socket.onStatus!("update_required");
    expect(text(t.app.render())).toContain("Please update Yaarian");
  });

  test("the app's real socket handler re-reads the live call when the socket opens, and only then", () => {
    const t = mountApp();
    t.bus.publish(ringing(incoming(t.clock)));
    expect(socket.onStatus).not.toBeNull();
    socket.onStatus!("connecting");
    socket.onStatus!("closed");
    expect(gets(t)).toHaveLength(0);
    socket.onStatus!("open");
    expect(gets(t)).toHaveLength(1);
  });
});
