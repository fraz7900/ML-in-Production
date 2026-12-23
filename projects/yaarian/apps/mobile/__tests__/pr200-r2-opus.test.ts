/** PR #200 round 2 (Opus): probes of the delta ab589e9d..fbe8d67b. Real SessionStore, ScopeOwner and ApiClient. */
import { SESSION_ENDED_TEXT, SIGN_OUT_UNCONFIRMED_TEXT, STORAGE_CLEAR_TEXT } from "../src/session/authController";
import type { StoredSession } from "../src/session/sessionStore";
import { jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, hangs, HOUR, iso, KEY, type Sent } from "../test-support/pr200";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { deferred, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const A: StoredSession = { ...sessionOf("A"), expiresAt: iso(BASE + 25 * DAY) };
const NEW = iso(BASE + 30 * DAY);
const offline = async (): Promise<Response> => {
  throw new TypeError("offline");
};
const noContent = () => new Response(null, { status: 204 });
const unauthorized = () => jsonResponse({ error: "unauthorized" }, 401);
const brokenDelete = async () => {
  throw new Error("keystore");
};

describe("the unconfirmed flag", () => {
  it("P1 A's unconfirmed sign-out (failed erase, retried twice) does not leak into B's confirmed one", async () => {
    let up = false;
    const h = app({ seed: A, reply: async (r) => (up ? (r.method === "DELETE" ? noContent() : jsonResponse({ expiresAt: NEW }, 200)) : offline()) });
    await h.auth.load();
    const del = h.storage.deleteItem;
    h.storage.deleteItem = brokenDelete;
    await h.auth.signOut();
    expect(h.auth.getView().error).toBe(STORAGE_CLEAR_TEXT);
    await h.auth.retrySignOut();
    expect(h.auth.getView().error).toBe(STORAGE_CLEAR_TEXT);
    h.storage.deleteItem = del;
    await h.auth.retrySignOut();
    expect(h.auth.getView().error).toBe(SIGN_OUT_UNCONFIRMED_TEXT);
    up = true;
    await h.auth.register(REGISTER_FORM);
    expect(h.auth.getView().error).toBeNull();
    await h.auth.settled();
    await h.auth.signOut();
    expect(h.auth.getView()).toMatchObject({ state: { kind: "signedOut" }, error: null });
    expect(h.deletes()).toBe(2);
  });

  it.each([
    ["204", noContent],
    ["401", unauthorized],
  ])("P2 a %s with a failed erase, then a retry: no line", async (_name, answer) => {
    const h = app({ seed: A, reply: async (r) => (r.method === "DELETE" ? answer() : new Response(null, { status: 503 })) });
    await h.auth.load();
    const del = h.storage.deleteItem;
    h.storage.deleteItem = brokenDelete;
    await h.auth.signOut();
    h.storage.deleteItem = del;
    await h.auth.retrySignOut();
    expect(h.auth.getView()).toMatchObject({ state: { kind: "signedOut" }, error: null });
  });
});

describe("the forced renewal at start", () => {
  it("P3 never delays the start; hung for 10 s it changes nothing, and it is tried again an hour later", async () => {
    const h = app({ seed: { ...A, expiresAt: iso(BASE + 19 * DAY) }, reply: hangs });
    await h.auth.load();
    expect(h.auth.getView().state.kind).toBe("signedIn");
    expect(h.renewals()).toBe(1);
    await flush();
    const { signal } = h.sent[0]!.init;
    h.clock.advance(9_999);
    expect(signal!.aborted).toBe(false);
    h.clock.advance(1);
    expect(signal!.aborted).toBe(true);
    await flush();
    expect(h.auth.getView()).toMatchObject({ error: null, notice: null, state: { kind: "signedIn", session: { expiresAt: iso(BASE + 19 * DAY) } } });
    h.clock.advance(HOUR);
    h.auth.onForeground();
    await flush();
    expect(h.renewals()).toBe(2);
  });

  it("P4 two overlapping loads: two renewals at most, both replies safe, one session", async () => {
    const gates = [deferred<Response>(), deferred<Response>()];
    let n = 0;
    const h = app({ seed: A, reply: async () => gates[n++]!.promise });
    await Promise.all([h.auth.load(), h.auth.load()]);
    await flush();
    expect(h.renewals()).toBe(2);
    gates[1]!.resolve(jsonResponse({ expiresAt: NEW }, 200));
    await flush();
    gates[0]!.resolve(jsonResponse({ expiresAt: iso(BASE + 29 * DAY) }, 200)); // the older attempt answers last
    await flush();
    await h.auth.settled();
    expect(h.auth.getView().state).toEqual({ kind: "signedIn", session: { ...A, expiresAt: NEW } });
    expect(JSON.parse(h.storage.data.get(KEY)!)).toEqual({ ...A, expiresAt: NEW });
  });

  it("P5 a 401 at start ends the session once, with its own text and no DELETE", async () => {
    const h = app({ seed: A, reply: async () => unauthorized() });
    await h.auth.load();
    await flush();
    await h.auth.settled();
    expect(h.auth.getView()).toMatchObject({ state: { kind: "signedOut" }, error: SESSION_ENDED_TEXT });
    expect(h.storage.data.has(KEY)).toBe(false);
    expect(h.deletes()).toBe(0);
  });

  it("P6 a registration still being saved is not renewed by force, and a late reply for A leaves its save alone", async () => {
    const late = deferred<Response>();
    const h = app({ seed: A, reply: async (r) => (r.method === "DELETE" ? noContent() : late.promise) });
    await h.auth.load();
    await h.auth.signOut();
    const gate = deferred();
    h.storage.gates.set(`set ${KEY}`, gate.promise);
    await h.auth.register(REGISTER_FORM);
    expect(h.renewals()).toBe(1); // A's only
    late.resolve(jsonResponse({ expiresAt: NEW }, 200));
    await flush();
    expect(h.auth.getView().saveStatus).toBe("pending");
    gate.resolve();
    await h.auth.settled();
    await flush();
    expect(h.auth.getView().saveStatus).toBe("saved");
    expect(JSON.parse(h.storage.data.get(KEY)!)).toEqual(sessionOf("B"));
  });

  it("P7 headers arrive but the body hangs: the abort still ends the renewal", async () => {
    const reply = async ({ init }: Sent): Promise<Response> =>
      ({
        status: 200,
        ok: true,
        headers: new Headers(),
        text: () => new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted")))),
      }) as unknown as Response;
    const h = app({ seed: { ...A, expiresAt: iso(BASE + 19 * DAY) }, reply });
    await h.auth.load();
    await flush();
    h.clock.advance(HOUR);
    await flush();
    h.auth.onForeground();
    await flush();
    expect(h.renewals()).toBe(2);
    expect(h.auth.token()).toBe(A.sessionToken);
  });
});
