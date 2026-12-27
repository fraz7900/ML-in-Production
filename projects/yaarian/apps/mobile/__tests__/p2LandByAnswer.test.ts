/** T-055 P2: red-first tests for landing in chat from FriendRequestAnswer.friendship (F-T-055-153). */
jest.mock("react", () => jest.requireActual("../../../node_modules/react"));
import { mount } from "../test-support/realApp/mount";
import * as React from "react";

import { ApiClient } from "../src/api/client";
import { MAX_LIST_ITEMS } from "../src/api/endpoints";
import { SignedInApp } from "../src/SignedInApp";
import { ME, TOKEN, jsonResponse, makeRequest } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";

const CATALOG = { interests: ["music"], languages: ["en", "ur"] };
const idOf = (prefix: string, n: number) => `${prefix}_${String(n).padStart(22, "0")}`;

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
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

const makeOlderFriends = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: idOf("fshp", i + 1),
    friend: idOf("acct", i + 100),
    friendHandle: `old_${i + 1}`,
    since: "2026-01-01T10:00:00.000Z",
  }));

it("P2 (1, 4): opens chat from accept answer even when the 200-friend list omits it, still rereads list, and does not close as gone", async () => {
  const sender = idOf("acct", 900);
  const newFriendshipId = idOf("fshp", 900);
  const req = makeRequest({ from: sender as never, to: ME as never, introPromptId: "ask_tea" });
  const createdFriendship = {
    id: newFriendshipId,
    friend: sender,
    friendHandle: "new_owl",
    since: "2026-12-26T10:00:00.000Z",
    opener: { askedBy: sender, introPromptId: "ask_tea" },
  };
  const older = makeOlderFriends(MAX_LIST_ITEMS);
  let accepted = false;
  let friendReads = 0;

  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice("https://api.example.test".length).split("?")[0]!;
    const method = init.method ?? "GET";
    if (path === "/v1/catalog") return jsonResponse(CATALOG);
    if (path === "/v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", ...CATALOG });
    if (path === "/v1/friend-requests") return jsonResponse({ items: accepted ? [] : [req] });
    if (path.endsWith("/actions") && method === "POST") {
      accepted = true;
      return jsonResponse({ ...req, status: "accepted", friendship: createdFriendship });
    }
    if (path === "/v1/friendships") {
      friendReads += 1;
      return jsonResponse({ items: older });
    }
    if (path.endsWith("/messages")) return jsonResponse({ items: [] });
    throw new Error(`unexpected ${method} ${path}`);
  }) as unknown as typeof fetch;

  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: "wss://api.example.test", onSignOut: jest.fn() }));
  await app.pass(50);
  await press(app, "Requests");
  const readsBefore = friendReads;
  await press(app, "Accept");
  await app.pass(50);

  expect(app.text()).toContain("asked:");
  expect(app.text()).toContain("new_owl");
  expect(friendReads).toBeGreaterThan(readsBefore);
  expect(app.text()).not.toContain("no longer");
  app.unmount();
});

it("P2 (2): an accept answer without friendship falls back to the friends list", async () => {
  const sender = idOf("acct", 901);
  const req = makeRequest({ from: sender as never, to: ME as never, introPromptId: "ask_tea" });
  const created = {
    id: idOf("fshp", 901),
    friend: sender,
    friendHandle: "old_srv",
    since: "2026-12-26T10:00:00.000Z",
    opener: { askedBy: sender, introPromptId: "ask_tea" },
  };
  let accepted = false;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice("https://api.example.test".length).split("?")[0]!;
    const method = init.method ?? "GET";
    if (path === "/v1/catalog") return jsonResponse(CATALOG);
    if (path === "/v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", ...CATALOG });
    if (path === "/v1/friend-requests") return jsonResponse({ items: accepted ? [] : [req] });
    if (path.endsWith("/actions") && method === "POST") {
      accepted = true;
      return jsonResponse({ ...req, status: "accepted" });
    }
    if (path === "/v1/friendships") return jsonResponse({ items: accepted ? [created] : [] });
    if (path.endsWith("/messages")) return jsonResponse({ items: [] });
    throw new Error(`unexpected ${method} ${path}`);
  }) as unknown as typeof fetch;

  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: "wss://api.example.test", onSignOut: jest.fn() }));
  await app.pass(50);
  await press(app, "Requests");
  await press(app, "Accept");
  await app.pass(50);
  expect(app.text()).toContain("asked:");
  expect(app.text()).toContain("old_srv");
  app.unmount();
});

it("P2 (3): leaving Requests before the accept answer arrives opens nothing now or later", async () => {
  const sender = idOf("acct", 902);
  const req = makeRequest({ from: sender as never, to: ME as never, introPromptId: "ask_tea" });
  const created = {
    id: idOf("fshp", 902),
    friend: sender,
    friendHandle: "late_owl",
    since: "2026-12-26T10:00:00.000Z",
    opener: { askedBy: sender, introPromptId: "ask_tea" },
  };
  const heldAccept = deferred<Response>();
  let accepted = false;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice("https://api.example.test".length).split("?")[0]!;
    const method = init.method ?? "GET";
    if (path === "/v1/catalog") return jsonResponse(CATALOG);
    if (path === "/v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", ...CATALOG });
    if (path === "/v1/friend-requests") return jsonResponse({ items: accepted ? [] : [req] });
    if (path.endsWith("/actions") && method === "POST") return heldAccept.promise;
    if (path === "/v1/friendships") return jsonResponse({ items: accepted ? [created] : [] });
    if (path.endsWith("/messages")) return jsonResponse({ items: [] });
    throw new Error(`unexpected ${method} ${path}`);
  }) as unknown as typeof fetch;

  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: "wss://api.example.test", onSignOut: jest.fn() }));
  await app.pass(50);
  await press(app, "Requests");
  await press(app, "Accept");
  await press(app, "Settings");
  await press(app, "Requests");
  accepted = true;
  heldAccept.resolve(jsonResponse({ ...req, status: "accepted", friendship: created }));
  await app.pass(50);
  expect(app.text()).not.toContain("asked:");
  app.unmount();
});

it("P2 (ordinary 1 friend): chat opened from accept answer is NOT gone while second read is held or after it arrives", async () => {
  const olderFriend = { id: idOf("fshp", 1), friend: idOf("acct", 101), friendHandle: "old_fox", since: "2026-01-01T10:00:00.000Z" };
  const sender = idOf("acct", 903);
  const req = makeRequest({ from: sender as never, to: ME as never, introPromptId: "ask_tea" });
  const created = {
    id: idOf("fshp", 903),
    friend: sender,
    friendHandle: "fresh_owl",
    since: "2026-12-26T10:00:00.000Z",
    opener: { askedBy: sender, introPromptId: "ask_tea" },
  };
  let accepted = false;
  const heldSecond = deferred<Response>();
  let friendReads = 0;

  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice("https://api.example.test".length).split("?")[0]!;
    const method = init.method ?? "GET";
    if (path === "/v1/catalog") return jsonResponse(CATALOG);
    if (path === "/v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", ...CATALOG });
    if (path === "/v1/friend-requests") return jsonResponse({ items: accepted ? [] : [req] });
    if (path.endsWith("/actions") && method === "POST") {
      accepted = true;
      return jsonResponse({ ...req, status: "accepted", friendship: created });
    }
    if (path === "/v1/friendships") {
      friendReads += 1;
      if (friendReads === 1) return jsonResponse({ items: [olderFriend] });
      return heldSecond.promise;
    }
    if (path.endsWith("/messages")) return jsonResponse({ items: [] });
    throw new Error(`unexpected ${method} ${path}`);
  }) as unknown as typeof fetch;

  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: "wss://api.example.test", onSignOut: jest.fn() }));
  await app.pass(50);
  await press(app, "Requests");
  await press(app, "Accept");
  await app.pass(50);

  // While second read is held back: chat is open, NOT gone, and can be written in.
  expect(app.text()).toContain("asked:");
  expect(app.text()).not.toContain("no longer");
  expect(app.drawn().some(({ props }) => props.accessibilityLabel === "Message")).toBe(true);

  // After second read arrives containing the new friend: still open and not gone.
  heldSecond.resolve(jsonResponse({ items: [olderFriend, created] }));
  await app.pass(50);
  expect(app.text()).toContain("asked:");
  expect(app.text()).not.toContain("no longer");
  expect(app.drawn().some(({ props }) => props.accessibilityLabel === "Message")).toBe(true);
  app.unmount();
});

it("P2 (stale pre-accept read vs fresh post-accept read): pre-accept read without friend is not gone; post-accept read without friend is gone", async () => {
  const olderFriend = { id: idOf("fshp", 1), friend: idOf("acct", 101), friendHandle: "old_fox", since: "2026-01-01T10:00:00.000Z" };
  const sender = idOf("acct", 904);
  const req = makeRequest({ from: sender as never, to: ME as never, introPromptId: "ask_tea" });
  const created = {
    id: idOf("fshp", 904),
    friend: sender,
    friendHandle: "race_owl",
    since: "2026-12-26T10:00:00.000Z",
    opener: { askedBy: sender, introPromptId: "ask_tea" },
  };
  let accepted = false;
  const heldPreAccept = deferred<Response>();
  const heldPostAccept = deferred<Response>();
  let friendReads = 0;

  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice("https://api.example.test".length).split("?")[0]!;
    const method = init.method ?? "GET";
    if (path === "/v1/catalog") return jsonResponse(CATALOG);
    if (path === "/v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", ...CATALOG });
    if (path === "/v1/friend-requests") return jsonResponse({ items: accepted ? [] : [req] });
    if (path.endsWith("/actions") && method === "POST") {
      accepted = true;
      return jsonResponse({ ...req, status: "accepted", friendship: created });
    }
    if (path === "/v1/friendships") {
      friendReads += 1;
      if (friendReads === 1) return heldPreAccept.promise; // started before accept
      return heldPostAccept.promise; // started after accept
    }
    if (path.endsWith("/messages")) return jsonResponse({ items: [] });
    throw new Error(`unexpected ${method} ${path}`);
  }) as unknown as typeof fetch;

  const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
  const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: "wss://api.example.test", onSignOut: jest.fn() }));
  await app.pass(50);
  await press(app, "Requests");
  await press(app, "Accept");
  await app.pass(50);

  // Pre-accept read arrives WITHOUT the new friend -> must NOT mark chat gone.
  heldPreAccept.resolve(jsonResponse({ items: [olderFriend] }));
  await app.pass(50);
  expect(app.text()).toContain("asked:");
  expect(app.text()).not.toContain("no longer");

  // Post-accept read arrives WITHOUT the new friend (really ended meanwhile) -> gone!
  heldPostAccept.resolve(jsonResponse({ items: [olderFriend] }));
  await app.pass(50);
  expect(app.text()).toContain("no longer");
  app.unmount();
});
