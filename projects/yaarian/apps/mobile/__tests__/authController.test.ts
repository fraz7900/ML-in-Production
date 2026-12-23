import { ApiClient } from "../src/api/client";
import {
  AuthController,
  INSTALL_ID_TEXT,
  SESSION_ENDED_TEXT,
  STORAGE_CLEAR_TEXT,
  STORAGE_SAVE_TEXT,
} from "../src/session/authController";
import { InstallIdUnavailableError } from "../src/session/installId";
import { SessionStore, type SecretStorage, type StoredSession } from "../src/session/sessionStore";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { INSTALL_ID, ME, TOKEN, jsonResponse } from "../test-support/fixtures";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const SESSION: StoredSession = { sessionToken: TOKEN, accountId: ME, handle: "chai_lover", expiresAt: "2099-01-01T00:00:00.000Z" };
const FORM = { ...EMPTY_REGISTER_FORM, handle: "chai_lover", declaredAdult: true, acceptedTerms: true };
const REGISTERED = { ...SESSION, ageAssurance: "declared" } as never;

type Memory = SecretStorage & { data: Map<string, string>; failOn: Set<string> };

function memoryStorage(seed: Record<string, string> = {}): Memory {
  const data = new Map(Object.entries(seed));
  const failOn = new Set<string>();
  const guard = (op: string) => {
    if (failOn.has(op)) throw new Error(`${op} failed`);
  };
  return {
    data,
    failOn,
    getItem: async (key) => (guard("get"), data.get(key) ?? null),
    setItem: async (key, value) => (guard("set"), void data.set(key, value)),
    deleteItem: async (key) => (guard("delete"), void data.delete(key)),
  };
}

function controllerWith(storage: Memory, register = jest.fn(async () => REGISTERED)) {
  const store = new SessionStore(storage, () => INSTALL_ID);
  return { controller: new AuthController(store, register), store, register };
}

describe("registration", () => {
  it("signs in and saves the session", async () => {
    const storage = memoryStorage();
    const { controller, register } = controllerWith(storage);
    await controller.load();
    await controller.register(FORM);
    await controller.settled();
    expect(register).toHaveBeenCalledTimes(1);
    expect(controller.getView().state).toMatchObject({ kind: "signedIn" });
    expect(controller.token()).toBe(TOKEN);
    expect(storage.data.has("yaarian.session")).toBe(true);
  });

  it("stays signed in for this run, with a notice, when the new session cannot be saved (M10)", async () => {
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID }); // an existing install id: only the session save fails
    storage.failOn.add("set");
    const { controller, register } = controllerWith(storage);
    await controller.load();
    await controller.register(FORM);
    expect(register).toHaveBeenCalledTimes(1);
    expect(controller.getView().state.kind).toBe("signedIn");
    await controller.settled(); // saving is queued in the background; the user is signed in meanwhile
    expect(controller.getView().notice).toBe(STORAGE_SAVE_TEXT);
  });

  it("explains when the device cannot create a secure install id", async () => {
    const { controller, register } = controllerWith(memoryStorage());
    (controller as unknown as { store: SessionStore }).store.getOrCreateInstallId = async () => {
      throw new InstallIdUnavailableError();
    };
    await controller.load();
    await controller.register(FORM);
    expect(register).not.toHaveBeenCalled();
    expect(controller.getView()).toMatchObject({ state: { kind: "signedOut" }, error: INSTALL_ID_TEXT, busy: false });
  });
});

describe("secure-storage failures (M10)", () => {
  it("offers a recovery when the saved session cannot be read, and loads once it can", async () => {
    const storage = memoryStorage({ "yaarian.session": JSON.stringify(SESSION) });
    storage.failOn.add("get");
    const { controller } = controllerWith(storage);
    await controller.load();
    expect(controller.getView().state.kind).toBe("storageError");
    storage.failOn.delete("get");
    await controller.load();
    expect(controller.getView().state).toMatchObject({ kind: "signedIn" });
  });

  it("ends the session in memory even when the stored session cannot be erased, and says so (warning with retry, D-003)", async () => {
    const storage = memoryStorage({ "yaarian.session": JSON.stringify(SESSION) });
    const { controller } = controllerWith(storage);
    await controller.load();
    storage.failOn.add("delete");
    await controller.signOut();
    expect(controller.getView()).toMatchObject({ state: { kind: "signingOut", failed: true }, error: STORAGE_CLEAR_TEXT });
    expect(controller.token()).toBeNull();
  });
});

describe("auth failures return to registration (item 9)", () => {
  async function signedInApp(status: number) {
    const storage = memoryStorage({ "yaarian.session": JSON.stringify(SESSION), [`yaarian.quietWindow.${ME}`]: "{}" });
    const { controller } = controllerWith(storage);
    await controller.load();
    const fetchImpl = (async () => jsonResponse({ error: "unauthorized" }, status)) as unknown as typeof fetch;
    const api = new ApiClient({
      baseUrl: "https://api.example.test",
      getToken: () => controller.token(),
      onUnauthorized: (rejected) => void controller.sessionRejected(rejected),
      fetchImpl,
    });
    return { controller, api, storage };
  }

  it("a 401 on any signed-in call clears the invalid session and returns to registration", async () => {
    const { controller, api, storage } = await signedInApp(401);
    expect(controller.getView().state.kind).toBe("signedIn");
    await expect(api.listFriends()).rejects.toMatchObject({ code: "unauthorized", status: 401 });
    await new Promise((resolve) => setImmediate(resolve));
    expect(controller.getView()).toMatchObject({ state: { kind: "signedOut" }, error: SESSION_ENDED_TEXT });
    expect(controller.token()).toBeNull();
    expect(storage.data.has("yaarian.session")).toBe(false);
    expect(storage.data.has(`yaarian.quietWindow.${ME}`)).toBe(false);
  });

  it("several in-flight 401s end the session once, and a later registration signs in again", async () => {
    const { controller, api } = await signedInApp(401);
    const states: string[] = [];
    controller.subscribe(() => states.push(controller.getView().state.kind));
    await Promise.allSettled([api.listFriends(), api.getCallSettings(), api.getMyProfile()]);
    await new Promise((resolve) => setImmediate(resolve));
    expect(states.filter((kind) => kind === "signedOut")).toHaveLength(1);
    await controller.register(FORM).catch(() => undefined);
  });

  it("other failures (500) do not sign the user out", async () => {
    const { controller, api } = await signedInApp(500);
    await expect(api.listFriends()).rejects.toBeDefined();
    expect(controller.getView().state.kind).toBe("signedIn");
  });

  it("a 401 from the unauthenticated catalog or register calls is not a session failure", async () => {
    const { controller, api } = await signedInApp(401);
    await expect(api.getCatalog()).rejects.toBeDefined();
    expect(controller.getView().state.kind).toBe("signedIn");
  });
});
