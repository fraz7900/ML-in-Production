/** T-054 L6: red-first tests for F-T-054-73, 106, 75 (remaining 3), F-T-055-191, and F-T-055-158 (tab). */
jest.mock("react", () => jest.requireActual("../../../node_modules/react"));
import { mount } from "../test-support/realApp/mount";
import * as React from "react";
import { BackHandler, StyleSheet, TextInput } from "react-native";

import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { ProfileSetupScreen } from "../src/screens/ProfileSetupScreen";
import { SignedInApp } from "../src/SignedInApp";
import { Field } from "../src/ui/kit";
import { DISCOVERY_LABELS } from "../src/viewmodel/labels";
import { FRIEND, FRIENDSHIP, ME, TOKEN, jsonResponse, makeRequest } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";

const OTHER = "acct_FFFFFFFFFFFFFFFFFFFFFF";
const CATALOG = { interests: ["music"], languages: ["en", "ur"] };
const FOX = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };
const OWL = { accountId: OTHER, handle: "quiet_owl", interests: ["music"], languages: ["en", "ur"] };
const SENT_TEXT = "You've sent a request. You'll be friends when they accept.";

beforeAll(() => jest.useFakeTimers());
afterAll(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const rawButton = (app: ReturnType<typeof mount>, label: string) =>
  app.drawn().find(({ props, words }) => typeof props.onPress === "function" && (props.label ?? words) === label);
const press = async (app: ReturnType<typeof mount>, label: string) => {
  const found = rawButton(app, label);
  expect(found).toBeDefined();
  (found!.props.onPress as () => void)();
  await app.pass(50);
};

it("F-T-054-73: outgoing pending request hides offers, ending restores them, and conflict after decline shows the neutral sentence", async () => {
  let status: "pending" | "declined" | null = "pending";
  const api = {
    getProfile: async () => OWL,
    listFriendRequests: async () => ({
      items: status === null ? [] : [makeRequest({ from: ME, to: OTHER, status })],
    }),
    sendFriendRequest: async () => {
      throw new ApiError("conflict", 409);
    },
  } as unknown as ApiClient;

  let setResync: ((n: number) => void) | undefined;
  const Host = () => {
    const [resyncs, set] = React.useState(0);
    setResync = set;
    return React.createElement(ProfileScreen, { api, profile: OWL, own: CATALOG, onBack: jest.fn(), resyncs });
  };
  const app = mount(React.createElement(Host));
  await app.pass(50);
  expect(app.text()).toContain(SENT_TEXT);
  expect(rawButton(app, "Send friend request")).toBeUndefined();
  expect(rawButton(app, "Ask a question")).toBeUndefined();

  // Request ended (declined) -> offers return after refresh.
  status = "declined";
  setResync?.(1);
  await app.pass(50);
  expect(app.text()).not.toContain(SENT_TEXT);
  expect(rawButton(app, "Send friend request")).toBeDefined();

  // Server answers conflict after decline -> shows the neutral sentence, never "Something went wrong".
  await press(app, "Send friend request");
  expect(app.text()).toContain("You're already connected, or a request is open. Look under Requests and Chats.");
  expect(app.text()).not.toContain("Something went wrong");
  expect(rawButton(app, "Send friend request")).toBeUndefined();
  app.unmount();
});

it("F-T-054-106: after a touch starts on Send and choice changes, first screen-reader activation sends", async () => {
  const sent: unknown[] = [];
  const api = {
    getProfile: async () => OWL,
    listFriendRequests: async () => ({ items: [] }),
    sendFriendRequest: async (body: unknown) => {
      sent.push(body);
      return makeRequest({ from: ME, to: OTHER });
    },
  } as unknown as ApiClient;

  const app = mount(React.createElement(ProfileScreen, { api, profile: OWL, own: CATALOG, onBack: jest.fn() }));
  await app.pass(50);
  (rawButton(app, "Send friend request")!.props.onPressIn as (() => void) | undefined)?.();
  await press(app, "Choose other words");
  await press(app, "We both speak English!");
  await press(app, "Send friend request");
  expect(sent).toHaveLength(1);
  app.unmount();
});

it("F-T-055-191: first profile set-up without onBack registers no BackHandler listener", async () => {
  const add = jest.spyOn(BackHandler, "addEventListener");
  const app = mount(React.createElement(ProfileSetupScreen, { api: {} as ApiClient, catalog: CATALOG, onSaved: jest.fn() }));
  await app.pass(50);
  expect(add).not.toHaveBeenCalled();
  app.unmount();
  add.mockRestore();
});

it("F-T-055-158: typing the first letter and tapping a tab in one batch asks before leaving", async () => {
  const fetchImpl = (async (url: string, req: RequestInit) => {
    const line = `${req.method ?? "GET"} ${url.slice("https://api.example.test".length).split("?")[0]}`;
    if (line === "GET /v1/catalog") return jsonResponse(CATALOG);
    if (line === "GET /v1/friendships") return jsonResponse({ items: [FOX] });
    if (line === "GET /v1/friend-requests") return jsonResponse({ items: [] });
    if (line === "GET /v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", ...CATALOG });
    throw new Error(`unexpected ${line}`);
  }) as unknown as typeof fetch;
  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: "wss://api.example.test", onSignOut: jest.fn() }));
  await app.pass(50);
  await press(app, "Settings");
  await press(app, "Edit your profile");
  const about = app.drawn().find(({ props }) => props.accessibilityLabel === "About you" && typeof props.onChangeText === "function")!;
  const friendsTab = rawButton(app, "Friends")!;
  // Same turn / batch: no await app.pass between typing and tapping the tab.
  (about.props.onChangeText as (v: string) => void)("A");
  (friendsTab.props.onPress as () => void)();
  await app.pass(50);
  expect(app.text()).toContain("Your changes are not saved.");
  app.unmount();
});

it("F-T-054-75: tab words stay normal size, Field reserves focus border, and Choose an intro heading shows", async () => {
  const fieldApp = mount(React.createElement(Field, { label: "About you", value: "" }));
  await fieldApp.pass(50);
  const input = fieldApp.drawn().find(({ type }) => type === TextInput)!;
  const idle = (StyleSheet.flatten(input.props.style as never) ?? {}) as { borderWidth?: number; paddingVertical?: number };
  (input.props.onFocus as ((e: unknown) => void) | undefined)?.({ target: 1 });
  await fieldApp.pass(50);
  const focused = (StyleSheet.flatten(fieldApp.drawn().find(({ type }) => type === TextInput)!.props.style as never) ?? {}) as {
    borderWidth?: number;
    paddingVertical?: number;
  };
  expect((focused.borderWidth ?? 0) + (focused.paddingVertical ?? 0)).toBe((idle.borderWidth ?? 0) + (idle.paddingVertical ?? 0));
  fieldApp.unmount();

  const api = { getProfile: async () => OWL, listFriendRequests: async () => ({ items: [] }) } as unknown as ApiClient;
  const profileApp = mount(React.createElement(ProfileScreen, { api, profile: OWL, own: CATALOG, onBack: jest.fn() }));
  await profileApp.pass(50);
  await press(profileApp, "Choose other words");
  expect(profileApp.text()).toContain(DISCOVERY_LABELS.chooseIntro);
  profileApp.unmount();

  const tabFetch = (async (url: string, req: RequestInit) => {
    const line = `${req.method ?? "GET"} ${url.slice("https://api.example.test".length).split("?")[0]}`;
    if (line === "GET /v1/catalog") return jsonResponse(CATALOG);
    if (line === "GET /v1/friendships") return jsonResponse({ items: [FOX] });
    if (line === "GET /v1/friend-requests") return jsonResponse({ items: [] });
    if (line === "GET /v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", ...CATALOG });
    throw new Error(`unexpected ${line}`);
  }) as unknown as typeof fetch;
  const tabApp = mount(
    React.createElement(SignedInApp, {
      api: new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl: tabFetch }),
      session: sessionOf("A", ME),
      wsOrigin: "wss://api.example.test",
      onSignOut: jest.fn(),
    }),
  );
  await tabApp.pass(50);
  const tabText = tabApp.drawn().filter(({ type, words }) => type === "Text" && words === "Friends").at(-1)!;
  const tabStyle = (StyleSheet.flatten(tabText.props.style as never) ?? {}) as { fontSize?: number };
  expect(tabStyle.fontSize).toBeLessThanOrEqual(16);
  tabApp.unmount();
});
