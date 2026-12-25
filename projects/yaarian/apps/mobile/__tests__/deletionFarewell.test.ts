/** T-052 E9b1: what the first screen says after a deletion, and that nothing of the old account lives on. */
import * as React from "react";
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { AppRoot } from "../App";
import { callRuntimeFor } from "../src/calls/callScope";
import { RegisterScreen, type RegisterScreenProps } from "../src/screens/RegisterScreen";
import { appOwnerFor } from "../src/session/appOwner";
import { SessionStore } from "../src/session/sessionStore";
import { SignedInApp } from "../src/SignedInApp";
import { Notice } from "../src/ui/kit";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { deletedText } from "../src/viewmodel/deletionTexts";
import { ringing } from "../test-support/callFakes";
import { FRIEND, INSTALL_ID, jsonResponse, makeCall } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
const socket = { open: 0, onEvent: (_event: unknown): void => undefined };
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: { onEvent: (event: unknown) => void }) => {
    socket.open += 1;
    socket.onEvent = options.onEvent;
    return () => void (socket.open -= 1);
  },
}));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => ({ data: null, loading: true, error: null, errorCode: null, reload: () => undefined, set: () => undefined }),
  messageFor: () => "failed",
}));

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const ERASE_BY = "2027-01-24T12:00:00.000Z";
const gone = deletedText(ERASE_BY);

let said: jest.SpyInstance;
beforeEach(() => {
  socket.open = 0;
  jest.spyOn(AppState, "addEventListener").mockImplementation(() => ({ remove: () => undefined }) as never);
  jest.replaceProperty(Platform, "OS", "ios");
  said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  said.mockClear();
});
afterEach(() => jest.restoreAllMocks());

/** The running app, signed in, with its signed-in screens mounted as React would mount them. */
async function phone() {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(sessionOf("A")) });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const sent: string[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice(ORIGINS.http.length);
    sent.push(`${init.method} ${path}`);
    if (path === "/v1/account") return jsonResponse({ eraseBy: ERASE_BY });
    if (path === "/v1/accounts") return jsonResponse({ error: "rate_limited" }, 429);
    if (path === "/v1/session/renew") return jsonResponse({ expiresAt: "2099-01-01T00:00:00.000Z" });
    return jsonResponse({ items: [] });
  }) as unknown as typeof fetch;
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const root = mountShimmed(AppRoot as unknown as (p: object) => React.ReactElement, { origins: ORIGINS, store, fetchImpl });
  root.render();
  owner.screenShown();
  await flush();
  const show = () => root.render();
  const signedIn = show() as React.ReactElement<Parameters<typeof SignedInApp>[0]>;
  expect(signedIn.type).toBe(SignedInApp);
  const app = mountShimmed(SignedInApp, signedIn.props);
  app.render();
  const remove = async () => {
    await owner.auth.deleteAccount();
    await owner.auth.settled();
    await flush();
  };
  /** The first screen as the app hands it its words. */
  const first = () => {
    const element = show() as React.ReactElement<RegisterScreenProps>;
    expect(element.type).toBe(RegisterScreen);
    return element.props;
  };
  return { ...owner, sent, show, app, remove, first };
}

const friendCall = () =>
  ringing(makeCall({ caller: FRIEND, callee: sessionOf("A").accountId, ringExpiresAt: new Date(Date.now() + 60_000).toISOString() }));
const callsOf = (t: Awaited<ReturnType<typeof phone>>) =>
  callRuntimeFor(t.scopes.current()!, { selfId: sessionOf("A").accountId, environment: null })!.controller;

describe("the sentence after a deletion", () => {
  const drawn = (props: RegisterScreenProps) => {
    const mount = mountShimmed(RegisterScreen, props);
    const line = (tree: React.ReactNode) => {
      const all: { text?: string | null; tone?: string }[] = [];
      const walk = (node: unknown): void => {
        if (Array.isArray(node)) return node.forEach(walk);
        if (!React.isValidElement(node)) return;
        const found = node.props as { children?: unknown; text?: string | null; tone?: string; live?: boolean };
        if (node.type === Notice && found.live === true) all.push(found);
        walk(found.children);
      };
      walk(tree);
      return all.at(-1)!; // the form's line for what went wrong, or went well
    };
    return { first: line(mount.render()), then: line(mount.render()), again: line(mount.render()) };
  };

  it("is good news: the ordinary style, after the screen for Android, and said once", async () => {
    const t = await phone();
    await t.remove();
    said.mockClear();
    const lines = drawn(t.first());
    expect(lines.first.text).toBeNull();
    expect([lines.then.text, lines.then.tone]).toEqual([gone, "info"]);
    expect(lines.again.text).toBe(gone);
    expect(said.mock.calls.map(([text]) => text)).toEqual([gone]);
  });

  it("an error that comes later is red again", async () => {
    const t = await phone();
    await t.remove();
    await t.auth.register({ handle: "other_one", declaredAdult: true, acceptedTerms: true });
    const props = t.first();
    expect(props.error).not.toBe(gone);
    expect(drawn(props).then.tone).toBe("error");
  });

  it("a sign-out after a deletion was not good news", async () => {
    const t = await phone();
    await t.auth.signOut();
    await flush();
    expect(t.first().goodNews).toBe(false);
  });
});

describe("after the 200 nothing of the old account lives on", () => {
  it("control: before it, the live connection is open and a friend's call rings", async () => {
    const t = await phone();
    const calls = callsOf(t);
    expect(socket.open).toBe(1);
    socket.onEvent(friendCall());
    await flush();
    expect(calls.snapshot().phase).toBe("incomingRinging");
  });

  it("the live connection closes; a late event rings nothing, says nothing and asks nothing", async () => {
    const t = await phone();
    const calls = callsOf(t);
    const scope = t.scopes.current()!;
    await t.remove();
    // The app no longer draws the signed-in screens, so React takes them down.
    expect(t.first().error).toBe(gone);
    t.app.unmount();
    expect(socket.open).toBe(0);
    const before = t.sent.length;
    said.mockClear();
    socket.onEvent(friendCall());
    await flush();
    expect([calls.snapshot().phase === "incomingRinging", t.sent.length - before, said.mock.calls.length]).toEqual([false, 0, 0]);
    expect([scope.state, safetyOutboxFor(scope), t.scopes.current()]).toEqual(["closed", null, null]);
  });
});
