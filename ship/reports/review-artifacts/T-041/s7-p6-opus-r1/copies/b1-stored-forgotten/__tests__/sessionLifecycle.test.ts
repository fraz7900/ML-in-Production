import * as React from "react";

import { SignedInApp } from "../src/SignedInApp";
import { SessionStore } from "../src/session/sessionStore";
import { INSTALL_ID } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { loaderOf, setLoaders } from "../test-support/uiHarness";
import { deferred, memoryStorage, sessionOf, tokenFor } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => (jest.requireActual("../test-support/uiHarness") as typeof import("../test-support/uiHarness")).nextLoader(),
  messageFor: () => "failed",
}));

const A = sessionOf("A");
const SESSION_KEY = "yaarian.session";
const storeOver = (storage = memoryStorage({ "yaarian.installId": INSTALL_ID })) => ({ storage, store: new SessionStore(storage, () => INSTALL_ID) });

describe("start-over deletes the stored session even when secure storage cannot be read (finding 5)", () => {
  it("clear(null) deletes the session key although every read fails", async () => {
    const { storage, store } = storeOver(memoryStorage({ [SESSION_KEY]: JSON.stringify(A) }));
    storage.getItem = async () => {
      throw new Error("keystore unreadable");
    };
    await store.clear(null);
    expect(storage.data.has(SESSION_KEY)).toBe(false);
  });
});

describe("no token reaches disk after sign-out (finding 6)", () => {
  it("a save still waiting in the queue when its session ends is dropped, not written and then deleted", async () => {
    const { storage, store } = storeOver();
    const gate = deferred();
    storage.gates.set(`get ${SESSION_KEY}`, gate.promise);
    const earlier = store.load(new Date()); // an earlier storage task holds the queue
    await new Promise((resolve) => setImmediate(resolve));
    const save = store.save(A);
    const cleared = store.clear(A);
    gate.resolve();
    await Promise.all([earlier, save, cleared]);
    expect(storage.log.filter((entry) => entry === `set ${SESSION_KEY}`)).toEqual([]);
    expect(storage.data.has(SESSION_KEY)).toBe(false);
  });

  it("a save that is newer than another pending save wins and the older one is skipped", async () => {
    const { storage, store } = storeOver();
    const gate = deferred();
    storage.gates.set(`get ${SESSION_KEY}`, gate.promise);
    const earlier = store.load(new Date());
    await new Promise((resolve) => setImmediate(resolve));
    const first = store.save(A);
    const second = store.save(sessionOf("B"));
    gate.resolve();
    await Promise.all([earlier, first, second]);
    expect(JSON.parse(storage.data.get(SESSION_KEY)!).sessionToken).toBe(tokenFor("B"));
  });
});

describe("a failed registration save is visible while the profile is being set up (finding 6)", () => {
  const NOTICE = "You're signed in, but this phone couldn't save it, so you may need to sign in again next time.";

  function banner(tree: unknown): boolean {
    const walk = (node: unknown): boolean => {
      if (Array.isArray(node)) return node.some(walk);
      if (!React.isValidElement(node)) return false;
      const props = node.props as Record<string, unknown>;
      return props.text === NOTICE || walk(props.children);
    };
    return walk(tree);
  }

  function render(profile: ReturnType<typeof loaderOf>, catalog: ReturnType<typeof loaderOf>) {
    setLoaders([loaderOf({ items: [] }), catalog, profile]);
    const api = { forSession: () => api };
    const props = { api, session: A, wsOrigin: "wss://api.yaarian.example", onSignOut: jest.fn(), notice: NOTICE };
    return mountShimmed(SignedInApp, props as unknown as Parameters<typeof SignedInApp>[0]).render();
  }

  it("shows the notice on the profile-setup screen", () => {
    expect(banner(render(loaderOf(null, "not_found"), loaderOf({ interests: ["cricket"], languages: ["ur"] })))).toBe(true);
  });

  it("shows the notice while the catalog for profile setup is still loading", () => {
    expect(banner(render(loaderOf(null, "not_found"), loaderOf(null)))).toBe(true);
  });

  it("shows the notice while the profile itself is loading", () => {
    expect(banner(render(loaderOf(null), loaderOf({ interests: [], languages: [] })))).toBe(true);
  });
});

describe("opening a chat keeps the storage warning visible (F-T-010-2)", () => {
  const NOTICE = "You're signed in, but this phone couldn't save it, so you may need to sign in again next time.";
  const find = (node: unknown, match: (props: Record<string, unknown>) => boolean): React.ReactElement | null => {
    if (Array.isArray(node)) return node.map((child) => find(child, match)).find((found) => found !== null) ?? null;
    if (!React.isValidElement(node)) return null;
    const props = node.props as Record<string, unknown>;
    return match(props) ? node : find(props.children, match);
  };

  it("shows the notice on the chat screen too", () => {
    setLoaders([loaderOf({ items: [] }), loaderOf({ interests: [], languages: [] }), loaderOf({ interests: [], languages: [] })]);
    const api = { forSession: () => api };
    const props = { api, session: A, wsOrigin: "wss://api.yaarian.example", onSignOut: jest.fn(), notice: NOTICE };
    const app = mountShimmed(SignedInApp, props as unknown as Parameters<typeof SignedInApp>[0]);
    const friends = find(app.render(), (p) => typeof p.onOpen === "function")!.props as { onOpen: (friendship: unknown) => void };
    friends.onOpen({ id: "fshp_CCCCCCCCCCCCCCCCCCCCCC", friend: "acct_BBBBBBBBBBBBBBBBBBBBBB", friendHandle: "chai_lover" });
    const chatTree = app.render();
    expect(find(chatTree, (p) => typeof p.onBlocked === "function")).not.toBeNull(); // the chat screen is showing
    expect(find(chatTree, (p) => p.text === NOTICE)).not.toBeNull();
  });
});
