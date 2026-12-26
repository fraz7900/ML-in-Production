/** T-055 b9: red-first tests for F-T-055-101..105 and F-T-054-72..74. */
jest.mock("react", () => jest.requireActual("../../../node_modules/react"));
import { mount } from "../test-support/realApp/mount";
import * as React from "react";
import { BackHandler, Keyboard, StyleSheet } from "react-native";

import { ApiClient } from "../src/api/client";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { ProfileSetupScreen } from "../src/screens/ProfileSetupScreen";
import { SignedInApp } from "../src/SignedInApp";
import { Button, Chip } from "../src/ui/kit";
import { UPDATE_LINE } from "../src/viewmodel/updateTexts";
import { FRIEND, FRIENDSHIP, ME, TOKEN, jsonResponse, makeRequest } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";

const OTHER = "acct_FFFFFFFFFFFFFFFFFFFFFF";
const CATALOG = { interests: ["music"], languages: ["en", "ur"] };
const FOX = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };

beforeAll(() => jest.useFakeTimers());
afterAll(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const press = async (app: ReturnType<typeof mount>, label: string) => {
  const found = app.drawn().find(({ props, words }) => typeof props.onPress === "function" && (props.label ?? words) === label);
  expect(found).toBeDefined();
  (found!.props.onPress as () => void)();
  await app.pass(50);
};
const type = async (app: ReturnType<typeof mount>, label: string, value: string) => {
  const field = app.drawn().find(({ props }) => (props.label ?? props.accessibilityLabel) === label && typeof props.onChangeText === "function");
  expect(field).toBeDefined();
  (field!.props.onChangeText as (v: string) => void)(value);
  await app.pass(50);
};

it("F-T-055-101 & 103: hardware back asks when dirty and dismisses keyboard; waits while saving", async () => {
  const backListeners: (() => boolean)[] = [];
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_e: string, fn: () => boolean) => {
    backListeners.push(fn);
    return {
      remove: () => {
        const idx = backListeners.indexOf(fn);
        if (idx >= 0) backListeners.splice(idx, 1);
      },
    };
  }) as never);
  const fireBack = () => backListeners.at(-1)?.() ?? false;
  const dismiss = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => undefined);
  const onBack = jest.fn();
  const app = mount(
    React.createElement(ProfileSetupScreen, {
      api: { saveMyProfile: () => new Promise<never>(() => undefined) } as unknown as ApiClient,
      catalog: CATALOG,
      initial: { accountId: ME, handle: "me_here", ...CATALOG, bio: "old" },
      onSaved: jest.fn(),
      onBack,
    }),
  );
  await app.pass(50);
  expect(backListeners.length).toBeGreaterThan(0);
  // Changed form: hardware back opens confirmation and dismisses keyboard.
  await type(app, "About you", "new");
  expect(fireBack()).toBe(true);
  await app.pass(50);
  expect(app.text()).toContain("Your changes are not saved.");
  expect(dismiss).toHaveBeenCalled();
  // Keep editing, then start saving: hardware back waits.
  await press(app, "Keep editing");
  await press(app, "Save profile");
  expect(fireBack()).toBe(true);
  await app.pass(50);
  expect(app.text()).not.toContain("Your changes are not saved.");
  expect(onBack).not.toHaveBeenCalled();
  app.unmount();
});

it("F-T-055-104: removing an unlisted chip clears the refusal sentence", async () => {
  const app = mount(
    React.createElement(ProfileSetupScreen, {
      api: { saveMyProfile: jest.fn() } as unknown as ApiClient,
      catalog: CATALOG,
      initial: { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en", "sd"] },
      onSaved: jest.fn(),
      onBack: jest.fn(),
    }),
  );
  await app.pass(50);
  await press(app, "Save profile");
  expect(app.text()).toContain("no longer available");
  await press(app, "sd");
  expect(app.text()).not.toContain("no longer available");
  app.unmount();
});

it("F-T-054-72, 73, 74: notice sits above list, chips disabled while sending, nothing offered after send", async () => {
  let resolveSend!: (r: unknown) => void;
  const sendFriendRequest = jest.fn(() => new Promise((res) => (resolveSend = res)));
  const own = { interests: ["music"], languages: ["en"] };
  const app = mount(
    React.createElement(ProfileScreen, {
      api: { sendFriendRequest, getProfile: async () => ({ accountId: OTHER, handle: "quiet_owl", ...CATALOG }) } as unknown as ApiClient,
      profile: { accountId: OTHER, handle: "quiet_owl", ...CATALOG },
      own,
      onBack: jest.fn(),
    }),
  );
  await app.pass(50);
  await press(app, "Ask a question");
  const teaBtn = app.drawn().find(({ props, words }) => typeof props.onPress === "function" && words.includes("Tea or coffee"));
  expect(teaBtn).toBeDefined();
  (teaBtn!.props.onPress as () => void)();
  await app.pass(50);
  await press(app, "Send this question");
  // F-T-054-74: chips disabled while sending.
  const chipWhileSending = app.drawn().find(({ props, words }) => props.accessibilityRole === "button" && words.includes("Tea or coffee"));
  expect((chipWhileSending?.props.accessibilityState as { disabled?: boolean } | undefined)?.disabled).toBe(true);
  // Finish send.
  resolveSend(makeRequest({ from: OTHER, introPromptId: "ask_tea" }));
  await app.pass(50);
  const text = app.text();
  expect(text).toContain("Friend request sent.");
  // F-T-054-73: after send, no hello/question send buttons remain offered.
  expect(text).not.toContain("Send friend request");
  expect(text).not.toContain("Ask a question");
  expect(text).not.toContain("Choose other words");
  app.unmount();

  // F-T-054-72: error notice appears BEFORE "Choose other words" / list.
  const failApp = mount(
    React.createElement(ProfileScreen, {
      api: { sendFriendRequest: async () => Promise.reject(new Error("boom")), getProfile: async () => ({ accountId: OTHER, handle: "quiet_owl", ...CATALOG }) } as unknown as ApiClient,
      profile: { accountId: OTHER, handle: "quiet_owl", ...CATALOG },
      own,
      onBack: jest.fn(),
    }),
  );
  await failApp.pass(50);
  await press(failApp, "Choose other words");
  await press(failApp, "Send friend request");
  const failText = failApp.text();
  expect(failText).toContain("Something went wrong");
  expect(failText.indexOf("Something went wrong")).toBeLessThan(failText.indexOf("Choose other words"));
  failApp.unmount();
});

it("F-T-055-102: update reminder is first inside chat branch too", async () => {
  const fetchImpl = (async (url: string, req: RequestInit) => {
    const line = `${req.method ?? "GET"} ${url.slice("https://api.example.test".length).split("?")[0]}`;
    if (line === "GET /v1/catalog") return jsonResponse(CATALOG);
    if (line === "GET /v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", ...CATALOG });
    if (line === "GET /v1/friendships") return jsonResponse({ items: [FOX] });
    if (line === "GET /v1/friend-requests") return jsonResponse({ items: [] });
    if (line.endsWith("/messages")) return jsonResponse({ items: [] });
    throw new Error(`unexpected ${line}`);
  }) as unknown as typeof fetch;
  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  const app = mount(
    React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: "wss://api.example.test", onSignOut: jest.fn(), update: "lifted" }),
  );
  await app.pass(50);
  await press(app, "calm_fox");
  const text = app.text();
  expect(text.indexOf(UPDATE_LINE)).toBeGreaterThanOrEqual(0);
  expect(text.indexOf(UPDATE_LINE)).toBeLessThan(text.indexOf("calm_fox"));
  app.unmount();
});

it("F-T-055-105: enabled plain button reserves same borderWidth; disabled chosen chip has visible edge", async () => {
  const app = mount(
    React.createElement(
      React.Fragment,
      null,
      React.createElement(Button, { label: "Plain", kind: "secondary", disabled: false, onPress: () => undefined }),
      React.createElement(Chip, { label: "English", selected: true, disabled: true, onPress: () => undefined }),
      React.createElement(Chip, { label: "Urdu", selected: false, disabled: true, onPress: () => undefined }),
    ),
  );
  await app.pass(50);
  const plainBtn = app.drawn().find(({ props, words }) => props.accessibilityRole === "button" && words === "Plain");
  const plainStyle = StyleSheet.flatten(plainBtn!.props.style as never) as { borderWidth?: number };
  expect(plainStyle.borderWidth).toBe(1);
  const enChip = app.drawn().find(({ props, words }) => props.accessibilityRole === "button" && words === "English");
  const urChip = app.drawn().find(({ props, words }) => props.accessibilityRole === "button" && words === "Urdu");
  const enStyle = StyleSheet.flatten(enChip!.props.style as never) as { borderColor?: string };
  const urStyle = StyleSheet.flatten(urChip!.props.style as never) as { borderColor?: string };
  expect(enStyle.borderColor).not.toBe(urStyle.borderColor);
  app.unmount();
});
