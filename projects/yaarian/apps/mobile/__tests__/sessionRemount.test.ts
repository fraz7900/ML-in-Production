/** T-033 S3b, D-338: an old copy of the app (unmounted while the app keeps running) does nothing any more. */
import { AppState } from "react-native";

import App, { AppRoot } from "../App";
import type { ApiClient } from "../src/api/client";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import type { SessionScope } from "../src/sync/sessionScope";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, HOUR, iso, KEY } from "../test-support/pr200";
import { mountShimmed } from "../test-support/reactShim";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

const mockCleanup: (() => void)[] = [];
jest.mock("react", () => {
  const hooks = (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(
    jest.requireActual("react"),
  ) as unknown as typeof import("react");
  return {
    ...hooks,
    useEffect: (effect: () => unknown) =>
      hooks.useEffect(() => {
        const cleanup = effect();
        if (typeof cleanup === "function") mockCleanup.push(cleanup as () => void);
      }),
  };
});
jest.mock("../src/config", () => ({
  ...(jest.requireActual("../src/config") as object),
  loadBackendOrigins: () => ({ ok: true, http: "https://api.example.test", ws: "wss://api.example.test" }),
}));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

type Element = { props: Record<string, unknown> };
const seed = { ...sessionOf("A"), expiresAt: iso(BASE + DAY) };
const unanswered = async () => new Response(null, { status: 503 });
const unmount = () => mockCleanup.splice(0).reverse().forEach((cleanup) => cleanup());
const pendingTimers = (h: ReturnType<typeof app>): number => (h.clock as unknown as { timers: Map<number, unknown> }).timers.size;

afterEach(() => {
  mockCleanup.length = 0;
  jest.restoreAllMocks();
});

test.each([
  ["success", () => jsonResponse({ expiresAt: iso(BASE + 30 * DAY) }, 200)],
  ["401", () => jsonResponse({ error: "unauthorized" }, 401)],
])("a renewal under way at the stop: its late %s changes nothing", async (_name, answer) => {
  const late = deferred<Response>();
  const h = app({ seed, reply: () => late.promise });
  await h.auth.load();
  await flush();
  h.auth.stop();
  const stored = h.storage.data.get(KEY);
  late.resolve(answer());
  await flush();
  await h.auth.settled();
  expect(h.storage.data.get(KEY)).toBe(stored);
  expect(h.auth.getView().state).toMatchObject({ kind: "signedIn", session: { expiresAt: seed.expiresAt } });
});

test("stopped: no check is left waiting and no trigger does anything", async () => {
  const h = app({ seed, reply: unanswered });
  await h.auth.load();
  await flush();
  expect(pendingTimers(h)).toBe(1);
  h.auth.stop();
  expect(pendingTimers(h)).toBe(0);
  h.clock.nowMs = BASE + HOUR;
  h.clock.monotonicMs = HOUR;
  h.auth.onForeground();
  await h.auth.sessionRejected(seed.sessionToken);
  await flush();
  expect(h.renewals()).toBe(1);
  expect(h.storage.data.has(KEY)).toBe(true);
});

test("a new load() makes a stopped controller usable again", async () => {
  const h = app({ seed, reply: unanswered });
  await h.auth.load();
  await flush();
  h.auth.stop();
  await h.auth.load();
  await flush();
  expect(h.renewals()).toBe(2);
  expect(pendingTimers(h)).toBe(1);
});

test("load, stop and load at once (effects run twice): signed in with one attempt", async () => {
  const h = app({ seed, reply: unanswered });
  const first = h.auth.load();
  h.auth.stop();
  const second = h.auth.load();
  await Promise.all([first, second]);
  await flush();
  expect(h.auth.getView().state.kind).toBe("signedIn");
  expect(h.renewals()).toBe(1);
  expect(h.owner.current()).not.toBeNull();
});

test("a restore under way at the stop opens no session", async () => {
  const h = app({ seed, reply: unanswered });
  const gate = deferred<void>();
  h.storage.gates.set(`get ${KEY}`, gate.promise);
  const load = h.auth.load();
  await flush();
  h.auth.stop();
  gate.resolve();
  await load;
  await flush();
  expect(h.owner.current()).toBeNull();
  expect(h.renewals()).toBe(0);
});

test("a 401 for a renewal sent before the stop changes nothing, also after a new load()", async () => {
  const late = deferred<Response>();
  let sent = 0;
  const h = app({ seed, reply: async () => (++sent === 1 ? late.promise : unanswered()) });
  await h.auth.load();
  await flush();
  h.auth.stop();
  await h.auth.load();
  await flush();
  late.resolve(jsonResponse({ error: "unauthorized" }, 401));
  await flush();
  await h.auth.settled();
  expect(h.auth.getView().state.kind).toBe("signedIn");
  expect(h.storage.data.has(KEY)).toBe(true);
});

test("a registration stopped before it is sent is not sent", async () => {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  const register = jest.fn<Promise<never>, []>();
  const auth = new AuthController(new SessionStore(storage, () => INSTALL_ID), register);
  await auth.load();
  const gate = deferred<void>();
  storage.gates.set("get yaarian.installId", gate.promise);
  const done = auth.register(REGISTER_FORM);
  await flush();
  auth.stop();
  gate.resolve();
  await done;
  expect(register).not.toHaveBeenCalled();
  expect(auth.getView()).toMatchObject({ busy: false, state: { kind: "signedOut" } });
});

test("a registration that fails after the stop shows no error", async () => {
  const late = deferred<never>();
  const auth = new AuthController(new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID }), () => INSTALL_ID), () => late.promise);
  await auth.load();
  const done = auth.register(REGISTER_FORM);
  await flush();
  auth.stop();
  late.reject(new Error("offline"));
  await done;
  expect(auth.getView()).toMatchObject({ error: null, busy: false });
});

/** One mounted copy of the app with its own store, so only the stop protects the storage. */
function copy(storage: ReturnType<typeof memoryStorage>, fetchImpl: (url: string) => Promise<Response>) {
  const root = mountShimmed(AppRoot as unknown as (props: object) => Element, {
    origins: { http: "https://api.example.test", ws: "wss://api.example.test" },
    store: new SessionStore(storage, () => INSTALL_ID),
    fetchImpl,
  });
  root.render();
  return root;
}

const quietAppState = () =>
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation(() => ({ remove: () => undefined }) as ReturnType<typeof AppState.addEventListener>);

test("a registration that answers after the unmount saves nothing", async () => {
  quietAppState();
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  const late = deferred<Response>();
  const root = copy(storage, async () => late.promise);
  await flush();
  (root.render().props.onSubmit as (form: typeof REGISTER_FORM) => void)(REGISTER_FORM);
  await flush();
  unmount();
  late.resolve(jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201));
  await flush();
  expect(storage.data.has(KEY)).toBe(false);
});

test("the unmount closes the session it opened, and a late 401 of its client erases nothing", async () => {
  quietAppState();
  const storage = memoryStorage({
    "yaarian.installId": INSTALL_ID,
    [KEY]: JSON.stringify({ ...sessionOf("A"), expiresAt: iso(Date.now() + 30 * DAY) }),
  });
  const root = copy(storage, async (url) =>
    url.endsWith("/renew") ? new Response(null, { status: 503 }) : jsonResponse({ error: "unauthorized" }, 401),
  );
  await flush();
  const signedIn = root.render();
  const scope = signedIn.props.scope as SessionScope;
  expect(scope.state).toBe("open");
  unmount();
  expect(scope.state).toBe("closed");
  await (signedIn.props.api as ApiClient).listFriends().catch(() => undefined);
  await flush();
  expect(storage.data.has(KEY)).toBe(true);
});

test("an unmount during a sign-out leaves the drain to finish, and the server is still told", async () => {
  quietAppState();
  const storage = memoryStorage({
    "yaarian.installId": INSTALL_ID,
    [KEY]: JSON.stringify({ ...sessionOf("A"), expiresAt: iso(Date.now() + 30 * DAY) }),
  });
  const methods: string[] = [];
  const root = copy(storage, async (url) => {
    methods.push(url.endsWith("/renew") ? "renew" : "DELETE");
    return new Response(null, { status: url.endsWith("/renew") ? 503 : 204 });
  });
  await flush();
  const signedIn = root.render();
  const scope = signedIn.props.scope as SessionScope;
  const hangUp = deferred<void>();
  scope.owned("call", () => ({ finish: () => hangUp.promise, close: () => undefined }));
  (signedIn.props.onSignOut as () => void)();
  await flush();
  unmount();
  expect(scope.state).toBe("draining");
  expect(methods).toEqual(["renew"]);
  hangUp.resolve();
  await flush();
  expect(scope.state).toBe("closed");
  expect(methods).toEqual(["renew", "DELETE"]);
});

test("every mount of the app uses the same session store", () => {
  const storeOfMount = (): unknown => {
    const tree = mountShimmed(App as unknown as (props: object) => Element, {}).render();
    return (tree.props.children as Element).props.store;
  };
  const first = storeOfMount();
  expect(first).toBeInstanceOf(SessionStore);
  expect(storeOfMount()).toBe(first);
});
