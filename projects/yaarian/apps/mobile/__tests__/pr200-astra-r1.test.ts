import { SIGN_OUT_UNCONFIRMED_TEXT } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, hangs, HOUR, iso, KEY } from "../test-support/pr200";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const seed = { ...sessionOf("A"), expiresAt: iso(BASE + DAY) };
const renewed = { expiresAt: iso(BASE + 365 * DAY) };

function expiries(h: ReturnType<typeof app>): [string, string] {
  const state = h.auth.getView().state;
  if (state.kind !== "signedIn") throw new Error(`expected signedIn, got ${state.kind}`);
  return [state.session.expiresAt, (JSON.parse(h.storage.data.get(KEY)!) as { expiresAt: string }).expiresAt];
}

// As in RN's whatwg-fetch, the transport has completed and text() is a separate async read.
function slowBody(status: number) {
  const response = new Response(null, { status });
  const gate = deferred<string>();
  response.text = jest.fn(() => gate.promise);
  return { response, gate };
}

test("241 only 200 may advance the stored and current expiry", async () => {
  const h = app({ seed, reply: async () => jsonResponse(renewed, 202) });
  await h.auth.load();
  await flush();
  await h.auth.settled();
  h.clock.advance(HOUR);
  h.auth.onForeground();
  await flush();
  expect([expiries(h), h.renewals()]).toEqual([[seed.expiresAt, seed.expiresAt], 2]);
});

test("242 renewal abort at 10s must free the attempt and discard a delayed body", async () => {
  const { response, gate } = slowBody(200);
  let attempts = 0;
  const h = app({ seed, reply: async () => (++attempts === 1 ? response : new Response(null, { status: 503 })) });
  await h.auth.load();
  await flush();
  expect(response.text).toHaveBeenCalled();
  h.clock.advance(9_999);
  expect(h.sent[0]!.init.signal!.aborted).toBe(false);
  h.clock.advance(1);
  await flush();
  expect(h.sent[0]!.init.signal!.aborted).toBe(true);
  h.clock.advance(HOUR);
  h.auth.onForeground();
  await flush();
  gate.resolve(JSON.stringify(renewed));
  await flush();
  await h.auth.settled();
  expect([h.renewals(), expiries(h)]).toEqual([2, [seed.expiresAt, seed.expiresAt]]);
});

test.each([503, 401])("243 DELETE %i cannot hold sign-out waiting for its body beyond 5s", async (status) => {
  const { response, gate } = slowBody(status);
  const h = app({ seed, reply: async (r) => (r.method === "DELETE" ? response : jsonResponse(renewed, 200)) });
  await h.auth.load();
  await flush();
  const done = h.auth.signOut();
  await flush();
  expect(h.deletes()).toBe(1);
  expect(h.storage.data.has(KEY)).toBe(false);
  h.clock.advance(5_000);
  await flush();
  const atLimit = h.auth.getView();
  gate.resolve("{}");
  await done;
  // F-T-033-425 (S3c): a 401 counts only with our server's body, so one that never ends is not confirmed either.
  expect([atLimit.state.kind, atLimit.error]).toEqual(["signedOut", SIGN_OUT_UNCONFIRMED_TEXT]);
});

test("244 two overlapping load calls on one controller do not issue concurrent renewals", async () => {
  const h = app({ seed, reply: hangs });
  await Promise.all([h.auth.load(), h.auth.load()]);
  await flush();
  const active = h.sent.filter((r) => !r.init.signal!.aborted).length;
  h.clock.advance(10_000);
  await flush();
  expect(active).toBe(1);
});

test("245 repeated small backward clock corrections do not bypass the hourly limit", async () => {
  const h = app({ seed, reply: async () => new Response(null, { status: 503 }) });
  await h.auth.load();
  await flush();
  for (let i = 0; i < 3; i += 1) {
    h.clock.nowMs -= 1_000;
    h.auth.onForeground();
    await flush();
  }
  expect(h.renewals()).toBe(1);
});

test("244 overlapping retries must not let a late restore renew and rewrite an erased session", async () => {
  const del = deferred<Response>();
  const read = deferred<void>();
  let renews = 0;
  const h = app({
    seed,
    reply: async (r) => {
      if (r.method === "DELETE") return del.promise;
      if (++renews === 1) return new Response(null, { status: 503 });
      return jsonResponse(renewed, 200);
    },
  });
  const get = h.storage.getItem;
  let reads = 0;
  h.storage.getItem = async (key) => {
    if (key === KEY) {
      reads += 1;
      if (reads === 1) throw new Error("storage");
      if (reads === 3) await read.promise;
    }
    return get(key);
  };
  await h.auth.load();
  expect(h.auth.getView().state.kind).toBe("storageError");
  // Two Try again events. First succeeds and makes Sign out available.
  const first = h.auth.load();
  const second = h.auth.load();
  await first;
  await flush();
  expect(h.auth.getView().state.kind).toBe("signedIn");
  const out = h.auth.signOut();
  await flush();
  expect(h.deletes()).toBe(1);
  read.resolve();
  await second;
  await flush();
  await h.auth.settled();
  const during = h.auth.getView().state.kind;
  del.resolve(new Response(null, { status: 503 }));
  await out;
  await flush();
  expect(h.storage.log).toContain(`delete ${KEY}`);
  const restart = app({ storage: h.storage, reply: async () => new Response(null, { status: 503 }) });
  await restart.auth.load();
  await flush();
  expect([during, h.renewals(), h.storage.data.has(KEY), restart.auth.getView().state.kind]).toEqual(["signingOut", 1, false, "signedOut"]);
});

test("246 after renewal recovers a failed registration write the storage warning is stale", async () => {
  const h = app();
  await h.auth.load();
  const failing = deferred<void>();
  h.storage.gates.set(`set ${KEY}`, failing.promise);
  await h.auth.register(REGISTER_FORM);
  await flush();
  expect(h.storage.log).toContain(`set ${KEY}`);
  failing.reject(new Error("store failed"));
  await h.auth.settled();
  expect(h.auth.getView().saveStatus).toEqual("failed");
  expect(h.storage.data.has(KEY)).toBe(false);
  h.clock.advance(HOUR);
  // B's stored expiry fixture is in 2099, so the foreground rule applies.
  h.auth.onForeground();
  await flush();
  await h.auth.settled();
  expect(h.renewals()).toBe(1);
  const restart = app({ storage: h.storage, reply: async () => new Response(null, { status: 503 }) });
  await restart.auth.load();
  await flush();
  expect(restart.auth.token() !== null && restart.auth.token() === h.auth.token()).toBe(true);
  expect(h.auth.getView().notice).toBeNull();
});

test("control: slow failed expiry write, sign-out, then a second registration leaves only B", async () => {
  const h = app({ seed });
  const gate = deferred<void>();
  h.storage.gates.set(`set ${KEY}`, gate.promise);
  await h.auth.load();
  await flush();
  expect(h.storage.log).toContain(`set ${KEY}`);
  const done = h.auth.signOut();
  await flush();
  expect(h.deletes()).toBe(1);
  gate.reject(new Error("write failed"));
  await done;
  await h.auth.register(REGISTER_FORM);
  await h.auth.settled();
  const restart = app({ storage: h.storage, reply: async () => new Response(null, { status: 503 }) });
  await restart.auth.load();
  await flush();
  expect(restart.auth.token() === sessionOf("B").sessionToken).toBe(true);
});

test("control: an abort-aware fetch sees the renewal signal at exactly 10 s", async () => {
  const h = app({ seed, reply: hangs });
  await h.auth.load();
  await flush();
  h.clock.advance(9_999);
  expect(h.sent[0]!.init.signal!.aborted).toBe(false);
  h.clock.advance(1);
  await flush();
  expect(h.sent[0]!.init.signal!.aborted).toBe(true);
  h.clock.advance(HOUR);
  h.auth.onForeground();
  await flush();
  expect(h.renewals()).toBe(2);
  h.clock.advance(10_000);
  await flush();
});

test("247 an eligible foreground during a live request must not start another one", async () => {
  const h = app({ seed, reply: hangs });
  await h.auth.load();
  await flush();
  h.clock.nowMs += HOUR; // change the wall clock without firing the 10s timer
  h.auth.onForeground();
  await flush();
  expect(h.renewals()).toBe(1);
  h.clock.advance(10_000);
  await flush();
});

test("248 the notice has the design's words after an unconfirmed sign-out", async () => {
  const h = app({ seed, reply: async () => new Response(null, { status: 503 }) });
  await h.auth.load();
  await h.auth.signOut();
  expect(h.auth.getView().error).toBe(
    "You're signed out on this phone, but our server didn't confirm it. If others could see your profile, friends still can, and others may find it for up to a year.",
  );
});

test("244c SessionStore.load started before clear() does not restore live or keep the session key", async () => {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(seed) });
  const gate = deferred<void>();
  const origGet = storage.getItem;
  storage.getItem = async (key) => {
    if (key === KEY) await gate.promise;
    return origGet(key);
  };
  const store = new SessionStore(storage, () => INSTALL_ID);
  const read = store.load();
  await flush();
  const cleared = store.clear(seed);
  gate.resolve();
  await expect(read).resolves.toBeNull();
  await cleared;
  // A subsequent updateExpiry must see live === null and write nothing.
  await expect(store.updateExpiry(seed.sessionToken, renewed.expiresAt)).resolves.toBe(false);
  expect(storage.data.has(KEY)).toBe(false);
  const restart = app({ storage, reply: async () => new Response(null, { status: 503 }) });
  await restart.auth.load();
  expect(restart.auth.getView().state.kind).toBe("signedOut");
});

test("244b a load superseded by signOut publishes nothing when its store read resolves", async () => {
  const h = app({ seed });
  const gate = deferred<null>();
  h.store.load = () => gate.promise;
  const restoring = h.auth.load();
  await flush();
  const del = deferred<void>();
  h.storage.deleteItem = async () => del.promise;
  const out = h.auth.signOut();
  await flush();
  expect(h.auth.getView().state.kind).toBe("signingOut");
  gate.resolve(null);
  await restoring;
  expect(h.auth.getView().state.kind).toBe("signingOut");
  del.resolve();
  await out;
  expect(h.auth.getView().state.kind).toBe("signedOut");
});
