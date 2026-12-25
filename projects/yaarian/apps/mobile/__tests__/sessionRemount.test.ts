/**
 * T-033 S3c (D-342): the sign-in belongs to the running app, not to a screen. A screen can be taken down and built
 * again at any moment; what is under way ends normally, nothing runs twice, and nobody signed out comes back (D-338).
 */
import { AppState } from "react-native";

import App, { AppRoot } from "../App";
import { SIGN_OUT_UNCONFIRMED_TEXT } from "../src/session/authController";
import { SessionStore, type StoredSession } from "../src/session/sessionStore";
import type { SessionScope } from "../src/sync/sessionScope";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, HOUR, iso, KEY } from "../test-support/pr200";
import { mountShimmed } from "../test-support/reactShim";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { askSignOut } from "../test-support/signOut";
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
type Reply = (url: string, init: RequestInit) => Promise<Response>;

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const unanswered = () => new Response(null, { status: 503 });
const registered = () => jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201);
const signedInAs = (days: number): StoredSession => ({ ...sessionOf("A"), expiresAt: iso(Date.now() + days * DAY) });
const storedAccount = (storage: ReturnType<typeof memoryStorage>): string | null => {
  const saved = storage.data.get(KEY);
  return saved === undefined ? null : (JSON.parse(saved) as StoredSession).accountId;
};

/** One running app: one store and one fetch, and as many screens as the test shows one after another. */
function phone(reply: Reply, stored?: StoredSession) {
  const storage = memoryStorage({
    "yaarian.installId": INSTALL_ID,
    ...(stored === undefined ? {} : { [KEY]: JSON.stringify(stored) }),
  });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const sent: string[] = [];
  const fetchImpl = ((url: string, init: RequestInit) => {
    sent.push(`${init.method} ${url.slice(ORIGINS.http.length)}`);
    return reply(url, init);
  }) as unknown as typeof fetch;
  const props = { origins: ORIGINS, store, fetchImpl };
  const show = async () => {
    const root = mountShimmed(AppRoot as unknown as (p: object) => Element, props);
    root.render();
    const cleanups = mockCleanup.splice(0).reverse();
    await flush();
    const now = () => root.render().props;
    return {
      now,
      submit: () => (now().onSubmit as (form: typeof REGISTER_FORM) => void)(REGISTER_FORM),
      signOut: () => askSignOut(now)(),
      leave: () => cleanups.forEach((cleanup) => cleanup()),
    };
  };
  const renewals = () => sent.filter((line) => line === "POST /v1/session/renew").length;
  return { storage, store, props, show, renewals };
}

let removed: jest.Mock;

beforeEach(() => {
  removed = jest.fn();
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation(() => ({ remove: removed }) as unknown as ReturnType<typeof AppState.addEventListener>);
});

afterEach(() => {
  mockCleanup.length = 0;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const fakeTime = () => jest.useFakeTimers({ now: BASE, doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });

test("421/443: a registration answered while no screen is there is saved, because the server has already made the account", async () => {
  const late = deferred<Response>();
  const app1 = phone(async (url) => (url.endsWith("/accounts") ? late.promise : unanswered()));
  const first = await app1.show();
  first.submit();
  await flush();
  first.leave();
  late.resolve(registered());
  await flush();
  expect(storedAccount(app1.storage)).toBe(sessionOf("B").accountId);
  const next = await app1.show();
  expect(next.now().session).toMatchObject({ accountId: sessionOf("B").accountId });
});

test("444: a screen shown during a registration waits for it, and shows its failure when it ends", async () => {
  const late = deferred<Response>();
  const app1 = phone(async () => late.promise);
  const first = await app1.show();
  first.submit();
  await flush();
  first.leave();
  const next = await app1.show();
  expect(next.now().busy).toBe(true); // the request really is running
  late.resolve(jsonResponse({ error: "conflict" }, 409));
  await flush();
  expect(next.now()).toMatchObject({ busy: false, error: expect.any(String) });
});

test("442: a sign-out the server did not confirm is told to the next screen", async () => {
  const late = deferred<Response>();
  const app1 = phone(async (_url, init) => (init.method === "DELETE" ? late.promise : unanswered()), signedInAs(365));
  const first = await app1.show();
  first.signOut();
  await flush();
  first.leave();
  const next = await app1.show();
  late.resolve(unanswered());
  await flush();
  expect(next.now().error).toBe(SIGN_OUT_UNCONFIRMED_TEXT);
  expect(storedAccount(app1.storage)).toBeNull();
});

test("424/441: a second screen sends no second renewal while one is open", async () => {
  const app1 = phone(() => new Promise<Response>(() => undefined), signedInAs(5));
  (await app1.show()).leave();
  await app1.show();
  expect(app1.renewals()).toBe(1);
});

test("424/441: six screens within 45 seconds of an outage give at most four attempts", async () => {
  fakeTime();
  const app1 = phone(async () => unanswered(), signedInAs(5));
  for (let i = 0; i < 6; i += 1) {
    (await app1.show()).leave();
    jest.advanceTimersByTime(9_000);
    await flush();
  }
  expect(app1.renewals()).toBeGreaterThan(1);
  expect(app1.renewals()).toBeLessThanOrEqual(4);
});

test("422: taking the screen down closes nothing: the next screen shows the same open session", async () => {
  const app1 = phone(async () => unanswered(), signedInAs(365));
  const first = await app1.show();
  const scope = first.now().scope as SessionScope;
  first.leave();
  expect(scope.state).toBe("open");
  expect((await app1.show()).now().scope).toBe(scope);
});

test.each([
  ["a success", false, () => jsonResponse({ expiresAt: iso(Date.now() + 365 * DAY) }, 200)],
  ["a success", true, () => jsonResponse({ expiresAt: iso(Date.now() + 365 * DAY) }, 200)],
  ["our 401", false, () => jsonResponse({ error: "unauthorized" }, 401)],
  ["our 401", true, () => jsonResponse({ error: "unauthorized" }, 401)],
])("D-338: signed out, then a second screen, then the old answer (%s) arrives: nobody comes back (registered again: %s)", async (_n, again, answer) => {
  const late = deferred<Response>();
  const app1 = phone(async (url, init) => {
    if (url.endsWith("/renew")) return late.promise;
    return init.method === "DELETE" ? new Response(null, { status: 204 }) : registered();
  }, signedInAs(5));
  const first = await app1.show();
  first.signOut();
  await flush();
  first.leave();
  const second = await app1.show();
  if (again) {
    second.submit();
    await flush();
  }
  late.resolve(answer());
  await flush();
  expect(storedAccount(app1.storage)).toBe(again ? sessionOf("B").accountId : null);
  expect("onSubmit" in second.now()).toBe(!again);
});

test.each([
  ["due", 25, 2],
  ["not due", 365, 1],
])("the first screen after hours without one counts as a return to the app (renewal %s)", async (_name, daysGiven, renewals) => {
  fakeTime();
  const app1 = phone(async () => jsonResponse({ expiresAt: iso(Date.now() + daysGiven * DAY) }, 200), signedInAs(5));
  (await app1.show()).leave();
  jest.advanceTimersByTime(3 * HOUR);
  await flush();
  expect(app1.renewals()).toBe(1); // nothing runs by itself after a success
  await app1.show();
  expect(app1.renewals()).toBe(renewals);
});

test("445: a screen that goes takes its foreground listener with it", async () => {
  const app1 = phone(async () => unanswered(), signedInAs(365));
  const first = await app1.show();
  expect(removed).not.toHaveBeenCalled();
  first.leave();
  expect(removed).toHaveBeenCalledTimes(1);
});

test("445: a new sign-in renews although the old account's renewal is still open", async () => {
  const late = deferred<Response>();
  const h = app({
    seed: { ...sessionOf("A"), expiresAt: iso(BASE + DAY) },
    reply: async (sent) => (sent.method === "DELETE" ? new Response(null, { status: 204 }) : late.promise),
  });
  await h.auth.load();
  await flush();
  await h.auth.signOut();
  await h.auth.register(REGISTER_FORM);
  h.auth.onForeground();
  await flush();
  expect(h.renewals()).toBe(2);
});

test("a second screen with another fetch or other origins on the same store fails at once", async () => {
  const app1 = phone(async () => unanswered());
  await app1.show();
  const mount = (props: object) => () => mountShimmed(AppRoot as unknown as (p: object) => Element, props).render();
  const otherFetch = (async () => unanswered()) as unknown as typeof fetch;
  expect(mount({ ...app1.props, fetchImpl: otherFetch })).toThrow(/other origins or another fetch/);
  expect(mount({ ...app1.props, origins: { ...ORIGINS, http: "https://other.example.test" } })).toThrow(/other origins or another fetch/);
  expect(mount({ ...app1.props, origins: { ...ORIGINS, ws: "wss://other.example.test" } })).toThrow(/other origins or another fetch/);
  expect(mount({ ...app1.props, origins: { ...ORIGINS } })).not.toThrow();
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
