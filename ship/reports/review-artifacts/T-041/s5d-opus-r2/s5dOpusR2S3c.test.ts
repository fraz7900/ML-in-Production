/** T-041 S5d, Opus review round 2: the REAL AppRoot above SignedInApp. Sign-out, a 401 and another account; a rebuilt AppRoot. */
import * as React from "react";
import { createRoot } from "test-renderer";

import { AppRoot } from "../App";
import { SessionStore } from "../src/session/sessionStore";
import { FRIEND, FRIENDSHIP, callEvent, ringing } from "../test-support/callFakes";
import { makeCall } from "../test-support/fixtures";
import { accountFor, memoryStorage, sessionOf, tokenFor } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: () => "00000000-0000-4000-8000-000000000000" }));
jest.mock("expo-secure-store", () => ({}));
const socket: { onEvent: ((event: unknown) => void) | null } = { onEvent: null };
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: { onEvent: (event: unknown) => void }) => {
    socket.onEvent = options.onEvent;
    return () => undefined;
  },
}));
const mockForm: { onSubmit: ((form: unknown) => void) | null } = { onSubmit: null };
jest.mock("../src/screens/RegisterScreen", () => ({
  RegisterScreen: (props: { onSubmit: (form: unknown) => void }) => {
    mockForm.onSubmit = props.onSubmit;
    return null;
  },
}));
const mockServer: { friends: Record<string, unknown[]>; reject: ((token: string) => void) | null; registered: unknown } = { friends: {}, reject: null, registered: null };
jest.mock("../src/api/client", () => ({
  ApiClient: class {
    register = async () => mockServer.registered;
    forSession = (token: string, options?: { onUnauthorized: (token: string) => void }) => {
      if (options !== undefined) mockServer.reject = options.onUnauthorized;
      const api = {
        listFriends: async () => ({ items: mockServer.friends[token] ?? [] }),
        getCatalog: async () => ({ interests: [], languages: [] }),
        getMyProfile: async () => ({ handle: "me", interests: [], languages: [] }),
        renewSession: () => new Promise(() => undefined),
        deleteSession: async () => undefined,
        forSession: () => api,
      };
      return api;
    };
  },
}));

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

type Node = { props: Record<string, never>; children: (Node | string)[] };
const sam = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "sam", createdAt: "2026-12-01T00:00:00.000Z" };
const ringFor = (callee: string, id?: string) =>
  ringing(makeCall({ ...(id === undefined ? {} : { id }), caller: FRIEND, callee, createdAt: new Date().toISOString(), ringExpiresAt: new Date(Date.now() + 60_000).toISOString() } as never) as never);

async function mountRoot() {
  mockServer.friends = { [tokenFor("A")]: [sam], [tokenFor("B")]: [] };
  mockServer.registered = sessionOf("B");
  const store = new SessionStore(memoryStorage({ "yaarian.session": JSON.stringify(sessionOf("A")), "yaarian.storage.deviceOnly": "1" }));
  const root = createRoot();
  const act = async (run: () => void) =>
    React.act(async () => {
      run();
      for (let i = 0; i < 60; i += 1) await Promise.resolve();
    });
  const origins = { http: "https://x.example.test", ws: "wss://x.example.test" };
  const show = () => act(() => root.render(React.createElement(AppRoot, { origins, store, environment: "test" } as never)));
  const takeDown = () => act(() => root.render(React.createElement(React.Fragment)));
  await show();
  const all = () => root.container.queryAll(() => true) as never as Node[];
  const textOf = (node: Node | string): string => (typeof node === "string" ? node : node.children.map(textOf).join(""));
  const title = () => {
    const shown = all().find((node) => node.props.accessibilityViewIsModal === true);
    return shown === undefined ? null : textOf(shown.children[0]!);
  };
  const press = (label: string) => {
    const found = all().find((node) => typeof node.props.onClick === "function" && textOf(node) === label);
    if (found === undefined) throw new Error(`no control "${label}" in: ${textOf({ props: {}, children: all().slice(0, 1) } as never)}`);
    return act(() => (found.props.onClick as (event: unknown) => void)({ persist: () => undefined, nativeEvent: {}, stopPropagation: () => undefined }));
  };
  const event = (value: unknown) => act(() => socket.onEvent!(value));
  return { act, show, takeDown, title, press, event };
}

// Only in the combination of T-033 S3c (0b0bbcef) with this slice: AppRoot is taken down and shown again during a call.
test.each([
  ["control: sam hangs up", false],
  ["sam blocks", true],
])("AppRoot is built anew while the call screen is shown, %s: still sam", async (_name, blocked) => {
  const t = await mountRoot();
  await t.event(ringFor(accountFor("A")));
  expect(t.title()).toBe("sam");
  if (blocked) mockServer.friends = { [tokenFor("A")]: [] };
  await t.event(callEvent("call.cancelled"));
  expect(t.title()).toBe("sam");
  await t.takeDown();
  await t.show();
  expect(t.title()).toBe("sam");
});
