import { AuthController, STORAGE_CLEAR_TEXT } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { INSTALL_ID } from "../test-support/fixtures";
import { deferred, memoryStorage, sessionOf, type MemoryStorage } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const A = sessionOf("A");
const SESSION_KEY = "yaarian.session";
const QUIET_KEY = `yaarian.quietWindow.${A.accountId}`;
const FORM = { ...EMPTY_REGISTER_FORM, handle: "chai_lover", declaredAdult: true, acceptedTerms: true };
const later = () => new Promise((resolve) => setImmediate(resolve));

function appOver(storage: MemoryStorage, register = jest.fn(async () => ({ ...A, ageAssurance: "declared" }) as never)) {
  return { controller: new AuthController(new SessionStore(storage, () => INSTALL_ID), register), register };
}

const seeded = () => memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(A), [QUIET_KEY]: "{}" });

/** A restart: a new process over exactly what the secure store held at that moment. */
async function restartOver(snapshot: Record<string, string>, failDeletes = false) {
  const storage = memoryStorage(snapshot);
  if (failDeletes) storage.deleteItem = async () => Promise.reject(new Error("delete failed"));
  const app = appOver(storage);
  await app.controller.load();
  return { ...app, storage };
}

describe("sign-out while a registration save is in flight (F-T-010-1a)", () => {
  it("never leaves a token on disk after cleanup, and shows registration only after cleanup settles", async () => {
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
    const gate = deferred();
    storage.gates.set(`set ${SESSION_KEY}`, gate.promise);
    const { controller } = appOver(storage);
    await controller.load();
    await controller.register(FORM); // signed in; the save has started and is blocked mid-write
    await later();
    expect(storage.log).toContain(`set ${SESSION_KEY}`);

    const signingOut = controller.signOut();
    expect(controller.getView().state).toEqual({ kind: "signingOut", failed: false });
    expect(controller.token()).toBeNull(); // the in-memory token is invalid at once
    gate.resolve();
    await signingOut;

    expect(controller.getView().state.kind).toBe("signedOut");
    expect(storage.data.has(SESSION_KEY)).toBe(false);
  });

  it("stays on the pending state while the delete is slow, and ignores a registration attempt meanwhile", async () => {
    const storage = seeded();
    const gate = deferred();
    const { controller, register } = appOver(storage);
    await controller.load();
    storage.gates.set(`delete ${SESSION_KEY}`, gate.promise);
    const signingOut = controller.signOut();
    await later();
    expect(controller.getView().state).toEqual({ kind: "signingOut", failed: false });
    await controller.register(FORM);
    expect(register).not.toHaveBeenCalled();
    gate.resolve();
    await signingOut;
    expect(controller.getView().state.kind).toBe("signedOut");
  });
});

describe("a restart during sign-out never restores the previous account (F-T-010-1b)", () => {
  const BOUNDARIES: readonly [string, string | null][] = [
    ["before the session key is deleted (cleanup intent recorded)", `delete ${SESSION_KEY}`],
    ["during clear: session key gone, quiet window not yet deleted", `delete ${QUIET_KEY}`],
    ["during clear: everything deleted, cleanup intent not yet removed", "delete yaarian.cleanup"],
    ["after clear has finished", null],
  ];

  it.each(BOUNDARIES)("restart %s", async (_name, gateOn) => {
    const storage = seeded();
    const gate = deferred();
    const { controller } = appOver(storage);
    await controller.load();
    if (gateOn !== null) storage.gates.set(gateOn, gate.promise);
    const signingOut = controller.signOut();
    if (gateOn !== null) await later();
    if (gateOn !== null) expect(storage.log.at(-1)).toBe(gateOn); // the boundary was really reached
    const crashed = Object.fromEntries(storage.data); // the process dies here
    gate.resolve();
    await signingOut;
    expect(storage.data.has("yaarian.cleanup")).toBe(false); // a successful cleanup leaves no intent

    const restarted = await restartOver(gateOn === null ? Object.fromEntries(storage.data) : crashed);
    expect(restarted.controller.getView().state.kind).toBe("signedOut");
    expect(restarted.controller.token()).toBeNull();
    expect(restarted.storage.data.has(SESSION_KEY)).toBe(false);
    expect(restarted.storage.data.has(QUIET_KEY)).toBe(false);
    expect(restarted.storage.data.has("yaarian.cleanup")).toBe(false); // the restart retired the intent
  });
});

describe("a cleanup that fails is reported and can be retried (F-T-010-1c)", () => {
  async function failedSignOut() {
    const storage = seeded();
    const { controller } = appOver(storage);
    await controller.load();
    const realDelete = storage.deleteItem;
    storage.deleteItem = async () => Promise.reject(new Error("delete failed"));
    await controller.signOut();
    return { controller, storage, heal: () => void (storage.deleteItem = realDelete) };
  }

  it("shows the warning, not registration, and keeps the token invalid", async () => {
    const { controller } = await failedSignOut();
    expect(controller.getView()).toMatchObject({ state: { kind: "signingOut", failed: true }, error: STORAGE_CLEAR_TEXT });
    expect(controller.token()).toBeNull();
  });

  it("retry completes the cleanup and then shows registration", async () => {
    const { controller, storage, heal } = await failedSignOut();
    heal();
    await controller.retrySignOut();
    expect(controller.getView()).toMatchObject({ state: { kind: "signedOut" }, error: null });
    expect(storage.data.has(SESSION_KEY)).toBe(false);
  });

  it("a restart after the failure completes the pending cleanup before restoring anything", async () => {
    const { storage } = await failedSignOut();
    const restarted = await restartOver(Object.fromEntries(storage.data));
    expect(restarted.controller.getView().state.kind).toBe("signedOut");
    expect(restarted.storage.data.has(SESSION_KEY)).toBe(false);
  });

  it("a restart whose startup cleanup also fails restores nothing: it reports a storage error", async () => {
    const { storage } = await failedSignOut();
    const restarted = await restartOver(Object.fromEntries(storage.data), true);
    expect(restarted.controller.getView().state.kind).toBe("storageError");
    expect(restarted.controller.token()).toBeNull();
  });
});
