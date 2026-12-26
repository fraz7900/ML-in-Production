/** T-055 b8: F-T-055-69, 76, disabled chip contrast, F-T-054-59, F-T-054-51, and b7 fault coverage. */
jest.mock("react", () => jest.requireActual("../../../node_modules/react"));
import { mount } from "../test-support/realApp/mount";
import * as React from "react";
import { StyleSheet } from "react-native";

import { ApiClient } from "../src/api/client";
import { parseServerFrame } from "../src/events/serverEvents";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { ProfileSetupScreen } from "../src/screens/ProfileSetupScreen";
import { SignedInApp } from "../src/SignedInApp";
import { Button, Chip } from "../src/ui/kit";
import { helloChoices } from "../src/viewmodel/discovery";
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

function makeApp(profileData: Record<string, unknown>, freshProfile?: Record<string, unknown>) {
  let reads = 0;
  const fetchImpl = (async (url: string, req: RequestInit) => {
    const line = `${req.method ?? "GET"} ${url.slice("https://api.example.test".length).split("?")[0]}`;
    if (line === "GET /v1/catalog") return jsonResponse(CATALOG);
    if (line === "GET /v1/friendships") return jsonResponse({ items: [FOX] });
    if (line === "GET /v1/friend-requests") return jsonResponse({ items: [] });
    if (line === "GET /v1/me/profile") {
      reads += 1;
      return jsonResponse(reads >= 2 && freshProfile !== undefined ? freshProfile : profileData);
    }
    throw new Error(`unexpected ${line}`);
  }) as unknown as typeof fetch;
  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: "wss://api.example.test", onSignOut: jest.fn() }));
  const press = async (label: string) => {
    const found = app.drawn().find(({ props, words }) => typeof props.onPress === "function" && (props.label ?? words) === label);
    expect(found).toBeDefined();
    (found!.props.onPress as () => void)();
    await app.pass(50);
  };
  const type = async (label: string, value: string) => {
    const field = app.drawn().find(({ props }) => (props.label ?? props.accessibilityLabel) === label && typeof props.onChangeText === "function");
    expect(field).toBeDefined();
    (field!.props.onChangeText as (v: string) => void)(value);
    await app.pass(50);
  };
  return { app, press, type };
}

it("69: edit reads fresh profile, Back asks and Leave leaves, unlisted value is shown and Save refuses visibly", async () => {
  const { app, press, type } = makeApp(
    { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"], bio: "stale" },
    { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en", "sd"], bio: "fresh" },
  );
  await app.pass(50);
  await press("Settings");
  await press("Edit your profile");
  // Fresh reading (not stale) and unlisted language "sd" shown as removable chip.
  expect(app.drawn().find(({ props }) => (props.label ?? props.accessibilityLabel) === "About you")?.props.value).toBe("fresh");
  expect(app.text()).toContain("sd");
  // Save with unlisted value shows error instead of silent return.
  await press("Save profile");
  expect(app.text()).toContain("no longer available");
  // Back asks before discarding changes, and Leave leaves Edit your profile.
  await type("About you", "changed");
  await press("Back");
  expect(app.text()).toContain("Your changes are not saved.");
  await app.pass(1_000);
  await press("Leave");
  expect(app.text()).not.toContain("About you");
  app.unmount();
});

it("69: tolerates unknown introPromptId on friend.request.received event", () => {
  const frame = {
    v: 1,
    eventId: "evt_AAAAAAAAAAAAAAAAAAAAAA",
    type: "friend.request.received",
    occurredAt: "2026-12-25T10:00:00.000Z",
    request: { ...makeRequest({ from: OTHER }), introPromptId: "ask_dream" },
  };
  const parsed = parseServerFrame(JSON.stringify(frame));
  expect(parsed.kind).toBe("event");
});

it("76 & 22: ProfileScreen shows 'In their own words' before bio and sends chosen other words", async () => {
  const sendFriendRequest = jest.fn(async () => makeRequest({ from: OTHER }));
  const own = { interests: ["music"], languages: ["en", "ur"] };
  const app = mount(
    React.createElement(ProfileScreen, {
      api: { sendFriendRequest, getProfile: async () => ({ accountId: OTHER, handle: "quiet_owl", ...CATALOG, bio: "Tea lover" }) } as unknown as ApiClient,
      profile: { accountId: OTHER, handle: "quiet_owl", ...CATALOG, bio: "Tea lover" },
      own,
      onBack: jest.fn(),
    }),
  );
  await app.pass(50);
  const text = app.text();
  expect(text.indexOf("In their own words")).toBeGreaterThanOrEqual(0);
  expect(text.indexOf("In their own words")).toBeLessThan(text.indexOf("Tea lover"));
  const press = async (label: string) => {
    const found = app.drawn().find(({ props, words }) => typeof props.onPress === "function" && (props.label ?? words) === label);
    expect(found).toBeDefined();
    (found!.props.onPress as () => void)();
    await app.pass(50);
  };
  const chosen = helloChoices(own, false).find((c) => c.selection.introLanguage === "ur")!;
  await press("Choose other words");
  await press(chosen.label);
  await press("Send friend request");
  expect(sendFriendRequest).toHaveBeenCalledWith({ to: OTHER, ...chosen.selection });
  app.unmount();
});

it("disabled selected Chip uses disabledText and disabled plain Button has a dashed border (F-T-054-59)", async () => {
  const app = mount(
    React.createElement(
      React.Fragment,
      null,
      React.createElement(Chip, { label: "English", selected: true, disabled: true, onPress: () => undefined }),
      React.createElement(Button, { label: "Keep", kind: "secondary", disabled: true, onPress: () => undefined }),
    ),
  );
  await app.pass(50);
  const texts = app.drawn().filter(({ type, words }) => type === "Text" && words === "English");
  const chipStyle = StyleSheet.flatten(texts[0]!.props.style as never) as { color?: string };
  expect(chipStyle.color).not.toBe("#1D1B1A");
  const buttons = app.drawn().filter(({ props }) => (props.accessibilityState as { disabled?: boolean } | undefined)?.disabled === true && props.accessibilityRole === "button");
  const plainStyle = StyleSheet.flatten(buttons.at(-1)!.props.style as never) as { borderStyle?: string };
  expect(plainStyle.borderStyle).toBe("dashed");
  app.unmount();
});

it("F-T-054-51: lifted update reminder is in flow, not position absolute", async () => {
  const api = {
    forSession: () => api,
    getCatalog: async () => CATALOG,
    getMyProfile: async () => ({ accountId: ME, handle: "me_here", ...CATALOG }),
    listFriends: async () => ({ items: [FOX] }),
    listFriendRequests: async () => ({ items: [] }),
  } as unknown as ApiClient;
  const app = mount(
    React.createElement(SignedInApp, {
      api,
      session: sessionOf("A", ME),
      wsOrigin: "wss://api.example.test",
      onSignOut: jest.fn(),
      update: "lifted",
    }),
  );
  await app.pass(50);
  const reminder = app.drawn().find(({ type, words }) => type === "View" && words === UPDATE_LINE);
  expect(reminder).toBeDefined();
  const pos = StyleSheet.flatten(reminder!.props.style as never) as { position?: string } | undefined;
  expect(pos?.position).not.toBe("absolute");
  app.unmount();
});

it("ProfileSetupScreen does not allow leaving on Back during save (67)", async () => {
  const hold = new Promise<never>(() => undefined);
  const app = mount(
    React.createElement(ProfileSetupScreen, {
      api: { saveMyProfile: () => hold } as unknown as ApiClient,
      catalog: CATALOG,
      initial: { accountId: ME, handle: "me_here", ...CATALOG, bio: "Keep" },
      onSaved: jest.fn(),
      onBack: jest.fn(),
    }),
  );
  await app.pass(50);
  const press = async (label: string) => {
    const found = app.drawn().find(({ props, words }) => typeof props.onPress === "function" && (props.label ?? words) === label);
    expect(found).toBeDefined();
    (found!.props.onPress as () => void)();
    await app.pass(50);
  };
  await press("Save profile");
  await press("Back");
  expect(app.text()).toContain("Edit your profile");
  app.unmount();
});
