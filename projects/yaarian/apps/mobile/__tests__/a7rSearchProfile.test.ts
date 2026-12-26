/** T-051 A7r: red-first tests for F-T-052-497/516, 536, 518, F-T-054-73, 136/121, 137, 138, 75, 139, F-T-055-206. */
jest.mock("react", () => jest.requireActual("../../../node_modules/react"));
import { mount } from "../test-support/realApp/mount";
import * as React from "react";
import { BackHandler } from "react-native";

import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { DiscoveryScreen } from "../src/screens/DiscoveryScreen";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { ProfileSetupScreen } from "../src/screens/ProfileSetupScreen";
import { SignedInApp } from "../src/SignedInApp";
import { questionChoices } from "../src/viewmodel/discovery";
import { FRIEND, FRIENDSHIP, ME, TOKEN, jsonResponse, makeRequest } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";

const OTHER = "acct_FFFFFFFFFFFFFFFFFFFFFF";
const CATALOG = { interests: ["music"], languages: ["en", "ur"] };
const FOX = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };
const cardOf = (id: string, handle: string) => ({ accountId: id, handle, interests: ["music"], languages: ["en"] });
const OWL = cardOf(OTHER, "quiet_owl");

const SENT_TEXT = "You've sent a request. You'll be friends when they accept.";
const ASKED_YOU_TEXT = "They've already asked you. Answer under Requests.";
const CONFLICT_NEUTRAL_TEXT = "You're already connected, or a request is open. Look under Requests and Chats.";

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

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

it("F-T-052-497=516: a stale Show more page is dropped when Browse already replaced the list cursor", async () => {
  const held: Array<{ cursor?: string; res: ReturnType<typeof deferred<{ items: unknown[]; nextCursor: string | null }>> }> = [];
  const api = {
    discover: (q: { cursor?: string }) => {
      const res = deferred<{ items: unknown[]; nextCursor: string | null }>();
      held.push({ cursor: q.cursor, res });
      return res.promise;
    },
  } as unknown as ApiClient;

  const app = mount(React.createElement(DiscoveryScreen, { api, catalog: CATALOG, own: { accountId: ME, handle: "me_here", ...CATALOG } }));
  await app.pass(50);
  await press(app, "Music");
  await press(app, "Browse");
  held[0]!.res.resolve({ items: [cardOf("acct_1", "one_ant")], nextCursor: "old_c1" });
  await app.pass(50);

  // User taps Browse again (still pending), then Show more on the old list (asked for old_c1).
  await press(app, "Browse");
  await press(app, "Show more");
  // Newer Browse answers first with a new page (cursor new_c1).
  held[1]!.res.resolve({ items: [cardOf("acct_2", "two_bee")], nextCursor: "new_c1" });
  await app.pass(50);
  expect(app.text()).toContain("two_bee");

  // Old Show more (cursor old_c1) arrives late — must be dropped so no hole is created.
  held[2]!.res.resolve({ items: [cardOf("acct_3", "three_cat")], nextCursor: null });
  await app.pass(50);
  expect(app.text()).not.toContain("three_cat");
  app.unmount();
});

it("F-T-052-536: refresh waits while Show more is still out after an earlier Browse finishes", async () => {
  const held: Array<ReturnType<typeof deferred<{ items: unknown[]; nextCursor: string | null }>>> = [];
  const api = {
    discover: () => {
      const res = deferred<{ items: unknown[]; nextCursor: string | null }>();
      held.push(res);
      return res.promise;
    },
  } as unknown as ApiClient;

  let setResync!: (n: number) => void;
  const Host = () => {
    const [resyncs, set] = React.useState(0);
    setResync = set;
    return React.createElement(DiscoveryScreen, { api, catalog: CATALOG, own: { accountId: ME, handle: "me_here", ...CATALOG }, resyncs });
  };
  const app = mount(React.createElement(Host));
  await app.pass(50);
  await press(app, "Music");
  await press(app, "Browse");
  held[0]!.resolve({ items: [cardOf("acct_1", "one_ant")], nextCursor: "c1" });
  await app.pass(50);

  // Browse, then Show more, then refresh arrives while both are out.
  await press(app, "Browse");
  await press(app, "Show more");
  setResync(1);
  await app.pass(50);
  // First Browse answers; Show more is still out so refresh must NOT start yet.
  held[1]!.resolve({ items: [cardOf("acct_2", "two_bee")], nextCursor: "c2" });
  await app.pass(50);
  expect(held).toHaveLength(3);
  app.unmount();
});

it("F-T-054-136/121 & p13: conflict copy matches incoming, neutral, and closes open question list", async () => {
  let listReply: unknown[] = [];
  const apiIncoming = {
    getProfile: async () => OWL,
    listFriendRequests: async () => ({ items: listReply }),
    sendFriendRequest: async () => {
      throw new ApiError("conflict", 409);
    },
  } as unknown as ApiClient;
  const appInc = mount(React.createElement(ProfileScreen, { api: apiIncoming, profile: OWL, own: CATALOG, onBack: jest.fn() }));
  await appInc.pass(50);
  listReply = [makeRequest({ from: OTHER, to: ME, status: "pending" })];
  await press(appInc, "Send friend request");
  expect(appInc.text()).toContain(ASKED_YOU_TEXT);
  appInc.unmount();

  listReply = [];
  const appNeutral = mount(React.createElement(ProfileScreen, { api: apiIncoming, profile: OWL, own: CATALOG, onBack: jest.fn() }));
  await appNeutral.pass(50);
  await press(appNeutral, "Ask a question");
  await press(appNeutral, "Tea or coffee, and how do you make it?");
  await press(appNeutral, "Send this question");
  expect(appNeutral.text()).toContain(CONFLICT_NEUTRAL_TEXT);
  expect(appNeutral.text()).not.toContain("Send this question");
  appNeutral.unmount();
});

it("F-T-054-137, 138, p6, p11: error replaced on standing request, accepted stays hidden, decline clears sent, question 106", async () => {
  let mode: "fail" | "ok" = "fail";
  let reqs: unknown[] = [];
  const api137 = {
    getProfile: async () => OWL,
    listFriendRequests: async () => ({ items: reqs }),
    sendFriendRequest: async () => {
      if (mode === "fail") throw new Error("network");
      return makeRequest({ from: ME, to: OTHER, status: "pending" });
    },
  } as unknown as ApiClient;
  let setR137!: (n: number) => void;
  const Host137 = () => {
    const [r, set] = React.useState(0);
    setR137 = set;
    return React.createElement(ProfileScreen, { api: api137, profile: OWL, own: CATALOG, onBack: jest.fn(), resyncs: r });
  };
  const app137 = mount(React.createElement(Host137));
  await app137.pass(50);
  await press(app137, "Send friend request");
  expect(app137.text()).not.toContain(SENT_TEXT);
  reqs = [makeRequest({ from: ME, to: OTHER, status: "pending" })];
  setR137(1);
  await app137.pass(50);
  expect(app137.text()).toContain(SENT_TEXT);
  app137.unmount();

  mode = "ok";
  reqs = [];
  let setR138!: (n: number) => void;
  const Host138 = () => {
    const [r, set] = React.useState(0);
    setR138 = set;
    return React.createElement(ProfileScreen, { api: api137, profile: OWL, own: CATALOG, onBack: jest.fn(), resyncs: r });
  };
  const app138 = mount(React.createElement(Host138));
  await app138.pass(50);
  await press(app138, "Send friend request");
  reqs = [makeRequest({ from: ME, to: OTHER, status: "accepted" })];
  setR138(1);
  await app138.pass(50);
  expect(rawButton(app138, "Send friend request")).toBeUndefined();
  expect(app138.text()).toContain(CONFLICT_NEUTRAL_TEXT);
  expect(app138.text()).not.toContain(SENT_TEXT);
  expect(app138.text()).not.toContain("Friend request sent.");
  app138.unmount();

  reqs = [];
  let setR6!: (n: number) => void;
  const api6 = { ...api137 } as unknown as ApiClient;
  const Host6 = () => {
    const [r, set] = React.useState(0);
    setR6 = set;
    return React.createElement(ProfileScreen, { api: api6, profile: OWL, own: CATALOG, onBack: jest.fn(), resyncs: r });
  };
  const app6 = mount(React.createElement(Host6));
  await app6.pass(50);
  await press(app6, "Send friend request");
  expect(app6.text()).toContain("Friend request sent.");
  reqs = [makeRequest({ from: ME, to: OTHER, status: "declined" })];
  setR6(1);
  await app6.pass(50);
  expect(app6.text()).not.toContain("Friend request sent.");
  app6.unmount();

  const qSent: unknown[] = [];
  const apiQ = {
    getProfile: async () => OWL,
    listFriendRequests: async () => ({ items: [] }),
    sendFriendRequest: async (body: unknown) => {
      qSent.push(body);
      return makeRequest({ from: ME, to: OTHER });
    },
  } as unknown as ApiClient;
  const appQ = mount(React.createElement(ProfileScreen, { api: apiQ, profile: OWL, own: CATALOG, onBack: jest.fn() }));
  await appQ.pass(50);
  await press(appQ, "Ask a question");
  const [qFirst, qSecond] = questionChoices();
  await press(appQ, qFirst!.label);
  (rawButton(appQ, "Send this question")!.props.onPressIn as (() => void) | undefined)?.();
  await press(appQ, qSecond!.label);
  await press(appQ, "Send this question");
  expect(qSent).toHaveLength(1);
  appQ.unmount();
});

it("F-T-054-73: after sending in this sign-in, reopening hides offers while list is still loading", async () => {
  const slowList = deferred<{ items: unknown[] }>();
  const apiSlow = {
    getProfile: async () => OWL,
    listFriendRequests: () => slowList.promise,
    sendFriendRequest: async () => makeRequest({ from: ME, to: OTHER, status: "pending" }),
  } as unknown as ApiClient;
  const first = mount(React.createElement(ProfileScreen, { api: apiSlow, profile: OWL, own: CATALOG, onBack: jest.fn() }));
  await first.pass(50);
  await press(first, "Send friend request");
  first.unmount();

  const second = mount(React.createElement(ProfileScreen, { api: apiSlow, profile: OWL, own: CATALOG, onBack: jest.fn() }));
  await second.pass(50);
  expect(rawButton(second, "Send friend request")).toBeUndefined();
  expect(second.text()).toContain(SENT_TEXT);
  second.unmount();
});

it("F-T-054-73 (p2, p7, p8): an old list that resolves after send or conflict does not bring offers back", async () => {
  const held: Array<ReturnType<typeof deferred<{ items: unknown[] }>>> = [];
  let conflict = false;
  const api = {
    getProfile: async () => OWL,
    listFriendRequests: () => {
      const d = deferred<{ items: unknown[] }>();
      held.push(d);
      return d.promise;
    },
    sendFriendRequest: async () => {
      if (conflict) throw new ApiError("conflict", 409);
      return makeRequest({ from: ME, to: OTHER, status: "pending" });
    },
  } as unknown as ApiClient;

  const app = mount(React.createElement(ProfileScreen, { api, profile: OWL, own: CATALOG, onBack: jest.fn() }));
  await app.pass(50);
  await press(app, "Send friend request");
  held[0]!.resolve({ items: [] });
  await app.pass(50);
  expect(rawButton(app, "Send friend request")).toBeUndefined();
  app.unmount();

  conflict = true;
  const apiConflict = { ...api } as unknown as ApiClient;
  const app2 = mount(React.createElement(ProfileScreen, { api: apiConflict, profile: OWL, own: CATALOG, onBack: jest.fn() }));
  await app2.pass(50);
  await press(app2, "Send friend request");
  held[1]!.resolve({ items: [] });
  await app2.pass(50);
  expect(rawButton(app2, "Send friend request")).toBeUndefined();
  app2.unmount();
});

it("F-T-055-206: hardware Back in the same turn as Save waits during save", async () => {
  const listeners: Array<() => boolean> = [];
  const spy = jest.spyOn(BackHandler, "addEventListener").mockImplementation((_e, fn) => {
    listeners.push(fn as () => boolean);
    return { remove: () => undefined } as never;
  });
  const app = mount(
    React.createElement(ProfileSetupScreen, {
      api: { saveMyProfile: () => new Promise<never>(() => undefined) } as unknown as ApiClient,
      catalog: CATALOG,
      initial: { accountId: ME, handle: "me_here", ...CATALOG, bio: "Start" },
      onSaved: jest.fn(),
      onBack: jest.fn(),
    }),
  );
  await app.pass(50);
  const about = app.drawn().find(({ props }) => props.accessibilityLabel === "About you" && typeof props.onChangeText === "function")!;
  (about.props.onChangeText as (v: string) => void)("Changed");
  await app.pass(50);
  const save = rawButton(app, "Save profile")!;
  // Same turn: Save and hardware Back together before the busy render.
  (save.props.onPress as () => void)();
  listeners.at(-1)?.();
  await app.pass(50);
  expect(app.text()).not.toContain("Your changes are not saved.");
  app.unmount();
  spy.mockRestore();
});

it("F-T-052-518: failed friends read after accepting a question clears pendingLanding so a later refresh does not open chat", async () => {
  const req = makeRequest({ introPromptId: "ask_tea" });
  const createdFriend = { id: FRIENDSHIP, friend: req.from, friendHandle: "calm_fox", since: "2026-12-25T10:00:00.000Z", opener: { askedBy: req.from, introPromptId: "ask_tea" } };
  let failFriends = false;
  let accepted = false;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice("https://api.example.test".length).split("?")[0]!;
    const method = init.method ?? "GET";
    if (path === "/v1/catalog") return jsonResponse(CATALOG);
    if (path === "/v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", ...CATALOG });
    if (path === "/v1/friend-requests") return jsonResponse({ items: accepted ? [] : [req] });
    if (path.endsWith("/actions") && method === "POST") {
      accepted = true;
      failFriends = true;
      return jsonResponse({ ...req, status: "accepted" });
    }
    if (path === "/v1/friendships") {
      if (failFriends) return jsonResponse({ error: "internal" }, 500);
      return jsonResponse({ items: accepted ? [createdFriend] : [] });
    }
    if (path.endsWith("/messages")) return jsonResponse({ items: [] });
    throw new Error(`unexpected ${method} ${path}`);
  }) as unknown as typeof fetch;

  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: "wss://api.example.test", onSignOut: jest.fn() }));
  await app.pass(50);
  await press(app, "Requests");
  await press(app, "Accept");
  expect(app.text()).not.toContain("asked:");
  // Now the friends read succeeds on retry — must NOT open chat by surprise.
  failFriends = false;
  await press(app, "Friends");
  await press(app, "Requests");
  await app.pass(50);
  expect(app.text()).not.toContain("asked:");
  app.unmount();
});

it("F-T-054-75: tab words cap maxFontSizeMultiplier at 1.3", async () => {
  const fetchImpl = (async (url: string, req: RequestInit) => {
    const line = `${req.method ?? "GET"} ${url.slice("https://api.example.test".length).split("?")[0]}`;
    if (line === "GET /v1/catalog") return jsonResponse(CATALOG);
    if (line === "GET /v1/friendships") return jsonResponse({ items: [FOX] });
    if (line === "GET /v1/friend-requests") return jsonResponse({ items: [] });
    if (line === "GET /v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", ...CATALOG });
    throw new Error(`unexpected ${line}`);
  }) as unknown as typeof fetch;
  const app = mount(
    React.createElement(SignedInApp, {
      api: new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl }),
      session: sessionOf("A", ME),
      wsOrigin: "wss://api.example.test",
      onSignOut: jest.fn(),
    }),
  );
  await app.pass(50);
  const tabText = app.drawn().filter(({ type, words }) => type === "Text" && words === "Friends").at(-1)!;
  expect(tabText.props.maxFontSizeMultiplier).toBe(1.3);
  app.unmount();
});
