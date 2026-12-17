import { AppRoot } from "../App";
import { ApiError } from "../src/api/errors";
import { SessionStore, type SecretStorage, type StoredSession } from "../src/session/sessionStore";
import { SignedInApp } from "../src/SignedInApp";
import { INSTALL_ID, ME, TOKEN, jsonResponse } from "../test-support/fixtures";
import { CATALOG, FakeSocket, OWN_PROFILE, makeApi } from "../test-support/fakeApi";
import { mount, settle } from "../test-support/render";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- a jest.mock factory must require lazily
jest.mock("react-native", () => require("../test-support/native").native);
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaProvider: ({ children }: { children: unknown }) => children }));
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a jest.mock factory must require lazily
jest.mock("livekit-client", () => require("../test-support/livekitFakes").liveKitClientModule);
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a jest.mock factory must require lazily
jest.mock("@livekit/react-native", () => require("../test-support/livekitFakes").reactNativeModule);

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const SESSION: StoredSession = { sessionToken: TOKEN, accountId: ME, handle: "chai_lover", expiresAt: "2099-01-01T00:00:00.000Z" };

function memoryStorage(seed: Record<string, string> = {}): SecretStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(seed));
  return {
    data,
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => void data.set(key, value),
    deleteItem: async (key) => void data.delete(key),
  };
}

beforeEach(() => {
  FakeSocket.instances = [];
  (globalThis as { WebSocket?: unknown }).WebSocket = FakeSocket;
});

describe("registration -> profile setup -> tabs (B1)", () => {
  it("leaves the setup screen after the profile is saved and lands on the tabs", async () => {
    const storage = memoryStorage();
    const store = new SessionStore(storage, () => INSTALL_ID);
    let saved = false;
    const calls: string[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      const key = `${init.method} ${new URL(url).pathname}`;
      calls.push(key);
      switch (key) {
        case "POST /v1/accounts":
          return jsonResponse({ accountId: ME, handle: "chai_lover", sessionToken: TOKEN, expiresAt: "2099-01-01T00:00:00.000Z", ageAssurance: "declared" });
        case "GET /v1/catalog":
          return jsonResponse(CATALOG);
        case "GET /v1/me/profile":
          return saved ? jsonResponse(OWN_PROFILE) : jsonResponse({ error: "not_found" }, 404);
        case "PUT /v1/me/profile":
          saved = true;
          return jsonResponse(OWN_PROFILE);
        case "GET /v1/friendships":
          return jsonResponse({ items: [] });
        default:
          return jsonResponse({ error: "not_found" }, 404);
      }
    }) as unknown as typeof fetch;

    const view = await mount(<AppRoot origins={ORIGINS} store={store} fetchImpl={fetchImpl} />);
    await settle();
    await view.type("Choose a handle", "chai_lover");
    await view.toggle("I confirm that I am 18 or older");
    await view.toggle("I accept the terms of service");
    await view.click("Continue");
    await settle();

    expect(view.text()).toContain("Set up your profile");
    expect(await store.load(new Date())).toMatchObject({ accountId: ME });
    await view.click("en");
    await view.click("Save profile");
    await settle();

    expect(view.text()).not.toContain("Set up your profile");
    expect(view.has("Find friends")).toBe(true);
    expect(view.has("Settings")).toBe(true);
    expect(calls).toContain("PUT /v1/me/profile");
    await view.unmount();
  });

  it("leaves the setup screen even if a later profile read still says not_found", async () => {
    const api = makeApi({
      getMyProfile: jest.fn(async () => {
        throw new ApiError("not_found", 404);
      }),
      saveMyProfile: jest.fn(async (draft: object) => ({ ...draft, accountId: ME, handle: "abc" })),
    });
    const store = new SessionStore(memoryStorage(), () => INSTALL_ID);
    const view = await mount(<SignedInApp api={api} store={store} session={SESSION} wsOrigin={ORIGINS.ws} onSignOut={() => undefined} />);
    await settle();
    await view.click("en");
    await view.click("Save profile");
    await settle();
    expect(api.saveMyProfile).toHaveBeenCalledWith({ interests: [], languages: ["en"] });
    expect(view.text()).not.toContain("Set up your profile");
    expect(view.has("Find friends")).toBe(true);
    await view.unmount();
  });
});

describe("live updates at the app level (M8)", () => {
  it("an accepted friend request refreshes the friends list whichever screen is showing", async () => {
    const listFriends = jest.fn(async () => ({ items: [] }));
    const api = makeApi({ listFriends });
    const store = new SessionStore(memoryStorage(), () => INSTALL_ID);
    const view = await mount(<SignedInApp api={api} store={store} session={SESSION} wsOrigin={ORIGINS.ws} onSignOut={() => undefined} />);
    await settle();
    expect(listFriends).toHaveBeenCalledTimes(1);
    expect(FakeSocket.instances[0]!.url).toBe("wss://api.example.test/v1/events");
    expect(FakeSocket.instances[0]!.protocols).toEqual([TOKEN]);
    await view.click("Settings");
    FakeSocket.instances[0]!.emit({
      type: "friend.request.updated",
      request: {
        id: "freq_EEEEEEEEEEEEEEEEEEEEEE",
        from: ME,
        to: "acct_BBBBBBBBBBBBBBBBBBBBBB",
        introPromptId: "hi_connect",
        status: "accepted",
        createdAt: "2026-12-16T10:00:00.000Z",
        expiresAt: "2026-12-30T10:00:00.000Z",
      },
    });
    await settle();
    expect(listFriends).toHaveBeenCalledTimes(2);
    await view.unmount();
  });
});

describe("secure-storage failures (M10)", () => {
  it("offers a retry when the saved session cannot be read, and recovers", async () => {
    let failing = true;
    const storage: SecretStorage = {
      getItem: async () => {
        if (failing) throw new Error("keystore unavailable");
        return null;
      },
      setItem: async () => undefined,
      deleteItem: async () => undefined,
    };
    const view = await mount(<AppRoot origins={ORIGINS} store={new SessionStore(storage, () => INSTALL_ID)} fetchImpl={jest.fn()} />);
    await settle();
    expect(view.text()).toContain("couldn't read your saved sign-in");
    failing = false;
    await view.click("Try again");
    await settle();
    expect(view.text()).toContain("Welcome to Yaarian");
    await view.unmount();
  });

  it("signs out in memory even when the stored session cannot be erased, and says so", async () => {
    const session = JSON.stringify(SESSION);
    const storage: SecretStorage = {
      getItem: async (key) => (key === "yaarian.session" ? session : null),
      setItem: async () => undefined,
      deleteItem: async () => {
        throw new Error("keystore unavailable");
      },
    };
    const fetchImpl = (async (url: string) => {
      const path = new URL(url).pathname;
      if (path === "/v1/me/profile") return jsonResponse(OWN_PROFILE);
      if (path === "/v1/catalog") return jsonResponse(CATALOG);
      if (path === "/v1/friendships") return jsonResponse({ items: [] });
      if (path === "/v1/me/call-settings") return jsonResponse({ receiveCalls: true, quietHours: null });
      return jsonResponse({ error: "not_found" }, 404);
    }) as unknown as typeof fetch;
    const view = await mount(<AppRoot origins={ORIGINS} store={new SessionStore(storage, () => INSTALL_ID)} fetchImpl={fetchImpl} />);
    await settle();
    await view.click("Settings");
    await settle();
    await view.click("Sign out on this phone");
    await settle();
    expect(view.text()).toContain("Welcome to Yaarian");
    expect(view.text()).toContain("couldn't delete the saved sign-in");
    await view.unmount();
  });

  it("stays signed in for this run, with a notice, when the new session cannot be saved", async () => {
    const storage: SecretStorage = {
      getItem: async () => null,
      setItem: async (key) => {
        if (key === "yaarian.session") throw new Error("keystore unavailable");
      },
      deleteItem: async () => undefined,
    };
    const fetchImpl = (async (url: string, init: RequestInit) => {
      const key = `${init.method} ${new URL(url).pathname}`;
      if (key === "POST /v1/accounts") return jsonResponse({ accountId: ME, handle: "chai_lover", sessionToken: TOKEN, expiresAt: "2099-01-01T00:00:00.000Z", ageAssurance: "declared" });
      if (key === "GET /v1/me/profile") return jsonResponse(OWN_PROFILE);
      if (key === "GET /v1/friendships") return jsonResponse({ items: [] });
      if (key === "GET /v1/catalog") return jsonResponse(CATALOG);
      return jsonResponse({ error: "not_found" }, 404);
    }) as unknown as typeof fetch;
    const view = await mount(<AppRoot origins={ORIGINS} store={new SessionStore(storage, () => INSTALL_ID)} fetchImpl={fetchImpl} />);
    await settle();
    await view.type("Choose a handle", "chai_lover");
    await view.toggle("I confirm that I am 18 or older");
    await view.toggle("I accept the terms of service");
    await view.click("Continue");
    await settle();
    expect(view.has("Find friends")).toBe(true);
    expect(view.text()).toContain("couldn't save it");
    await view.unmount();
  });
});
