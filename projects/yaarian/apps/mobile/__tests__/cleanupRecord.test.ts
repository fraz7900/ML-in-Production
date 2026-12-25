/**
 * T-023 slice 2 (design consult s2-design-consult.md, section 1): a cleanup never replaces an unfinished record, it
 * merges into it (F-T-010-6, F-T-010-7, D-024). Clear and replay apply a record with one routine.
 */
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { INSTALL_ID } from "../test-support/fixtures";
import { memoryStorage, sessionOf, type MemoryStorage } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../src/hooks/useLoader", () => ({ useLoader: jest.fn(), messageFor: () => "failed" }));

const SESSION_KEY = "yaarian.session";
const INTENT_KEY = "yaarian.cleanup";
const quietKey = (accountId: string) => `yaarian.quietWindow.${accountId}`;
const A = sessionOf("A");
const B = sessionOf("B");
const C = sessionOf("C");
const FORM = { ...EMPTY_REGISTER_FORM, handle: "chai_lover", declaredAdult: true, acceptedTerms: true };
const NOW = new Date("2026-12-19");

const storeOver = (storage: MemoryStorage) => new SessionStore(storage, () => INSTALL_ID);
const seeded = (extra: Record<string, string> = {}) => memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(A), ...extra });

/** Makes the next delete of each key in `keys` fail once (a transient secure-store error; the value stays). */
function failDeletes(storage: MemoryStorage, keys: string[]): void {
  const realDelete = storage.deleteItem;
  const failing = new Set(keys);
  storage.deleteItem = async (key) => {
    if (failing.delete(key)) throw new Error("transient");
    return realDelete(key);
  };
}

/** Fails every delete of `keys` until `heal()`; the failed delete leaves the value in place. */
function failDeletesUntilHealed(storage: MemoryStorage, keys: string[]): () => void {
  const realDelete = storage.deleteItem;
  storage.deleteItem = async (key) => {
    if (keys.includes(key)) throw new Error("transient");
    return realDelete(key);
  };
  return () => {
    storage.deleteItem = realDelete;
  };
}

/** A restart: a new store over exactly what the storage held; resolves to the restored account id or null. */
async function restartOver(storage: MemoryStorage): Promise<string | null> {
  const copy = memoryStorage(Object.fromEntries(storage.data));
  const restored = await storeOver(copy).load(NOW);
  expect(copy.data.has(INTENT_KEY)).toBe(false);
  return restored?.accountId ?? null;
}

const record = (storage: MemoryStorage): { ownerTokens?: string[]; quietAccountId?: string | null; earlierQuietAccountIds?: string[] } =>
  JSON.parse(storage.data.get(INTENT_KEY)!);

describe("cleanup record merge (T-023 slice 2, design consult section 1)", () => {
  it("1 a non-owning clear never erases the live session, and a restart restores it", async () => {
    const storage = seeded();
    const store = storeOver(storage);
    await store.load(NOW);
    failDeletes(storage, [SESSION_KEY]);
    await store.clear(A).catch(() => undefined); // A's delete fails: its record stays
    expect(storage.data.has(INTENT_KEY)).toBe(true);
    await store.save(B); // B is live now and on disk
    await store.clear(C); // C is not the live session: the shared key is B's
    expect(JSON.parse(storage.data.get(SESSION_KEY)!).accountId).toBe(B.accountId);
    expect(await restartOver(storage)).toBe(B.accountId);
  });

  it("2 a record with no owner is resolved at the next merge, so it cannot erase a session saved later", async () => {
    const storage = seeded({ [INTENT_KEY]: JSON.stringify({ sessionKey: true, quietAccountId: null }) });
    const store = storeOver(storage); // no load: the record is still unfinished
    failDeletes(storage, [SESSION_KEY]);
    await store.clear(A).catch(() => undefined);
    await store.save(C);
    expect(await restartOver(storage)).toBe(C.accountId);
  });

  it("3 every earlier quiet window is deleted before the record, so B's clean sign-out also erases A's", async () => {
    const storage = seeded({ [quietKey(A.accountId)]: "{}", [quietKey(B.accountId)]: "{}" });
    const app = new AuthController(storeOver(storage), async () => ({ ...B, ageAssurance: "declared" }) as never);
    await app.load();
    failDeletes(storage, [SESSION_KEY, quietKey(A.accountId)]);
    await app.sessionRejected(A.sessionToken); // both of A's deletes fail once: the record stays
    expect(storage.data.has(INTENT_KEY)).toBe(true);
    await app.register(FORM);
    await app.signOut(); // B's cleanup succeeds
    expect({
      record: storage.data.has(INTENT_KEY),
      quietA: storage.data.has(quietKey(A.accountId)),
      quietB: storage.data.has(quietKey(B.accountId)),
      session: storage.data.has(SESSION_KEY),
    }).toEqual({ record: false, quietA: false, quietB: false, session: false });
    expect(await restartOver(storage)).toBeNull();
  });

  it("4 three sessions rejected in a row with a failed delete each keep at most two owner tokens, and a restart ends signed out", async () => {
    const storage = seeded();
    const accounts = [B, C, sessionOf("D")];
    let next = 0;
    const app = new AuthController(storeOver(storage), async () => ({ ...accounts[next++]!, ageAssurance: "declared" }) as never);
    await app.load();
    const realSet = storage.setItem;
    storage.setItem = async (key, value) => {
      if (key === SESSION_KEY) throw new Error("save"); // no later session reaches the disk: A stays stored
      return realSet(key, value);
    };
    const heal = failDeletesUntilHealed(storage, [SESSION_KEY]);
    await app.sessionRejected(A.sessionToken);
    for (const account of accounts) {
      expect((record(storage).ownerTokens ?? []).length).toBeLessThanOrEqual(2);
      await app.register(FORM);
      await app.settled();
      await app.sessionRejected(account.sessionToken);
    }
    expect((record(storage).ownerTokens ?? []).length).toBeLessThanOrEqual(2);
    expect(record(storage).ownerTokens ?? []).toContain(A.sessionToken); // the stored session stays covered
    heal();
    expect(await restartOver(storage)).toBeNull();
  });

  it("5 a legacy quiet-only record parses and never touches the session key (F-T-010-7)", async () => {
    const storage = seeded({
      [INTENT_KEY]: JSON.stringify({ sessionKey: false, quietAccountId: B.accountId }),
      [quietKey(B.accountId)]: "{}",
    });
    expect(await restartOver(storage)).toBe(A.accountId);
    const copy = memoryStorage(Object.fromEntries(storage.data));
    await storeOver(copy).load(NOW);
    expect(copy.data.has(quietKey(B.accountId))).toBe(false);
  });

  it("6 a record that does not parse erases nothing by itself, and nothing is restored past it", async () => {
    const storage = seeded({ [INTENT_KEY]: "{not json" });
    await expect(restartOver(storage)).rejects.toThrow(); // the person is asked (F-T-048-422)
    expect(storage.data.has(SESSION_KEY)).toBe(true);
  });
});
