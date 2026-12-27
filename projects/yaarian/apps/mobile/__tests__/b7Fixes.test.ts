/** T-055 b7: red-first reproductions for F-T-055-61, 62, 63, 65 and F-T-052-446. */
jest.mock("react", () => jest.requireActual("../../../node_modules/react"));
import { mount } from "../test-support/realApp/mount";
import * as React from "react";

import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { openerLine } from "../src/viewmodel/chat";
import { RequestsScreen } from "../src/screens/RequestsScreen";
import { EventBus } from "../src/events/bus";
import { SignedInApp } from "../src/SignedInApp";
import { FRIEND, FRIENDSHIP, ME, TOKEN, jsonResponse } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";

const OTHER = "acct_FFFFFFFFFFFFFFFFFFFFFF";
const CATALOG = { interests: ["music"], languages: ["en", "ur"] };
const FOX = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };

function world(init: { bio?: string } = {}) {
  let profile: Record<string, unknown> = { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"], ...(init.bio === undefined ? {} : { bio: init.bio }) };
  let failMyProfile: Response | Error | null = null;
  const saved: Record<string, unknown>[] = [];
  const profileChecks: { resolve: (r: Response) => void }[] = [];
  let holdOtherProfile = false;
  const fetchImpl = (async (url: string, req: RequestInit) => {
    const line = `${req.method ?? "GET"} ${url.slice("https://api.example.test".length).split("?")[0]}`;
    const body = req.body === undefined ? {} : (JSON.parse(req.body as string) as Record<string, unknown>);
    if (line === "GET /v1/catalog") return jsonResponse(CATALOG);
    if (line === "GET /v1/friendships") return jsonResponse({ items: [FOX] });
    if (line === "GET /v1/friend-requests") return jsonResponse({ items: [] });
    if (line === "GET /v1/discovery") {
      return jsonResponse({ items: [{ accountId: OTHER, handle: "quiet_owl", interests: ["music"], languages: ["en"] }], nextCursor: null });
    }
    if (line === `GET /v1/profiles/${OTHER}`) {
      if (holdOtherProfile) return await new Promise<Response>((res) => profileChecks.push({ resolve: res }));
      return jsonResponse({ accountId: OTHER, handle: "quiet_owl", interests: ["music"], languages: ["en"] });
    }
    if (line === "GET /v1/me/profile") {
      if (failMyProfile instanceof Error) throw failMyProfile;
      if (failMyProfile !== null) return failMyProfile;
      return jsonResponse(profile);
    }
    if (line === "PUT /v1/me/profile") {
      saved.push(body);
      const next: Record<string, unknown> = { ...profile, interests: body.interests, languages: body.languages };
      if ("bio" in body) {
        if (body.bio === null) delete next.bio;
        else next.bio = body.bio;
      }
      profile = next;
      return jsonResponse(profile);
    }
    throw new Error(`unexpected ${line}`);
  }) as unknown as typeof fetch;
  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: "wss://api.example.test", onSignOut: jest.fn() }));
  const press = async (label: string, match: (words: string, label: unknown) => boolean = (w, l) => (l ?? w) === label) => {
    const found = app.drawn().find(({ props, words }) => typeof props.onPress === "function" && match(words, props.label));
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
  const bioValue = () => app.drawn().find(({ props }) => (props.label ?? props.accessibilityLabel) === "About you")?.props.value;
  return {
    app,
    saved,
    profileChecks,
    setFailMyProfile: (v: Response | Error | null) => (failMyProfile = v),
    setHoldOtherProfile: (v: boolean) => (holdOtherProfile = v),
    press,
    type,
    bioValue,
  };
}

beforeAll(() => jest.useFakeTimers());
afterAll(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("61: another tab then 'Keep editing' keeps typed bio and toggled language", async () => {
  const w = world({ bio: "old words" });
  await w.app.pass(50);
  await w.press("Settings");
  await w.press("Edit your profile");
  await w.type("About you", "new words");
  await w.press("Urdu");
  await w.press("Friends");
  expect(w.app.text()).toContain("Your changes are not saved.");
  await w.press("Keep editing");
  expect(w.bioValue()).toBe("new words");
  const urChip = w.app.drawn().find(({ props, words }) => words === "Urdu" && props.accessibilityRole === "button");
  expect((urChip?.props.accessibilityState as { selected?: boolean } | undefined)?.selected).toBe(true);
  w.app.unmount();
});

it("62: failed profile read shows friendly sentence, never bare error code", async () => {
  const w = world();
  await w.app.pass(50);
  await w.press("Settings");
  w.setFailMyProfile(new ApiError("network", 0));
  await w.press("Edit your profile");
  expect(w.app.text()).not.toContain("network");
  expect(w.app.text()).toContain("Try again");
  w.setFailMyProfile(jsonResponse({ error: "internal" }, 500));
  await w.press("Try again");
  expect(w.app.text()).not.toContain("internal");
  expect(w.app.text()).toContain("Something went wrong");
  w.app.unmount();
});

it("63: tapping the Settings tab while editing asks before discarding changes", async () => {
  const w = world({ bio: "old words" });
  await w.app.pass(50);
  await w.press("Settings");
  await w.press("Edit your profile");
  await w.type("About you", "new words");
  await w.press("Settings");
  expect(w.app.text()).toContain("Your changes are not saved.");
  w.app.unmount();
});

it("65: changing bio and changing it back is not treated as changed", async () => {
  const w = world({ bio: "old words" });
  await w.app.pass(50);
  await w.press("Settings");
  await w.press("Edit your profile");
  await w.type("About you", "temp words");
  await w.type("About you", "old words");
  await w.press("Back");
  expect(w.app.text()).not.toContain("Your changes are not saved.");
  expect(w.app.text()).toContain("Edit your profile");
  w.app.unmount();
});

it("F-T-052-446: a stale 404 from an earlier profile visit does not close a reopened profile", async () => {
  const w = world();
  await w.app.pass(50);
  await w.press("Find friends");
  await w.press("Music");
  await w.press("Browse");
  w.setHoldOtherProfile(true);
  await w.press("quiet_owl", (text) => text.includes("quiet_owl"));
  expect(w.profileChecks).toHaveLength(1);
  await w.press("Back");
  w.setHoldOtherProfile(false);
  await w.press("quiet_owl", (text) => text.includes("quiet_owl"));
  expect(w.app.text()).toContain("quiet_owl");
  // Deliver the stale 404 from the FIRST visit: must not close or remove the reopened profile!
  w.profileChecks[0]!.resolve(jsonResponse({ error: "not_found" }, 404));
  await w.app.pass(50);
  expect(w.app.text()).toContain("Ask a question");
  expect(w.app.text()).not.toContain("no longer available");
  w.app.unmount();
});

it("64, 66, 68, and F-T-048-618: no stale leave prompt, Back on edit WaitScreen, third-party opener dropped, unread inbox not empty", async () => {
  // 68: opener by a third person returns null
  const third = { ...FOX, opener: { askedBy: OTHER, introPromptId: "ask_tea" } } as never;
  expect(openerLine(third, ME as never)).toBeNull();

  // 66: Back on Edit your profile WaitScreen, no Sign out on this phone
  const w = world({ bio: "old words" });
  await w.app.pass(50);
  await w.press("Settings");
  w.setFailMyProfile(new ApiError("network", 0));
  await w.press("Edit your profile");
  expect(w.app.text()).toContain("Back");
  expect(w.app.text()).not.toContain("Sign out on this phone");
  await w.press("Back");

  // 64: earlier form's pending tab does not reappear on next open
  w.setFailMyProfile(null);
  await w.press("Edit your profile");
  await w.type("About you", "new words");
  await w.press("Friends");
  await w.app.pass(1_000);
  await w.press("Leave");
  await w.press("Settings");
  await w.press("Edit your profile");
  expect(w.app.text()).not.toContain("Your changes are not saved.");
  w.app.unmount();

  // F-T-048-618: unread inbox during network loss never claims empty
  const reqApp = mount(
    React.createElement(RequestsScreen, {
      api: { listFriendRequests: async () => Promise.reject(new ApiError("network", 0)) } as unknown as ApiClient,
      me: ME as never,
      bus: new EventBus(),
      onFriendsChanged: jest.fn(),
      scope: undefined,
    }),
  );
  await reqApp.pass(50);
  expect(reqApp.text()).not.toContain("No requests waiting.");
  expect(reqApp.text()).not.toContain("No pending requests.");
  reqApp.unmount();
});
