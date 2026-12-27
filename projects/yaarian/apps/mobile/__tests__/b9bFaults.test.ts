/** T-055 b9b: tests for F-T-054-75, F-T-055-116, 117, 118, 160, and red-first F-T-055-156. */
jest.mock("react", () => jest.requireActual("../../../node_modules/react"));
import { mount } from "../test-support/realApp/mount";
import * as React from "react";
import { StyleSheet } from "react-native";

import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { DiscoveryScreen } from "../src/screens/DiscoveryScreen";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { ProfileSetupScreen } from "../src/screens/ProfileSetupScreen";
import { SignedInApp } from "../src/SignedInApp";
import { radius, space } from "../src/ui/theme";
import { questionChoices } from "../src/viewmodel/discovery";
import { FRIEND, FRIENDSHIP, ME, TOKEN, jsonResponse, makeRequest } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";

const OTHER = "acct_FFFFFFFFFFFFFFFFFFFFFF";
const CATALOG = { interests: ["music"], languages: ["en", "ur"] };
const FOX = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };
const OWL = { accountId: OTHER, handle: "quiet_owl", interests: ["music"], languages: ["en"], bio: "Tea lover" };

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const pressOf = (app: ReturnType<typeof mount>) => async (label: string) => {
  const found = app.drawn().find(({ props, words }) => typeof props.onPress === "function" && (props.label ?? words) === label);
  expect(found).toBeDefined();
  (found!.props.onPress as () => void)();
  await app.pass(50);
};

const typeOf = (app: ReturnType<typeof mount>) => async (label: string, value: string) => {
  const field = app.drawn().find(({ props }) => (props.label ?? props.accessibilityLabel) === label && typeof props.onChangeText === "function");
  expect(field).toBeDefined();
  (field!.props.onChangeText as (v: string) => void)(value);
  await app.pass(50);
};

const buttonOf = (app: ReturnType<typeof mount>, label: string) =>
  app.drawn().find(({ type, props, words }) => type === "View" && props.accessibilityRole === "button" && words === label);

const profileApi = (sent: unknown[], getProfile: () => Promise<unknown> = async () => OWL) =>
  ({
    getProfile,
    sendFriendRequest: async (body: unknown) => {
      sent.push(body);
      return makeRequest({ from: OTHER });
    },
  }) as unknown as ApiClient;

it("F-T-054-75 (33): question preview stands above Send this question", async () => {
  const q = questionChoices()[0]!;
  const app = mount(React.createElement(ProfileScreen, { api: profileApi([]), profile: OWL, own: CATALOG, onBack: jest.fn() }));
  await app.pass(50);
  const press = pressOf(app);
  await press("Ask a question");
  await press(q.label);
  const text = app.text();
  expect(text.indexOf(q.label)).toBeGreaterThanOrEqual(0);
  expect(text.indexOf(q.label)).toBeLessThan(text.indexOf("Send this question"));
  expect(text).not.toContain("Send friend request");
  app.unmount();
});

it("F-T-054-75 (35): drawn Discovery result puts tile padding and radius on the tappable Pressable", async () => {
  const api = { discover: async () => ({ items: [OWL], nextCursor: null }) } as unknown as ApiClient;
  const app = mount(React.createElement(DiscoveryScreen, { api, catalog: CATALOG, own: { accountId: ME, handle: "me_here", ...CATALOG } }));
  await app.pass(50);
  await pressOf(app)("Music");
  await pressOf(app)("Browse");
  const card = app.drawn().find(({ type, props, words }) => type === "View" && props.accessibilityRole === "button" && words.includes("quiet_owl"));
  expect(card).toBeDefined();
  const flat = (StyleSheet.flatten(card!.props.style as never) ?? {}) as { borderRadius?: number; padding?: number };
  expect(flat).toMatchObject({ borderRadius: radius.tile, padding: space.medium });
  app.unmount();
});

it("F-T-055-116: Leave from Edit your profile lands on the asked tab, and Back during save never calls onBack", async () => {
  const fetchImpl = (async (url: string, req: RequestInit) => {
    const line = `${req.method ?? "GET"} ${url.slice("https://api.example.test".length).split("?")[0]}`;
    if (line === "GET /v1/catalog") return jsonResponse(CATALOG);
    if (line === "GET /v1/friendships") return jsonResponse({ items: [FOX] });
    if (line === "GET /v1/friend-requests") return jsonResponse({ items: [] });
    if (line === "GET /v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", ...CATALOG, bio: "Keep" });
    throw new Error(`unexpected ${line}`);
  }) as unknown as typeof fetch;
  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: "wss://api.example.test", onSignOut: jest.fn() }));
  await app.pass(50);
  const press = pressOf(app);
  await press("Settings");
  await press("Edit your profile");
  await typeOf(app)("About you", "changed");
  await press("Friends");
  expect(app.text()).toContain("Your changes are not saved.");
  await app.pass(1_000);
  await press("Leave");
  expect(app.text()).toContain("calm_fox");
  expect((buttonOf(app, "Friends")?.props.accessibilityState as { selected?: boolean } | undefined)?.selected).toBe(true);
  expect((buttonOf(app, "Settings")?.props.accessibilityState as { selected?: boolean } | undefined)?.selected).toBe(false);
  app.unmount();

  const onBack = jest.fn();
  const setup = mount(
    React.createElement(ProfileSetupScreen, {
      api: { saveMyProfile: () => new Promise<never>(() => undefined) } as unknown as ApiClient,
      catalog: CATALOG,
      initial: { accountId: ME, handle: "me_here", ...CATALOG, bio: "Keep" },
      onSaved: jest.fn(),
      onBack,
    }),
  );
  await setup.pass(50);
  await pressOf(setup)("Save profile");
  await pressOf(setup)("Back");
  expect(onBack).not.toHaveBeenCalled();
  setup.unmount();
});

it("F-T-055-117: About you accepts input at set-up and report reasons work when only the report is left", async () => {
  const setup = mount(React.createElement(ProfileSetupScreen, { api: {} as ApiClient, catalog: CATALOG, onSaved: jest.fn() }));
  await setup.pass(50);
  await typeOf(setup)("About you", "Hello world");
  const about = setup.drawn().find(({ props }) => props.accessibilityLabel === "About you" && typeof props.onChangeText === "function");
  expect(about?.props.value).toBe("Hello world");
  setup.unmount();

  let fail: ((err: unknown) => void) | undefined;
  const app = mount(
    React.createElement(ProfileScreen, {
      api: profileApi([], () => new Promise((_, reject) => (fail = reject))),
      profile: OWL,
      own: CATALOG,
      onBack: jest.fn(),
    }),
  );
  await app.pass(50);
  const press = pressOf(app);
  await press("Report");
  fail?.(new ApiError("not_found", 404));
  await app.pass(50);
  expect(app.text()).toContain("Report");
  await press("Harassment");
  const chip = app.drawn().find(({ props, words }) => props.accessibilityRole === "button" && words === "Harassment" && props.accessibilityState !== undefined);
  expect((chip?.props.accessibilityState as { selected?: boolean } | undefined)?.selected).toBe(true);
  app.unmount();
});

it("F-T-055-118: expanded state flips on Choose other words and Ask a question", async () => {
  const app = mount(React.createElement(ProfileScreen, { api: profileApi([]), profile: OWL, own: CATALOG, onBack: jest.fn() }));
  await app.pass(50);
  const press = pressOf(app);
  const expandedOf = (label: string) => (buttonOf(app, label)?.props.accessibilityState as { expanded?: boolean } | undefined)?.expanded;
  expect(expandedOf("Choose other words")).toBe(false);
  await press("Choose other words");
  expect(expandedOf("Choose other words")).toBe(true);
  await press("Choose other words");
  expect(expandedOf("Choose other words")).toBe(false);

  expect(expandedOf("Ask a question")).toBe(false);
  await press("Ask a question");
  expect(expandedOf("Ask a question")).toBe(true);
  await press("Ask a question");
  expect(expandedOf("Ask a question")).toBe(false);
  app.unmount();
});

it("F-T-055-160: every one of the ten questions sends its own introPromptId, and Ask a question closes the list", async () => {
  const all = questionChoices();
  expect(all).toHaveLength(10);
  for (const q of all) {
    const sent: unknown[] = [];
    const app = mount(React.createElement(ProfileScreen, { api: profileApi(sent), profile: OWL, own: CATALOG, onBack: jest.fn() }));
    await app.pass(50);
    const press = pressOf(app);
    await press("Ask a question");
    await press(q.label);
    await press("Send this question");
    expect(sent).toEqual([{ to: OTHER, ...q.selection }]);
    app.unmount();
  }
  const app = mount(React.createElement(ProfileScreen, { api: profileApi([]), profile: OWL, own: CATALOG, onBack: jest.fn() }));
  await app.pass(50);
  await pressOf(app)("Ask a question");
  expect(app.text()).toContain("Send this question");
  await pressOf(app)("Ask a question");
  expect(app.text()).toContain("Send friend request");
  expect(app.text()).not.toContain("Send this question");
  app.unmount();
});

it("F-T-055-156: a successful profile refresh without a bio clears the old bio", async () => {
  const withoutBio = { accountId: OTHER, handle: "quiet_owl", interests: ["music"], languages: ["en"] };
  const app = mount(React.createElement(ProfileScreen, { api: profileApi([], async () => withoutBio), profile: OWL, own: CATALOG, onBack: jest.fn() }));
  await app.pass(50);
  expect(app.text()).not.toContain("Tea lover");
  expect(app.text()).not.toContain("In their own words");
  app.unmount();
});
