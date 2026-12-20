import * as SecureStore from "expo-secure-store";

import { SessionStore, secureStorage, type StoredQuietWindow } from "../src/session/sessionStore";
import { INSTALL_ID } from "../test-support/fixtures";
import { accountFor, sessionOf } from "../test-support/storageFakes";

/** D-114 / F-T-014-301: the session token is stored device-only so a restored backup cannot carry it to a second phone. */
const DEVICE_ONLY = 6;
const OPTIONS = { keychainAccessible: DEVICE_ONLY };
const MARKER_KEY = "yaarian.storage.deviceOnly";
const SESSION_KEY = "yaarian.session";
const INSTALL_KEY = "yaarian.installId";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
  AFTER_FIRST_UNLOCK: 1,
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

const A = sessionOf("A");
const windowFor = (letter: string): StoredQuietWindow => ({
  accountId: accountFor(letter),
  startLocalMinute: 1320,
  endLocalMinute: 420,
  confirmedUtc: { startUtcMinute: 180, endUtcMinute: 720 },
});
const quietKeyOf = (letter: string) => `yaarian.quietWindow.${accountFor(letter)}`;

const mocked = SecureStore as unknown as { getItemAsync: jest.Mock; setItemAsync: jest.Mock; deleteItemAsync: jest.Mock };
let disk: Map<string, string>;
let writes: { key: string; value: string; options: unknown }[];

beforeEach(() => {
  disk = new Map();
  writes = [];
  mocked.getItemAsync.mockReset().mockImplementation(async (key: string) => disk.get(key) ?? null);
  mocked.setItemAsync.mockReset().mockImplementation(async (key: string, value: string, options?: unknown) => {
    writes.push({ key, value, options });
    disk.set(key, value);
  });
  mocked.deleteItemAsync.mockReset().mockImplementation(async (key: string) => void disk.delete(key));
});

/** Data a build before this change left on the device: written without the device-only option. */
function legacy(seed: Record<string, string>): void {
  for (const [key, value] of Object.entries(seed)) disk.set(key, value);
}

describe("device-only secure storage", () => {
  test("the adapter writes with WHEN_UNLOCKED_THIS_DEVICE_ONLY and nothing else in the options", async () => {
    await secureStorage.setItem("k", "v");
    expect(mocked.setItemAsync).toHaveBeenCalledWith("k", "v", OPTIONS);
    expect(Object.keys(writes[0]?.options as object)).toEqual(["keychainAccessible"]);
  });

  test("every write a session makes carries the option: install id, session, quiet window, cleanup record", async () => {
    const store = new SessionStore(secureStorage, () => INSTALL_ID);
    await store.getOrCreateInstallId();
    await store.save(A);
    await store.saveQuietWindow(A, windowFor("A"));
    await store.clear(A);
    const keys = writes.map((entry) => entry.key);
    expect(keys).toEqual(expect.arrayContaining([INSTALL_KEY, SESSION_KEY, quietKeyOf("A"), "yaarian.cleanup"]));
    expect(writes.length).toBeGreaterThan(3);
    for (const entry of writes) expect(entry.options).toEqual(OPTIONS);
  });

  test("reads and deletes are untouched", async () => {
    await secureStorage.getItem("k");
    await secureStorage.deleteItem("k");
    expect(mocked.getItemAsync).toHaveBeenCalledWith("k");
    expect(mocked.deleteItemAsync).toHaveBeenCalledWith("k");
  });
});

describe("migration of items stored before the change", () => {
  const seedLegacy = () =>
    legacy({
      [SESSION_KEY]: JSON.stringify(A),
      [INSTALL_KEY]: INSTALL_ID,
      [quietKeyOf("A")]: JSON.stringify(windowFor("A")),
    });

  test("restoring a legacy session first rewrites the session, install id and the account's quiet window device-only, values unchanged", async () => {
    seedLegacy();
    const before = new Map(disk);
    const store = new SessionStore();
    const restored = await store.load(new Date("2026-12-20T00:00:00.000Z"));
    expect(restored).toMatchObject({ sessionToken: A.sessionToken });
    const rewritten = writes.filter((entry) => entry.key !== MARKER_KEY);
    expect(rewritten.map((entry) => entry.key).sort()).toEqual([INSTALL_KEY, quietKeyOf("A"), SESSION_KEY].sort());
    for (const entry of writes) expect(entry.options).toEqual(OPTIONS);
    for (const [key, value] of before) expect(disk.get(key)).toBe(value);
    expect(disk.get(MARKER_KEY)).toBe("1");
  });

  test("the marker is written last, so an interrupted migration is retried", async () => {
    seedLegacy();
    await new SessionStore().load(new Date("2026-12-20T00:00:00.000Z"));
    expect(writes.at(-1)?.key).toBe(MARKER_KEY);
  });

  test("a session a pending cleanup is about to erase is never rewritten first", async () => {
    seedLegacy();
    legacy({ "yaarian.cleanup": JSON.stringify({ sessionKey: true, ownerTokens: [], quietAccountId: null }) });
    const restored = await new SessionStore().load(new Date("2026-12-20T00:00:00.000Z"));
    expect(restored).toBeNull();
    expect(writes.some((entry) => entry.key === SESSION_KEY)).toBe(false);
    expect(disk.has(SESSION_KEY)).toBe(false);
  });

  test("a second launch finds the marker and writes nothing", async () => {
    seedLegacy();
    await new SessionStore().load(new Date("2026-12-20T00:00:00.000Z"));
    writes.length = 0;
    await new SessionStore().load(new Date("2026-12-20T00:00:00.000Z"));
    expect(writes).toEqual([]);
  });

  test("a failed rewrite does not block the restore, leaves no marker and is retried on the next launch", async () => {
    seedLegacy();
    mocked.setItemAsync.mockImplementationOnce(async () => {
      throw new Error("keychain");
    });
    const restored = await new SessionStore().load(new Date("2026-12-20T00:00:00.000Z"));
    expect(restored).toMatchObject({ sessionToken: A.sessionToken });
    expect(disk.get(MARKER_KEY)).toBeUndefined();
    writes.length = 0;
    await new SessionStore().load(new Date("2026-12-20T00:00:00.000Z"));
    expect(disk.get(MARKER_KEY)).toBe("1");
    expect(writes.some((entry) => entry.key === SESSION_KEY)).toBe(true);
  });

  test("nothing stored: nothing is rewritten, only the marker", async () => {
    const restored = await new SessionStore().load(new Date("2026-12-20T00:00:00.000Z"));
    expect(restored).toBeNull();
    expect(writes.map((entry) => entry.key)).toEqual([MARKER_KEY]);
  });

  test("a store over another storage (tests, previews) performs no migration", async () => {
    seedLegacy();
    const calls: string[] = [];
    const storage = {
      getItem: async (key: string) => (calls.push(`get ${key}`), disk.get(key) ?? null),
      setItem: async (key: string) => void calls.push(`set ${key}`),
      deleteItem: async (key: string) => void calls.push(`delete ${key}`),
    };
    await new SessionStore(storage, () => INSTALL_ID).load(new Date("2026-12-20T00:00:00.000Z"));
    expect(calls.filter((entry) => entry.startsWith("set"))).toEqual([]);
  });
});

describe("Android backup", () => {
  test("app config disables Auto Backup so the keystore-wrapped store cannot be restored to another phone", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const config = require("../app.json") as { expo: { android: { allowBackup?: boolean } } };
    expect(config.expo.android.allowBackup).toBe(false);
  });
});
