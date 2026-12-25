import { AuthController, STORAGE_CLEAR_TEXT } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { INSTALL_ID } from "../test-support/fixtures";
import { deferred, memoryStorage, sessionOf, type MemoryStorage } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const A = sessionOf("A");
const B = sessionOf("B");
const SESSION_KEY = "yaarian.session";
const INTENT_KEY = "yaarian.cleanup";
const QUIET_KEY = `yaarian.quietWindow.${A.accountId}`;
const FORM = { ...EMPTY_REGISTER_FORM, handle: "chai_lover", declaredAdult: true, acceptedTerms: true };
const later = () => new Promise<void>((resolve) => setImmediate(resolve));

const appOver = (storage: MemoryStorage) =>
  new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => ({ ...B, ageAssurance: "declared" }) as never);
const seeded = () => memoryStorage({ "yaarian.installId": INSTALL_ID, [SESSION_KEY]: JSON.stringify(A), [QUIET_KEY]: "{}" });

describe("a cleanup never removes a newer session (F-T-010-4)", () => {
  it.each([SESSION_KEY, QUIET_KEY])("A's failed 401 cleanup (one failed delete of %s) does not erase B's saved session on restart", async (failing) => {
    const storage = seeded();
    const controller = appOver(storage);
    await controller.load();
    const realDelete = storage.deleteItem;
    let failedOnce = false;
    storage.deleteItem = async (key) => {
      if (key === failing && !failedOnce) {
        failedOnce = true;
        throw new Error("one transient failure");
      }
      return realDelete(key);
    };
    await controller.sessionRejected(A.sessionToken);
    expect(failedOnce).toBe(true);
    expect(controller.getView().state.kind).toBe("signedOut"); // F-T-010-8: the reviewer's saved reproduction also checks this
    expect(controller.getView().error).toContain(STORAGE_CLEAR_TEXT);

    await controller.register(FORM); // B
    await controller.settled();
    expect(controller.token()).toBe(B.sessionToken); // F-T-010-8: B is live in memory
    expect(controller.getView().notice).toBeNull(); // F-T-010-8: and no save warning is shown (warning.diff makes this fail)
    expect(JSON.parse(storage.data.get(SESSION_KEY)!).sessionToken).toBe(B.sessionToken);

    const restarted = appOver(memoryStorage(Object.fromEntries(storage.data)));
    await restarted.load();
    expect(restarted.getView().state).toMatchObject({ kind: "signedIn", session: { sessionToken: B.sessionToken } });
    expect(restarted.token()).toBe(B.sessionToken);
  });
});

describe("a successful cleanup is completed and leaves no intent (F-T-010-5)", () => {
  it("reaches the final intent deletion before registration is shown", async () => {
    const storage = seeded();
    const gate = deferred();
    const controller = appOver(storage);
    await controller.load();
    storage.gates.set(`delete ${INTENT_KEY}`, gate.promise);
    const signingOut = controller.signOut();
    await later();
    expect(storage.log.at(-1)).toBe(`delete ${INTENT_KEY}`); // the operation was reached
    expect(controller.getView().state.kind).toBe("signingOut");
    expect(storage.data.has(INTENT_KEY)).toBe(true);
    gate.resolve();
    await signingOut;
    expect(storage.data.has(INTENT_KEY)).toBe(false);
    expect(controller.getView().state.kind).toBe("signedOut");
  });
});
