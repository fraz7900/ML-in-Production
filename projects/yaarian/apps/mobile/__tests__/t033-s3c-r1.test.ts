/**
 * T-033 S3c, round 1: the reviewers' reproductions. The owner is shared, so two screens can show buttons at once, and
 * one of them may be out of date: the controller decides whether an action is allowed in the present state.
 *
 * 481 to 484 and the passing controls are the Astra reviewer's cases, with the types changed (lint). 461 is the Opus
 * reviewer's M3 and M4, carried from its real-React harness to the repo's hook shim.
 */
import { AppState } from "react-native";

import { AppRoot } from "../App";
import { appOwnerFor } from "../src/session/appOwner";
import { AuthController, SIGN_OUT_UNCONFIRMED_TEXT } from "../src/session/authController";
import { SessionStore, type StoredSession } from "../src/session/sessionStore";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { DAY, iso, KEY } from "../test-support/pr200";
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
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

type Child = { props: { label?: string; onPress?: () => void } };
type Screen = { props: Record<string, unknown> & { children?: Child[] } };
type Reply = (url: string, init: RequestInit) => Promise<Response>;

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const unanswered = () => new Response(null, { status: 503 });
const registered = () => jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201);
/** The first tap of "Make a new account" (T-048); what it returns is the question's "Give up this account". */
function giveUp(screen: { button: (label: string) => () => void; now: () => object }): () => void {
  screen.button("Make a new account")();
  return (screen.now() as { onGo: () => void }).onGo;
}

const signedInAs =(days: number): StoredSession => ({ ...sessionOf("A"), expiresAt: iso(Date.now() + days * DAY) });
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
    const root = mountShimmed(AppRoot as unknown as (p: object) => Screen, props);
    root.render();
    const cleanups = mockCleanup.splice(0).reverse();
    await flush();
    const now = () => root.render().props;
    return {
      now,
      submit: () => (now().onSubmit as (form: typeof REGISTER_FORM) => void)(REGISTER_FORM),
      /** The button as this screen last drew it: calling it later is an out-of-date screen's tap. */
      button: (label: string): (() => void) => {
        const found = now().children?.find((child) => child.props?.label === label);
        if (found?.props.onPress === undefined) throw new Error(`no button "${label}" on this screen`);
        return found.props.onPress;
      },
      leave: () => cleanups.forEach((cleanup) => cleanup()),
    };
  };
  const count = (line: string) => sent.filter((entry) => entry === line).length;
  return { storage, store, props, show, count, renewals: () => count("POST /v1/session/renew") };
}

beforeEach(() => {
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation(() => ({ remove: () => undefined }) as unknown as ReturnType<typeof AppState.addEventListener>);
});

afterEach(() => {
  mockCleanup.length = 0;
  jest.restoreAllMocks();
});

test("481: two enabled submissions before either screen draws again send one registration", async () => {
  const a = deferred<Response>();
  const b = deferred<Response>();
  let posts = 0;
  const p = phone(async () => (++posts === 1 ? a.promise : b.promise));
  const one = await p.show();
  const two = await p.show();
  const left = one.now();
  const right = two.now();
  expect([left.busy, right.busy]).toEqual([false, false]);
  (left.onSubmit as (form: typeof REGISTER_FORM) => void)(REGISTER_FORM);
  (right.onSubmit as (form: typeof REGISTER_FORM) => void)(REGISTER_FORM);
  await flush();
  b.resolve(jsonResponse({ error: "conflict" }, 409));
  await flush();
  const busy = [one.now().busy, two.now().busy];
  a.resolve(registered());
  await flush();
  expect({ posts, busy, signed: [!!one.now().session, !!two.now().session] }).toEqual({ posts: 1, busy: [true, true], signed: [true, true] });
});

test("482: \"Try again\" tapped on a second screen during a failing erase brings nothing back", async () => {
  const p = phone(async () => unanswered(), signedInAs(365));
  const { getItem, setItem, deleteItem } = p.storage;
  let unreadable = true;
  p.storage.getItem = async (key) => {
    if (unreadable && key === KEY) throw new Error("read");
    return getItem(key);
  };
  const one = await p.show();
  const two = await p.show();
  const erase = giveUp(one);
  const retry = two.button("Try again");
  unreadable = false;
  p.storage.setItem = async (key, value) => {
    if (key === "yaarian.cleanup") throw new Error("write");
    return setItem(key, value);
  };
  p.storage.deleteItem = async (key) => {
    if (key === KEY) throw new Error("erase");
    return deleteItem(key);
  };
  erase();
  retry();
  await flush();
  await flush();
  expect({ first: !!one.now().session, second: !!two.now().session, renewals: p.renewals() }).toEqual({
    first: false,
    second: false,
    renewals: 0,
  });
});

// S3d, turned (501): it expected the erase to win. The read under way can give the sign-in back, and a sign-in given up
// is an account lost for good (D-341), so "Give up this account" does nothing while it runs.
test("501: \"Give up this account\" while another screen's \"Try again\" is still reading leaves the sign-in to be restored", async () => {
  const p = phone(async () => unanswered(), signedInAs(365));
  const { getItem } = p.storage;
  let unreadable = true;
  p.storage.getItem = async (key) => {
    if (unreadable && key === KEY) throw new Error("read");
    return getItem(key);
  };
  const one = await p.show();
  const two = await p.show();
  const erase = giveUp(one);
  const retry = two.button("Try again");
  unreadable = false;
  retry();
  erase();
  await flush();
  await flush();
  expect([!!one.now().session, !!two.now().session, storedAccount(p.storage)]).toEqual([true, true, sessionOf("A").accountId]);
  expect([p.renewals(), p.count("DELETE /v1/session")]).toEqual([1, 0]);
});

/** Every listener the screens put on `AppState`; calling one is a return of the app to the front. */
function foreground(): () => void {
  const listeners: ((state: string) => void)[] = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    listeners.push(listener as (state: string) => void);
    return { remove: () => undefined } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
  return () => listeners.forEach((listener) => listener("active"));
}

test("502: back on the \"couldn't read your saved sign-in\" screen, the app reads again by itself", async () => {
  const comeBack = foreground();
  const p = phone(async () => unanswered(), signedInAs(365));
  const { getItem } = p.storage;
  let unreadable = true;
  let reads = 0;
  p.storage.getItem = async (key) => {
    if (key === KEY) reads += 1;
    if (unreadable && key === KEY) throw new Error("locked");
    return getItem(key);
  };
  const screen = await p.show();
  comeBack();
  await flush();
  expect([reads, screen.button("Try again") !== undefined]).toEqual([2, true]); // one read for each return
  unreadable = false;
  comeBack();
  await flush();
  expect((screen.now().session as StoredSession).accountId).toBe(sessionOf("A").accountId);
  expect([reads, p.renewals()]).toEqual([3, 1]);
});

test("482: a \"Give up this account\" button that is out of date does not sign out a sign-in that was restored since", async () => {
  const p = phone(async () => unanswered(), signedInAs(365));
  const { getItem } = p.storage;
  let unreadable = true;
  p.storage.getItem = async (key) => {
    if (unreadable && key === KEY) throw new Error("read");
    return getItem(key);
  };
  const one = await p.show();
  const two = await p.show();
  const startOver = giveUp(two);
  unreadable = false;
  one.button("Try again")();
  await flush();
  startOver();
  await flush();
  expect([!!two.now().session, storedAccount(p.storage), p.count("DELETE /v1/session")]).toEqual([true, sessionOf("A").accountId, 0]);
});

// Point 4 (461): the third screen now reads again by itself, so the two taps that follow come from buttons drawn before
// it appeared, and do nothing. What is asserted is unchanged: two reads in all, one renewal, one shared session.
test("a slow restore with overlapping screens, and a retry after its failure, reads twice and renews once", async () => {
  const p = phone(async () => unanswered(), signedInAs(365));
  const gate = deferred<void>();
  p.storage.gates.set(`get ${KEY}`, gate.promise);
  const one = await p.show();
  const two = await p.show();
  one.leave();
  expect(p.storage.log.filter((line) => line === `get ${KEY}`)).toHaveLength(1);
  gate.reject(new Error("read"));
  await flush();
  const retry = two.button("Try again");
  const over = giveUp(two);
  const three = await p.show();
  retry();
  over();
  await flush();
  expect([p.renewals(), p.count("DELETE /v1/session")]).toEqual([1, 0]);
  expect(two.now().scope).toBe(three.now().scope);
  expect((three.now().session as StoredSession).accountId).toBe(sessionOf("A").accountId);
  expect(p.storage.log.filter((line) => line === `get ${KEY}`)).toHaveLength(2);
});

test("two sign-outs and a new screen during a slow erase that fails, then retry", async () => {
  let deletes = 0;
  const p = phone(async (_url, init) => {
    if (init.method === "DELETE") deletes += 1;
    return unanswered();
  }, signedInAs(365));
  const one = await p.show();
  const two = await p.show();
  const left = askSignOut(one.now);
  const right = askSignOut(two.now);
  const gate = deferred<void>();
  p.storage.gates.set(`delete ${KEY}`, gate.promise);
  left();
  right();
  await flush();
  one.leave();
  two.leave();
  const three = await p.show();
  gate.reject(new Error("erase"));
  await flush();
  three.button("Try again")();
  await flush();
  expect([deletes, p.renewals(), storedAccount(p.storage), three.now().error]).toEqual([1, 1, null, SIGN_OUT_UNCONFIRMED_TEXT]);
});

test("one submit before a slow install read, sign-out during a slow save", async () => {
  const read = deferred<void>();
  const write = deferred<void>();
  let posts = 0;
  const p = phone(async (_url, init) => {
    if (init.method === "DELETE") return unanswered();
    posts += 1;
    return registered();
  });
  p.storage.gates.set("get yaarian.installId", read.promise);
  p.storage.gates.set(`set ${KEY}`, write.promise);
  const one = await p.show();
  one.submit();
  one.leave();
  const two = await p.show();
  expect(two.now().busy).toBe(true);
  read.resolve();
  await flush();
  expect(two.now().noticeTone).toBe("info");
  askSignOut(two.now)();
  two.leave();
  const three = await p.show();
  write.resolve();
  await flush();
  await flush();
  expect([posts, storedAccount(p.storage), three.now().error]).toEqual([1, null, SIGN_OUT_UNCONFIRMED_TEXT]);
});

test("483: a sign-out started inside the first \"signed in\" notification leaves nothing on the phone", async () => {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  const auth = new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => ({ ...sessionOf("B"), ageAssurance: "declared" }) as never);
  await auth.load();
  auth.subscribe(() => {
    if (auth.token() !== null) void auth.signOut();
  });
  await auth.register(REGISTER_FORM);
  await flush();
  await auth.settled();
  expect(auth.getView().state.kind).toBe("signedOut");
  expect(storedAccount(storage)).toBeNull();
});

test("484: a changed origin is refused even when the caller reuses the options object", async () => {
  const p = phone(async () => unanswered());
  const connection = { origins: { ...ORIGINS }, fetchImpl: p.props.fetchImpl };
  appOwnerFor(p.store, connection);
  connection.origins.ws = "wss://other.example.test";
  expect(() => appOwnerFor(p.store, connection)).toThrow();
});

test("461: the first read fails while no screen is there; the next screen reads it again by itself", async () => {
  const p = phone(async () => unanswered(), signedInAs(5));
  const gate = deferred<void>();
  p.storage.gates.set("get yaarian.cleanup", gate.promise);
  (await p.show()).leave();
  gate.reject(new Error("keystore busy"));
  await flush();
  const next = await p.show();
  expect(next.now().session).toBeDefined();
  expect(p.renewals()).toBe(1);
});

test("461: a screen reads once when it appears, not again and again while the storage stays broken", async () => {
  const p = phone(async () => unanswered(), signedInAs(5));
  let reads = 0;
  p.storage.getItem = async () => {
    reads += 1;
    throw new Error("broken");
  };
  await p.show();
  const afterFirst = reads;
  const second = await p.show();
  await flush();
  expect(reads).toBe(2 * afterFirst);
  expect(second.button("Try again")).toBeDefined();
});
