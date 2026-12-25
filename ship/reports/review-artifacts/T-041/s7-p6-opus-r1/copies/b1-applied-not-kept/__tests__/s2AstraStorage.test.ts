// Copy into apps/mobile/__tests__ and run Jest in band. No live identity or native storage.
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { memoryStorage, sessionOf, deferred } from "../test-support/storageFakes";
import { INSTALL_ID } from "../test-support/fixtures";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/hooks/useLoader", () => ({ messageFor: () => "failed" }));
const A = sessionOf("A"), B = sessionOf("B");
const key = "yaarian.session", record = "yaarian.cleanup", quiet = "yaarian.quietWindow." + A.accountId;
const now = () => new Date("2026-12-19");
const app = (storage: ReturnType<typeof memoryStorage>) =>
  new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => ({ ...B, ageAssurance: "declared" }) as never, now);
const later = () => new Promise(resolve => setImmediate(resolve));
const broken = async () => { throw Error("storage unavailable"); };
it("301 start over with unreadable session and older owner must erase the current account on restart", async () => {
  // A's cleanup was interrupted, then B successfully saved. Valid previous-version record.
  const storage = memoryStorage({
    [record]: JSON.stringify({sessionKey: true, ownerToken: A.sessionToken, quietAccountId: A.accountId}),
    [key]: JSON.stringify(B),
  });
  const controller = app(storage);
  const get = storage.getItem;
  storage.getItem = k => k === key ? broken() : get(k);
  await controller.load();
  expect(controller.getView().state.kind).toBe("storageError");
  const gate = deferred();
  storage.gates.set("delete " + key, gate.promise);
  const ending = controller.signOut();
  await later();
  expect(storage.log.at(-1)).toBe("delete " + key);
  expect(storage.log).toContain("set " + record);
  expect(JSON.parse(storage.data.get(record)!).sessionKey).toBe(true);
  const restart = app(memoryStorage(Object.fromEntries(storage.data)));
  gate.resolve();
  await ending;
  await restart.load();
  expect(restart.getView().state.kind).toBe("signedOut");
});
async function switchAfterFailure() {
  const storage = memoryStorage({[key]: JSON.stringify(A), [quiet]:"{}", "yaarian.installId":INSTALL_ID});
  const controller = app(storage);
  await controller.load();
  const del = storage.deleteItem;
  storage.deleteItem = broken;
  await controller.sessionRejected(A.sessionToken);
  storage.deleteItem = del;
  expect(storage.data.has(record)).toBe(true);
  const set = storage.setItem;
  storage.setItem = (k,v) => k === key ? broken() : set(k,v);
  await controller.register({...EMPTY_REGISTER_FORM, handle:B.handle, declaredAdult:true, acceptedTerms:true});
  await controller.settled();
  expect(controller.getView().state.kind).toBe("signedIn");
  expect(JSON.parse(storage.data.get(key)!).accountId).toBe(A.accountId);
  return {storage, controller};
}
it("302 two read failures during B cleanup must not uncover rejected A", async () => {
  const {storage, controller} = await switchAfterFailure();
  storage.getItem = broken;
  const gate = deferred();
  storage.gates.set("delete " + key, gate.promise);
  const ending = controller.signOut();
  await later();
  expect(storage.log.at(-1)).toBe("delete " + key);
  expect(JSON.parse(storage.data.get(record)!).quietAccountId).toBe(B.accountId);
  const restart = app(memoryStorage(Object.fromEntries(storage.data)));
  gate.resolve();
  await ending;
  await restart.load();
  expect(restart.getView().state.kind).toBe("signedOut");
});
it("303 a transient cleanup record read error must not retire an older quiet window without deleting it", async () => {
  const {storage, controller} = await switchAfterFailure();
  const get = storage.getItem;
  let fail = true;
  storage.getItem = k => {
    if (k === record && fail) { fail = false; return broken(); }
    return get(k);
  };
  await controller.signOut();
  if (controller.getView().state.kind === "signingOut") await controller.retrySignOut();
  const copy = memoryStorage(Object.fromEntries(storage.data));
  const restart = app(copy);
  await restart.load();
  expect(copy.data.has(record)).toBe(false);
  expect(copy.data.has(quiet)).toBe(false);
});
