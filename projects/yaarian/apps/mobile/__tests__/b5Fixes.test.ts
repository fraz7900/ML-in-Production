/** T-055 b5: reproductions for F-T-055-16, 17, 18, 31 (a, b), 32. */
jest.mock("react", () => jest.requireActual("../../../node_modules/react"));
import { mount } from "../test-support/realApp/mount";
import * as React from "react";
import { bioProblem } from "@yaarian/shared";

import { ApiClient } from "../src/api/client";
import { SignedInApp } from "../src/SignedInApp";
import { FRIEND, FRIENDSHIP, ME, TOKEN, jsonResponse, makeRequest } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";

const A = "acct_FFFFFFFFFFFFFFFFFFFFFF";
const B = "acct_HHHHHHHHHHHHHHHHHHHHHH";
const CATALOG = { interests: ["music"], languages: ["en", "ur"] };
const friendship = (id: string, friend: string, friendHandle: string, opener?: { askedBy: string; introPromptId: string }) => ({
  id,
  friend,
  friendHandle,
  since: "2026-12-25T10:00:00.000Z",
  ...(opener === undefined ? {} : { opener }),
});
const FOX = friendship(FRIENDSHIP, FRIEND, "calm_fox");
const WITH_A = friendship("fshp_YYYYYYYYYYYYYYYYYYYYYY", A, "quiet_owl", { askedBy: A, introPromptId: "ask_tea" });
const WITH_B = friendship("fshp_ZZZZZZZZZZZZZZZZZZZZZZ", B, "slow_hare", { askedBy: B, introPromptId: "ask_song" });

function world(init: { profile?: Record<string, unknown>; friends?: Record<string, unknown>[]; requests?: Record<string, unknown>[] } = {}) {
  let profile: Record<string, unknown> = { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"], bio: "first words", ...init.profile };
  let friends: Record<string, unknown>[] = init.friends ? [...init.friends] : [FOX];
  const requests: Record<string, unknown>[] = init.requests
    ? [...init.requests]
    : [
        makeRequest({ id: "freq_AAAAAAAAAAAAAAAAAAAAAA", from: A, introPromptId: "ask_tea" }),
        makeRequest({ id: "freq_BBBBBBBBBBBBBBBBBBBBBB", from: B, introPromptId: "ask_song", createdAt: "2026-12-15T10:00:00.000Z" }),
      ];
  const held: { line: string; body: Record<string, unknown>; give: (body: unknown, status?: number) => void }[] = [];
  const hold = new Set<string>();
  const saved: Record<string, unknown>[] = [];
  const fetchImpl = (async (url: string, req: RequestInit) => {
    const line = `${req.method ?? "GET"} ${url.slice("https://api.example.test".length).split("?")[0]}`;
    const body = req.body === undefined ? {} : (JSON.parse(req.body as string) as Record<string, unknown>);
    if ([...hold].some((p) => line.startsWith(p))) {
      return await new Promise<Response>((give) => held.push({ line, body, give: (ans, status = 200) => give(jsonResponse(ans, status)) }));
    }
    if (line === "GET /v1/catalog") return jsonResponse(CATALOG);
    if (line === "GET /v1/me/profile") return jsonResponse(profile);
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
    if (line === "GET /v1/friend-requests") return jsonResponse({ items: requests });
    if (line === "GET /v1/friendships") return jsonResponse({ items: friends });
    if (line.endsWith("/actions")) {
      const idx = requests.findIndex((r) => r.id === body.requestId);
      const updated: Record<string, unknown> = { ...requests[idx]!, status: body.action === "accept" ? "accepted" : "declined" };
      requests[idx] = updated;
      if (body.action === "accept") friends = [...friends, updated.from === A ? WITH_A : WITH_B];
      return jsonResponse(updated);
    }
    if (line.endsWith("/messages")) return jsonResponse({ items: [] });
    throw new Error(`no answer for ${line}`);
  }) as unknown as typeof fetch;
  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: "wss://api.example.test", onSignOut: jest.fn() }));
  const press = async (label: string, nth = 0) => {
    const all = app.drawn().filter(({ props, words }) => typeof props.onPress === "function" && (props.label ?? words) === label);
    expect(all[nth]).toBeDefined();
    (all[nth]!.props.onPress as () => void)();
    await app.pass(50);
  };
  const type = async (label: string, value: string) => {
    const field = app.drawn().find(({ props }) => (props.label ?? props.accessibilityLabel) === label && typeof props.onChangeText === "function");
    expect(field).toBeDefined();
    (field!.props.onChangeText as (v: string) => void)(value);
    await app.pass(50);
  };
  return { app, held, hold, saved, setProfile: (next: Record<string, unknown>) => (profile = next), getProfile: () => profile, requests, press, type };
}

beforeAll(() => jest.useFakeTimers());
afterAll(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("16: changing an interest does not restore a bio emptied on the server", async () => {
  const w = world({ profile: { bio: "old words" } });
  await w.app.pass(50);
  w.setProfile({ accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] });
  await w.press("Settings");
  await w.press("Edit your profile");
  await w.press("Music");
  await w.press("Save profile");
  expect(w.saved[0]).not.toHaveProperty("bio");
  expect(w.getProfile().bio).toBeUndefined();
  w.app.unmount();
});

it("17: a saved bio refused by today's rules is shown as-is and not erased by saving an interest", async () => {
  const stored = "me@example.com";
  expect(bioProblem(stored)).toBe("contact");
  const w = world({ profile: { bio: stored } });
  await w.app.pass(50);
  await w.press("Settings");
  await w.press("Edit your profile");
  const bioField = w.app.drawn().find(({ props }) => (props.label ?? props.accessibilityLabel) === "About you");
  expect(bioField?.props.value).toBe(stored);
  await w.press("Music");
  await w.press("Save profile");
  expect(w.saved[0]).not.toHaveProperty("bio");
  expect(w.getProfile().bio).toBe(stored);
  w.app.unmount();
});

it("31a: one friend with an unknown opener does not hide the friends list", async () => {
  const w = world({ friends: [FOX, friendship("fshp_YYYYYYYYYYYYYYYYYYYYYY", A, "quiet_owl", { askedBy: A, introPromptId: "ask_dream" })] });
  await w.app.pass(50);
  expect(w.app.text()).toContain("calm_fox");
  expect(w.app.text()).toContain("quiet_owl");
  expect(w.app.text()).not.toContain("Something went wrong");
  w.app.unmount();
});

it("31b: accepting a request with an unknown prompt id succeeds with no error", async () => {
  const w = world({ requests: [{ ...makeRequest({ from: A, expiresAt: "2027-01-20T10:00:00.000Z" }), introPromptId: "ask_dream" }] });
  await w.app.pass(50);
  await w.press("Requests");
  expect(w.app.text()).toContain("Would like to connect");
  await w.press("Accept");
  expect(w.requests[0]!.status).toBe("accepted");
  expect(w.app.text()).not.toContain("Something went wrong");
  expect(w.app.text()).toContain("No requests waiting.");
  w.app.unmount();
});

it("18: saving disables fields and its late reply does not close a newer edit form", async () => {
  const w = world();
  await w.app.pass(50);
  await w.press("Settings");
  await w.press("Edit your profile");
  await w.type("About you", "second words");
  w.hold.add("PUT /v1/me/profile");
  await w.press("Save profile");
  const bioWhileSaving = w.app.drawn().find(({ props }) => (props.label ?? props.accessibilityLabel) === "About you");
  expect(bioWhileSaving?.props.editable).toBe(false);
  await w.press("Back");
  // F-T-055-67: Back and tabs wait while saving runs.
  expect(w.app.drawn().find(({ props }) => (props.label ?? props.accessibilityLabel) === "About you")?.props.value).toBe("second words");
  await w.press("Friends");
  expect(w.app.text()).toContain("Edit your profile");
  w.held[0]!.give({ accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"], bio: "second words" });
  await w.app.pass(50);
  expect(w.app.text()).not.toContain("About you");
  w.app.unmount();
});

it("32: an older late friends list does not close a newer accepted chat", async () => {
  const w = world();
  await w.app.pass(50);
  await w.press("Requests");
  w.hold.add("GET /v1/friendships");
  await w.press("Accept");
  const forA = w.held.length;
  await w.press("Accept");
  for (const req of w.held.slice(forA)) req.give({ items: [FOX, WITH_A, WITH_B] });
  await w.app.pass(50);
  expect(w.app.text()).toContain("asked:");
  w.hold.clear();
  await w.type("Message", "half a sentence");
  for (const req of w.held.slice(0, forA)) req.give({ items: [FOX, WITH_A] });
  await w.app.pass(50);
  expect(w.app.text()).toContain("asked:");
  expect(w.app.drawn().some(({ props }) => props.value === "half a sentence")).toBe(true);
  w.app.unmount();
});
