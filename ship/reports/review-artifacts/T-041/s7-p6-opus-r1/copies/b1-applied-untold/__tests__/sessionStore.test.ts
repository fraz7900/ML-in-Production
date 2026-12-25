import { AuthController } from "../src/session/authController";
import { SessionStore, type StoredQuietWindow } from "../src/session/sessionStore";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { INSTALL_ID } from "../test-support/fixtures";
import { accountFor, deferred, memoryStorage, sessionOf, tokenFor } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const A = sessionOf("A");
const B = sessionOf("B");
const SESSION_KEY = "yaarian.session";
const quietKeyOf = (letter: string) => `yaarian.quietWindow.${accountFor(letter)}`;
const windowFor = (letter: string): StoredQuietWindow => ({
  accountId: accountFor(letter),
  startLocalMinute: 1320,
  endLocalMinute: 420,
  confirmedUtc: { startUtcMinute: 180, endUtcMinute: 720 },
});
const FORM = { ...EMPTY_REGISTER_FORM, handle: "chai_lover", declaredAdult: true, acceptedTerms: true };
const storeOver = (storage = memoryStorage({ "yaarian.installId": INSTALL_ID })) => ({ storage, store: new SessionStore(storage, () => INSTALL_ID) });

describe("storage across session generations (M3)", () => {
  it("a delayed delete from A does not erase B's saved session (auth flow, reviewer probe)", async () => {
    const { storage, store } = storeOver();
    const tokens = [tokenFor("A"), tokenFor("B")];
    const accounts = [accountFor("A"), accountFor("B")];
    const register = jest.fn(async () => ({ ...sessionOf("A"), sessionToken: tokens.shift()!, accountId: accounts.shift()!, ageAssurance: "declared" }) as never);
    const auth = new AuthController(store, register);
    await auth.load();
    await auth.register(FORM);
    await auth.settled();
    const gate = deferred();
    storage.gates.set(`delete ${SESSION_KEY}`, gate.promise);
    const pending = auth.sessionRejected(tokenFor("A"));
    await auth.register(FORM); // B signs in while A's delete is still stuck; the UI does not wait for storage
    expect(auth.token()).toBe(tokenFor("B"));
    gate.resolve();
    await pending;
    await auth.settled();
    expect(await store.load(new Date())).toMatchObject({ sessionToken: tokenFor("B") });
    const order = storage.log.filter((entry) => entry.endsWith(SESSION_KEY) && !entry.startsWith("get"));
    expect(order.slice(-2)).toEqual([`delete ${SESSION_KEY}`, `set ${SESSION_KEY}`]); // A's cleanup finished before B persisted
  });

  it("a stale clear(A) after B is live keeps B's session and window and removes only A's window", async () => {
    const { storage, store } = storeOver();
    await store.save(A);
    await store.saveQuietWindow(A, windowFor("A"));
    await store.save(B);
    await store.saveQuietWindow(B, windowFor("B"));
    await store.clear(A);
    expect(storage.data.has(SESSION_KEY)).toBe(true);
    expect(JSON.parse(storage.data.get(SESSION_KEY)!).sessionToken).toBe(tokenFor("B"));
    expect(storage.data.has(quietKeyOf("B"))).toBe(true);
    expect(storage.data.has(quietKeyOf("A"))).toBe(false);
  });

  it("a delayed quiet-window save from A does not overwrite B's window", async () => {
    const { storage, store } = storeOver();
    await store.save(A);
    const gate = deferred();
    storage.gates.set(`set ${quietKeyOf("A")}`, gate.promise);
    const stuck = store.saveQuietWindow(A, windowFor("A"));
    await new Promise((resolve) => setImmediate(resolve));
    expect(storage.log).toContain(`set ${quietKeyOf("A")}`); // A's write has really started and is stuck mid-flight
    const cleared = store.clear(A);
    const bSession = store.save(B); // queued behind A's stuck write
    const bSaved = store.saveQuietWindow(B, windowFor("B"));
    gate.resolve();
    await Promise.all([stuck, cleared, bSession, bSaved]);
    expect(storage.data.has(quietKeyOf("B"))).toBe(true);
    expect(JSON.parse(storage.data.get(quietKeyOf("B"))!).accountId).toBe(accountFor("B"));
    expect(storage.data.has(quietKeyOf("A"))).toBe(false); // A's clear ran after A's own save and erased it
    expect(JSON.parse(storage.data.get(SESSION_KEY)!).sessionToken).toBe(tokenFor("B"));
  });

  it("a quiet-window save for a session that is no longer live writes nothing and says so", async () => {
    const { storage, store } = storeOver();
    await store.save(A);
    await store.clear(A);
    await store.save(B);
    storage.log.length = 0;
    await expect(store.saveQuietWindow(A, windowFor("A"))).resolves.toBe(false);
    expect(storage.log.filter((entry) => entry.startsWith("set") || entry.startsWith("delete"))).toEqual([]);
  });

  it("sign-out of A erases its session and its own window", async () => {
    const { storage, store } = storeOver();
    await store.save(A);
    await store.saveQuietWindow(A, windowFor("A"));
    await store.clear(A);
    expect(storage.data.has(SESSION_KEY)).toBe(false);
    expect(storage.data.has(quietKeyOf("A"))).toBe(false);
  });

  it("clear(null) (start over) erases whatever session is stored, with its window", async () => {
    const { storage, store } = storeOver(memoryStorage({ [SESSION_KEY]: JSON.stringify(A), [quietKeyOf("A")]: JSON.stringify(windowFor("A")) }));
    await store.clear(null);
    expect([...storage.data.keys()]).toEqual([]);
  });

  it("keeps a session whose stored expiry has passed (stored expiry is only a hint, F-T-033-4)", async () => {
    const expired = { ...A, expiresAt: "2020-01-01T00:00:00.000Z" };
    const { storage, store } = storeOver(memoryStorage({ [SESSION_KEY]: JSON.stringify(expired), [quietKeyOf("A")]: JSON.stringify(windowFor("A")) }));
    await expect(store.load(new Date("2026-12-17T00:00:00Z"))).resolves.toEqual(expired);
    expect(storage.data.has(SESSION_KEY)).toBe(true);
    expect(storage.data.has(quietKeyOf("A"))).toBe(true);
  });

  it("a failing delete does not block the next save, and the failure is reported", async () => {
    const { storage, store } = storeOver();
    await store.save(A);
    const original = storage.deleteItem;
    storage.deleteItem = async () => {
      throw new Error("delete failed");
    };
    await expect(store.clear(A)).rejects.toThrow("delete failed");
    storage.deleteItem = original;
    await store.save(B);
    expect(JSON.parse(storage.data.get(SESSION_KEY)!).sessionToken).toBe(tokenFor("B"));
  });

  it("refuses a key built from an unsafe account id", async () => {
    const { store } = storeOver();
    const evil = { ...A, accountId: "acct_../escape" } as unknown as typeof A;
    await store.save(A);
    await expect(store.loadQuietWindow(evil)).rejects.toThrow("invalid account id");
  });

  it("a window stored under one account's key is never returned for another account", async () => {
    const { store } = storeOver(memoryStorage({ [quietKeyOf("B")]: JSON.stringify(windowFor("A")) }));
    await store.save(B);
    await expect(store.loadQuietWindow(B)).resolves.toBeNull();
  });
});
