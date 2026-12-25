/** T-033 S3b, fresh second Opus r3: the app's screen is taken down and built again in the same running app. */
import { AppState } from "react-native";

import { AppRoot } from "../App";
import type { ApiClient } from "../src/api/client";
import { SessionStore } from "../src/session/sessionStore";
import type { SessionScope } from "../src/sync/sessionScope";
import { consentSyncFor } from "../src/viewmodel/consentSync";
import { FRIENDSHIP, INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { DAY, iso, KEY } from "../test-support/pr200";
import { mountShimmed } from "../test-support/reactShim";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { askSignOut } from "../test-support/signOut";
import { deferred, memoryStorage, sessionOf, type MemoryStorage } from "../test-support/storageFakes";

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
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

type Element = { props: Record<string, unknown> };
type Reply = (url: string, init: RequestInit) => Promise<Response>;

/** Takes the newest mount's clean-ups; run them to unmount it. React runs a parent's before its children's. */
const takeCleanups = (): (() => void)[] => mockCleanup.splice(0);

beforeEach(() => {
  mockCleanup.length = 0;
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation(() => ({ remove: () => undefined }) as ReturnType<typeof AppState.addEventListener>);
});
afterEach(() => jest.restoreAllMocks());

/** As App.tsx of each version does it: the head shares one store, the base has one per mount (pass a new one). */
function mount(store: SessionStore, fetchImpl: Reply) {
  const root = mountShimmed(AppRoot as unknown as (props: object) => Element, {
    origins: { http: "https://api.example.test", ws: "wss://api.example.test" },
    store,
    fetchImpl,
  });
  root.render();
  return root;
}

/** The server's registration rule (auth/routes.ts:47-56): one account for each install id, ever. */
function server() {
  const accounts = new Map<string, string>();
  const late: { release: () => void }[] = [];
  let hold = false;
  const reply: Reply = async (url, init) => {
    if (url.endsWith("/v1/session/renew")) return jsonResponse({ expiresAt: iso(Date.now() + 365 * DAY) }, 200);
    if (!url.endsWith("/v1/accounts")) return new Response(null, { status: 503 });
    const { installId } = JSON.parse(String(init.body)) as { installId: string };
    if (accounts.has(installId)) return jsonResponse({ error: "conflict" }, 409);
    accounts.set(installId, "B");
    const answer = jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201);
    if (!hold) return answer;
    const gate = deferred<void>();
    late.push({ release: () => gate.resolve() });
    await gate.promise;
    return answer;
  };
  return { reply, late, holdReplies: (value: boolean) => void (hold = value) };
}

const HEAD = process.env.R3_VERSION !== "base";
const stores = (storage: MemoryStorage) => {
  const shared = new SessionStore(storage, () => INSTALL_ID);
  return () => (HEAD ? shared : new SessionStore(storage, () => INSTALL_ID));
};
const screenOf = (tree: Element): string => ("session" in tree.props ? "signedIn" : "onSubmit" in tree.props ? "register" : "other");

test("R1 'Continue' pressed, back, open again, the answer arrives: the person can still get into the app", async () => {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  const store = stores(storage);
  const s = server();
  s.holdReplies(true);
  const first = mount(store(), s.reply);
  await flush();
  (first.render().props.onSubmit as (form: typeof REGISTER_FORM) => void)(REGISTER_FORM);
  await flush();
  expect(s.late).toHaveLength(1);
  takeCleanups().forEach((cleanup) => cleanup());

  const second = mount(store(), s.reply);
  await flush();
  s.late[0]!.release();
  await flush();
  s.holdReplies(false);
  // The person sees the registration screen and tries again, with the same and with another handle.
  const errors: unknown[] = [];
  for (const handle of [REGISTER_FORM.handle, "other_name"]) {
    if (screenOf(second.render()) !== "register") break;
    (second.render().props.onSubmit as (form: typeof REGISTER_FORM) => void)({ ...REGISTER_FORM, handle });
    await flush();
    errors.push(second.render().props.error);
  }
  takeCleanups().forEach((cleanup) => cleanup());

  // The phone is restarted: a new process, so a new store in both versions.
  const third = mount(new SessionStore(storage, () => INSTALL_ID), s.reply);
  await flush();
  const now = screenOf(third.render());
  if (now === "register") {
    (third.render().props.onSubmit as (form: typeof REGISTER_FORM) => void)({ ...REGISTER_FORM, handle: "third_name" });
    await flush();
  }
  expect({ errors, afterRestart: screenOf(third.render()) }).toMatchObject({ afterRestart: "signedIn" });
});

test("R2 control: without the unmount the late answer signs the person in", async () => {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  const store = stores(storage);
  const s = server();
  s.holdReplies(true);
  const first = mount(store(), s.reply);
  await flush();
  (first.render().props.onSubmit as (form: typeof REGISTER_FORM) => void)(REGISTER_FORM);
  await flush();
  s.late[0]!.release();
  await flush();
  expect(screenOf(first.render())).toBe("signedIn");
  expect(storage.data.has(KEY)).toBe(true);
});

const seeded = () =>
  memoryStorage({
    "yaarian.installId": INSTALL_ID,
    [KEY]: JSON.stringify({ ...sessionOf("A"), expiresAt: iso(Date.now() + 365 * DAY) }),
  });

test("R3 a consent switched off while an earlier write is under way: the unmount does not lose the switch-off", async () => {
  const storage = seeded();
  const puts: { enabled: boolean; release: () => void }[] = [];
  const state = { friendshipId: FRIENDSHIP, warmedUp: true, mine: false, mutual: false };
  const root = mount(stores(storage)(), async (url, init) => {
    if (url.endsWith("/renew")) return new Response(null, { status: 503 });
    if (init.method !== "PUT") return jsonResponse(state, 200);
    const { enabled } = JSON.parse(String(init.body)) as { enabled: boolean };
    const gate = deferred<void>();
    puts.push({ enabled, release: () => gate.resolve() });
    await gate.promise;
    return jsonResponse({ ...state, mine: enabled }, 200);
  });
  await flush();
  const scope = root.render().props.scope as SessionScope;
  const consent = consentSyncFor(scope, FRIENDSHIP)!;
  consent.attach();
  await consent.load();
  consent.flip(true);
  await flush();
  consent.flip(false);
  await flush();
  expect(puts.map((put) => put.enabled)).toEqual([true]);
  consent.dispose();
  takeCleanups().forEach((cleanup) => cleanup());
  puts[0]!.release();
  await flush();
  expect(puts.map((put) => put.enabled)).toEqual([true, false]);
});

test("R4 the new copy is built BEFORE the old one is taken down: the old one's end does not touch it", async () => {
  const storage = seeded();
  const store = stores(storage);
  const reply: Reply = async (url) =>
    url.endsWith("/renew") ? jsonResponse({ expiresAt: iso(Date.now() + 365 * DAY) }, 200) : new Response(null, { status: 204 });
  const old = mount(store(), reply);
  const endOld = takeCleanups();
  await flush();
  const fresh = mount(store(), reply);
  await flush();
  endOld.forEach((cleanup) => cleanup());
  await flush();
  expect(screenOf(fresh.render())).toBe("signedIn");
  expect((fresh.render().props.scope as SessionScope).state).toBe("open");
  // S3c: the old screen shows the same owner, so it has the same scope (it was undefined with a copy per screen).
  expect((old.render().props as { scope?: SessionScope }).scope).toBe(fresh.render().props.scope);
  expect(storage.data.has(KEY)).toBe(true);
});

test("R5 a sign-out pressed just before the unmount: the new copy shows registration, nothing comes back", async () => {
  const storage = seeded();
  const store = stores(storage);
  const gate = deferred<void>();
  const reply: Reply = async (_url, init) =>
    init.method === "DELETE" ? new Response(null, { status: 204 }) : jsonResponse({ expiresAt: iso(Date.now() + 365 * DAY) }, 200);
  const old = mount(store(), reply);
  await flush();
  storage.gates.set(`delete ${KEY}`, gate.promise);
  askSignOut(() => old.render().props)();
  takeCleanups().forEach((cleanup) => cleanup());
  const fresh = mount(store(), reply);
  await flush();
  gate.resolve();
  await flush();
  await flush();
  expect(screenOf(fresh.render())).toBe("register");
  expect(storage.data.has(KEY)).toBe(false);
});

// S3c: there is one owner, so this is the same sign-in and the server has said its token is dead: it ends, on whichever
// screen is there (it expected "stays signed in" while each screen had its own copy). A late 401 for an EARLIER account
// still changes nothing (sessionBinding.test.ts).
test("R6 a late 401 to a request sent from an earlier screen ends the sign-in, as it would without a rebuild", async () => {
  const storage = seeded();
  const store = stores(storage);
  const late = deferred<Response>();
  const reply: Reply = async (url) => (url.endsWith("/renew") ? new Response(null, { status: 503 }) : late.promise);
  const old = mount(store(), reply);
  await flush();
  const api = old.render().props.scope as SessionScope;
  const pending = (api.api as ApiClient).listFriends().catch(() => undefined);
  takeCleanups().forEach((cleanup) => cleanup());
  const fresh = mount(store(), reply);
  await flush();
  late.resolve(jsonResponse({ error: "unauthorized" }, 401));
  await pending;
  await flush();
  expect(screenOf(fresh.render())).toBe("register");
  expect(storage.data.has(KEY)).toBe(false);
});

test("R7 two renewals under way at once after an unmount and a new mount", async () => {
  const storage = seeded();
  const store = stores(storage);
  let open = 0;
  let most = 0;
  const reply: Reply = async (_url, init) =>
    new Promise((_resolve, reject) => {
      open += 1;
      most = Math.max(most, open);
      init.signal?.addEventListener("abort", () => {
        open -= 1;
        reject(new Error("aborted"));
      });
    });
  mount(store(), reply);
  await flush();
  takeCleanups().forEach((cleanup) => cleanup());
  mount(store(), reply);
  await flush();
  expect(most).toBe(1);
});
