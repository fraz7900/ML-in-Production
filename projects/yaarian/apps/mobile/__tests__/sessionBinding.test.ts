import * as React from "react";

import { ApiClient } from "../src/api/client";
import { ProfileSetupScreen } from "../src/screens/ProfileSetupScreen";
import { AuthController } from "../src/session/authController";
import { SessionStore, type SecretStorage, type StoredSession } from "../src/session/sessionStore";
import { EMPTY_REGISTER_FORM } from "../src/viewmodel/register";
import { INSTALL_ID, ME, jsonResponse } from "../test-support/fixtures";

jest.mock("react", () => ({ ...jest.requireActual<typeof React>("react"), useState: jest.fn(), useRef: jest.fn(), useContext: jest.fn(), useEffect: jest.fn() }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const TOKEN_A = `yr1_${"a".repeat(43)}`;
const TOKEN_B = `yr1_${"b".repeat(43)}`;
const FORM = { ...EMPTY_REGISTER_FORM, handle: "chai_lover", declaredAdult: true, acceptedTerms: true };
const sessionFor = (sessionToken: string): StoredSession => ({
  sessionToken,
  accountId: ME,
  handle: "chai_lover",
  expiresAt: "2099-01-01T00:00:00.000Z",
});

function memoryStorage(): SecretStorage & { data: Map<string, string> } {
  const data = new Map<string, string>([["yaarian.installId", INSTALL_ID]]);
  return {
    data,
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => void data.set(key, value),
    deleteItem: async (key) => void data.delete(key),
  };
}

/** A controller signed in as the session with `first`, then (after `register` again) the one with `second`. */
async function controllerSignedInAs(...tokens: string[]) {
  const storage = memoryStorage();
  const queue = [...tokens];
  const register = jest.fn(async () => ({ ...sessionFor(queue.shift()!), ageAssurance: "declared" }) as never);
  const controller = new AuthController(new SessionStore(storage, () => INSTALL_ID), register);
  await controller.load();
  return { controller, storage };
}

describe("a 401 is bound to the session that made the request (auth finding)", () => {
  it("a late 401 for account A's token does not sign out account B", async () => {
    const { controller, storage } = await controllerSignedInAs(TOKEN_B);
    await controller.register(FORM); // account B is now the session
    await controller.sessionRejected(TOKEN_A);
    expect(controller.getView().state).toMatchObject({ kind: "signedIn", session: { sessionToken: TOKEN_B } });
    expect(controller.token()).toBe(TOKEN_B);
    expect(storage.data.has("yaarian.session")).toBe(true);
  });

  it("a 401 for the current token still signs out and clears storage", async () => {
    const { controller, storage } = await controllerSignedInAs(TOKEN_A);
    await controller.register(FORM);
    await controller.sessionRejected(TOKEN_A);
    expect(controller.getView().state.kind).toBe("signedOut");
    expect(storage.data.has("yaarian.session")).toBe(false);
  });

  it("end to end: A's slow request answers 401 after B signed in, and B keeps its session", async () => {
    const { controller } = await controllerSignedInAs(TOKEN_A, TOKEN_B);
    await controller.register(FORM); // A
    let release!: (response: Response) => void;
    const slow = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const client = new ApiClient({
      baseUrl: "https://api.yaarian.example",
      getToken: () => controller.token(),
      fetchImpl: jest.fn(() => slow) as unknown as typeof fetch,
      onUnauthorized: (rejected) => void controller.sessionRejected(rejected),
    });
    const pending = client.getCallSettings().catch((failure: unknown) => failure);
    await controller.signOut();
    await controller.register(FORM); // B
    release(jsonResponse({ error: "unauthorized" }, 401));
    await pending;
    await Promise.resolve();
    expect(controller.getView().state).toMatchObject({ kind: "signedIn", session: { sessionToken: TOKEN_B } });
  });

  it("the client reports the token the rejected request carried", async () => {
    const onUnauthorized = jest.fn();
    const client = new ApiClient({
      baseUrl: "https://api.yaarian.example",
      getToken: () => TOKEN_A,
      fetchImpl: jest.fn(async () => jsonResponse({ error: "unauthorized" }, 401)) as unknown as typeof fetch,
      onUnauthorized,
    });
    await expect(client.getCallSettings()).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledWith(TOKEN_A);
  });

  it("forSession pins requests to one token even after the app's current token changes", async () => {
    const holder = { token: TOKEN_A as string | null };
    const fetchImpl = jest.fn(async () => jsonResponse({ receiveCalls: true, quietHours: null }));
    const root = new ApiClient({ baseUrl: "https://api.yaarian.example", getToken: () => holder.token, fetchImpl: fetchImpl as unknown as typeof fetch });
    const pinned = root.forSession(TOKEN_A);
    holder.token = TOKEN_B;
    await pinned.getCallSettings();
    const headers = (fetchImpl.mock.calls[0] as unknown as [string, { headers: Record<string, string> }])[1].headers;
    expect(headers.Authorization).toBe(`Bearer ${TOKEN_A}`);
  });
});

/** Finds the first element in a React element tree whose props satisfy `match`. */
function findElement(node: unknown, match: (props: Record<string, unknown>) => boolean): React.ReactElement | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, match);
      if (found !== null) return found;
    }
    return null;
  }
  if (!React.isValidElement(node)) return null;
  const props = node.props as Record<string, unknown>;
  return match(props) ? node : findElement(props.children, match);
}

describe("sign-out is reachable from profile setup (auth finding)", () => {
  // Direct-call element-tree test (no renderer is declared): hooks are stubbed, the returned tree is inspected.
  it("offers a sign-out button wired to onSignOut", () => {
    jest.mocked(React.useState).mockImplementation(((initial: unknown) => [typeof initial === "function" ? (initial as () => unknown)() : initial, jest.fn()]) as never);
    jest.mocked(React.useRef).mockImplementation(((initial: unknown) => ({ current: initial })) as never);
    jest.mocked(React.useContext).mockReturnValue((() => false) as never);
    jest.mocked(React.useEffect).mockImplementation(() => undefined);
    {
      const onSignOut = jest.fn();
      const tree = ProfileSetupScreen({
        api: {} as ApiClient,
        catalog: { interests: ["cricket"], languages: ["ur"] },
        onSaved: jest.fn(),
        onSignOut,
      });
      const button = findElement(tree, (props) => props.label === "Sign out on this phone");
      expect(button).not.toBeNull();
      (button!.props as { onPress: () => void }).onPress();
      expect(onSignOut).toHaveBeenCalledTimes(1);
    }
  });
});
