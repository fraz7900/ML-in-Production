// Copy to apps/mobile/__tests__ in a disposable Yaarian checkout of either revision.
// After the guarded npm ci and npm run build:shared, run from projects/yaarian:
// npm run test -w @yaarian/mobile -- --runInBand delta.test.ts
import { AuthController, STORAGE_CLEAR_TEXT } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { INSTALL_ID } from "../test-support/fixtures";
import { deferred, memoryStorage, sessionOf, type MemoryStorage } from "../test-support/storageFakes";
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
const A = sessionOf("A"), B = sessionOf("B");
const key = "yaarian.session", marker = "yaarian.cleanup", quiet = "yaarian.quietWindow." + A.accountId;
const form = { ...EMPTY_REGISTER_FORM, handle: "chai_lover", declaredAdult: true, acceptedTerms: true };
const app = (s: MemoryStorage) => new AuthController(new SessionStore(s, () => INSTALL_ID), async () => ({ ...B, ageAssurance: "declared" }) as never);
const seed = () => memoryStorage({ "yaarian.installId": INSTALL_ID, [key]: JSON.stringify(A) });
const later = () => new Promise<void>(resolve => setImmediate(resolve));

it.each([key, quiet])("A's failed 401 cleanup must not erase a successful B save on restart (one failed delete of %s)", async target => {
  const s = seed(), c = app(s);
  await c.load();
  const del = s.deleteItem;
  let failed = false;
  s.deleteItem = async k => {
    if (k === target && !failed) { failed = true; throw new Error("one transient failure"); }
    return del(k);
  };
  await c.sessionRejected(A.sessionToken);
  expect(failed).toBe(true);
  expect(c.getView().state.kind).toBe("signedOut");
  expect(c.getView().error).toContain(STORAGE_CLEAR_TEXT);
  await c.register(form);
  await c.settled();
  expect(c.token() === B.sessionToken).toBe(true);
  expect(c.getView().notice).toBeNull();
  expect(s.data.get(key) === JSON.stringify(B) || JSON.parse(s.data.get(key)!).sessionToken === B.sessionToken).toBe(true);
  const fresh = memoryStorage(Object.fromEntries(s.data)), restarted = app(fresh);
  await restarted.load();
  console.log({ target, markerBeforeRestart: s.data.has(marker), restartOperations: fresh.log, savedSessionSurvived: fresh.data.has(key) });
  expect(restarted.getView().state.kind).toBe("signedIn");
  expect(restarted.token() === B.sessionToken).toBe(true);
});
it("checks restart before the first durable cleanup write", async () => {
  const s = seed(), c = app(s), gate = deferred();
  await c.load();
  s.gates.set("set " + marker,gate.promise);
  s.gates.set("delete " + key,gate.promise);
  const pending = c.signOut();
  await later();
  expect(c.token()).toBeNull();
  const snapshot = memoryStorage(Object.fromEntries(s.data));
  console.log({pendingView:c.getView().state.kind, lastOp:s.log.at(-1),markerPresent:s.data.has(marker)});
  gate.resolve(); await pending;
  expect(s.data.has(key)).toBe(false);
  const restarted = app(snapshot);
  await restarted.load();
  expect(restarted.getView().state.kind).toBe("signedOut");
});
it("blocks registration after persistent delete failure and exposes retry", async () => {
  const s = seed(), c = app(s);
  await c.load();
  s.deleteItem = async () => {throw Error("delete");};
  await c.signOut(); await c.register(form);
  expect(c.token() === null).toBe(true);
  expect(c.getView()).toMatchObject({state:{kind:"signingOut",failed:true},error:STORAGE_CLEAR_TEXT});
});
it("crash at the first delete after a completed in-flight save cannot restore B",async () => {
  const s = memoryStorage({"yaarian.installId": INSTALL_ID}), c = app(s), save = deferred(), del = deferred();
  s.gates.set("set "+key,save.promise);
  await c.register(form); await later();
  expect(s.log.at(-1)).toEqual("set "+key);
  s.gates.set("delete "+key,del.promise);
  const pending = c.signOut();
  await later();
  expect(s.log).not.toContain("delete "+key);
  save.resolve(); await later();
  expect(s.log.at(-1)).toBe("delete "+key);
  expect(s.data.has(key)).toBe(true);
  const restarted = app(memoryStorage(Object.fromEntries(s.data)));
  del.resolve(); await pending;
  expect(s.data.has(key)).toBe(false);
  await restarted.load();
  expect(restarted.getView().state.kind).toBe("signedOut");
});
