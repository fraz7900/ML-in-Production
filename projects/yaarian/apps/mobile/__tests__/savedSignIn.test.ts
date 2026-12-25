/**
 * T-048 A6b, F-T-048-421 and 422: a saved sign-in or a clean-up mark that cannot be read is never deleted silently.
 */
import { SessionStore } from "../src/session/sessionStore";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const KEY = "yaarian.session";
const MARK = "yaarian.cleanup";
const A = sessionOf("A");
const stored = JSON.stringify(A);
const mark = (extra: object = {}) => JSON.stringify({ sessionKey: true, ownerTokens: [A.sessionToken], quietAccountId: null, ...extra });

describe("a saved sign-in that cannot be read", () => {
  it.each([
    ["cut off", stored.slice(0, -1)],
    ["something else", '{"a":1}'],
    ["short of a field", JSON.stringify({ ...A, handle: undefined })],
  ])("%s: the load fails, so the person is asked, and the value stays", async (_name, raw) => {
    const disk = memoryStorage({ [KEY]: raw });
    await expect(new SessionStore(disk).load()).rejects.toThrow();
    expect(disk.data.get(KEY)).toBe(raw);
  });

  it("goes when the person gives it up", async () => {
    const disk = memoryStorage({ [KEY]: stored.slice(0, -1) });
    const store = new SessionStore(disk);
    await expect(store.load()).rejects.toThrow();
    await store.clear(null);
    expect(disk.data.has(KEY)).toBe(false);
  });

  it("with one field more than this app knows, it is read", async () => {
    const disk = memoryStorage({ [KEY]: JSON.stringify({ ...A, ageAssurance: "declared" }) });
    await expect(new SessionStore(disk).load()).resolves.toEqual(A);
  });
});

describe("a clean-up mark", () => {
  it("that cannot be read erases nothing, and nothing is restored past it", async () => {
    const disk = memoryStorage({ [KEY]: stored, [MARK]: "{" });
    await expect(new SessionStore(disk).load()).rejects.toThrow();
    expect([disk.data.get(KEY), disk.data.get(MARK)]).toEqual([stored, "{"]);
  });

  it("that cannot be read goes with the account when the person gives it up", async () => {
    const disk = memoryStorage({ [KEY]: stored, [MARK]: "{" });
    const store = new SessionStore(disk);
    await expect(store.load()).rejects.toThrow();
    await store.clear(null);
    expect([disk.data.has(KEY), disk.data.has(MARK)]).toEqual([false, false]);
  });

  it("that cannot be read with no sign-in beside it: signed out, and a new account is not caught by it", async () => {
    const disk = memoryStorage({ [MARK]: "{" });
    const store = new SessionStore(disk);
    await expect(store.load()).resolves.toBeNull();
    expect(disk.data.get(MARK)).toBe("{");
    await store.save(A);
    await expect(new SessionStore(disk).load()).resolves.toEqual(A);
  });

  it("with one field more than this app knows, it is carried out", async () => {
    const disk = memoryStorage({ [KEY]: stored, [MARK]: mark({ later: 1 }) });
    await expect(new SessionStore(disk).load()).resolves.toBeNull();
    expect(disk.data.has(KEY)).toBe(false);
  });
});
