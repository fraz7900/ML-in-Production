jest.mock("react", () => jest.requireActual("../../../node_modules/react"));

import * as React from "react";
import type { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { confirmedAsked } from "../src/viewmodel/askedRequests";
import { removeFriend } from "../src/viewmodel/unfriend";
import { FRIEND, FRIENDSHIP, ME, makeRequest } from "../test-support/fixtures";
import { mount } from "../test-support/realApp/mount";
import { deferred } from "../test-support/storageFakes";

const card = { accountId: FRIEND, handle: "calm_fox", languages: ["en"], interests: ["music"] };
const offer = "Send friend request";
const neutral = "You're already connected, or a request is open. Look under Requests and Chats.";
const failure = "Something went wrong. Please try again.";
const sent = "You've sent a request. You'll be friends when they accept.";
const incoming = makeRequest({ from: FRIEND, to: ME, status: "pending" });
const accepted = { ...incoming, status: "accepted" as const };
const outgoing = makeRequest({ from: ME, to: FRIEND, status: "pending" });
type List = Awaited<ReturnType<ApiClient["listFriendRequests"]>>;

function apiFor(listFriendRequests: () => Promise<List>, sendFriendRequest?: ApiClient["sendFriendRequest"]) {
  return { getProfile: async () => card, listFriendRequests, sendFriendRequest } as unknown as ApiClient;
}

const screens: ReturnType<typeof mount>[] = [];

function open(api: ApiClient) {
  let refresh: () => void = () => { throw new Error("Profile has not mounted"); };
  function Host() {
    const [resyncs, setResyncs] = React.useState(0);
    refresh = () => setResyncs((count) => count + 1);
    return React.createElement(ProfileScreen, { api, profile: card, own: card, onBack: jest.fn(), resyncs });
  }
  const app = mount(React.createElement(Host));
  screens.push(app);
  const sendButton = () => app.drawn().find(({ props, words }) => typeof props.onPress === "function" && (props.label ?? words) === offer);
  return {
    app,
    offered: () => sendButton() !== undefined,
    refresh: async () => {
      refresh();
      await app.pass(50);
    },
    send: async () => {
      const button = sendButton();
      expect(button).toBeDefined();
      (button!.props.onPress as () => void)();
      await app.pass(50);
    },
  };
}

beforeAll(() => jest.useFakeTimers());
afterEach(() => {
  for (const app of screens.splice(0)) app.unmount();
});
afterAll(() => jest.useRealTimers());

test.each([false, true])("220: ending a friendship clears its line (started with incoming request: %s)", async (startsPending) => {
  let list = { items: [startsPending ? incoming : accepted] };
  const screen = open(apiFor(async () => list));
  await screen.app.pass(50);
  if (startsPending) {
    expect(screen.app.text()).toContain("They've already asked you.");
    list = { items: [accepted] };
    await screen.refresh();
  }
  expect(screen.offered()).toBe(false);
  expect(screen.app.text()).toContain(neutral);

  list = { items: [] };
  await screen.refresh();
  expect(screen.offered()).toBe(true);
  expect(screen.app.text()).not.toContain(neutral);
});

test("220: a neutral reply to a refused send survives an empty list", async () => {
  const list = jest.fn(async () => ({ items: [] }));
  const screen = open(apiFor(list, async () => { throw new ApiError("conflict", 409); }));
  await screen.app.pass(50);
  await screen.send();
  expect(list).toHaveBeenCalledTimes(2);
  expect(screen.app.text()).toContain(neutral);
  await screen.refresh();
  expect(list).toHaveBeenCalledTimes(3);
  expect(screen.offered()).toBe(true);
  expect(screen.app.text()).toContain(neutral);
});

test("444: a refused request is not later called a sent one", async () => {
  let list: () => Promise<List> = async () => { throw new Error("no"); };
  const api = apiFor(() => list(), async () => { throw new ApiError("conflict", 409); });
  const first = open(api);
  await first.app.pass(50);
  await first.send();
  const again = open(api);
  await again.app.pass(50);
  expect(again.offered()).toBe(false);
  expect(again.app.text()).toContain(neutral);
  expect(again.app.text()).not.toContain(sent);
  list = async () => ({ items: [outgoing] });
  await again.refresh();
  expect(again.app.text()).toContain(sent);
  list = async () => { throw new Error("no"); };
  const third = open(api);
  await third.app.pass(50);
  expect(third.app.text()).toContain(sent);
});

test("444: nor after a removal that succeeds meanwhile", async () => {
  const removed = deferred<void>();
  const api = apiFor(async () => { throw new Error("no"); }, async () => { throw new ApiError("conflict", 409); });
  api.unfriend = () => removed.promise;
  removeFriend(api, api, { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" });
  const screen = open(api);
  await screen.app.pass(50);
  await screen.send();
  removed.resolve();
  await screen.app.pass(50);
  expect(screen.offered()).toBe(false);
  expect(screen.app.text()).toContain(neutral);
  expect(screen.app.text()).not.toContain(sent);
});

test("221: an accepted request replaces the failure line of a hello", async () => {
  let list: List = { items: [] };
  const screen = open(apiFor(async () => list, async () => { throw new Error("send failed"); }));
  await screen.app.pass(50);
  await screen.send();
  expect(screen.offered()).toBe(true);
  expect(screen.app.text()).toContain(failure);

  list = { items: [accepted] };
  await screen.refresh();
  expect(screen.offered()).toBe(false);
  expect(screen.app.text()).toContain(neutral);
  expect(screen.app.text()).not.toContain(failure);
});

test("200: an older empty read cannot undo another profile's pending confirmation", async () => {
  const older = deferred<List>();
  const post = deferred<Awaited<ReturnType<ApiClient["sendFriendRequest"]>>>();
  const list = jest.fn(async (): Promise<List> => ({ items: [] }))
    .mockReturnValueOnce(older.promise)
    .mockResolvedValueOnce({ items: [] })
    .mockResolvedValueOnce({ items: [outgoing] });
  const api = apiFor(list, () => post.promise);
  const first = open(api);
  await first.app.pass(50);
  expect(list).toHaveBeenCalledTimes(1);
  const second = open(api);
  await second.app.pass(50);
  await second.send();
  await second.refresh();
  expect(list).toHaveBeenCalledTimes(3);
  post.reject(new Error("send failed"));
  await second.app.pass(50);
  expect(second.app.text()).toContain(sent);
  expect(first.offered()).toBe(false);

  older.resolve({ items: [] });
  await first.app.pass(50);
  expect(first.offered()).toBe(false);
  expect(second.offered()).toBe(false);
});

test.each([outgoing, accepted])("200: a newer empty read can undo a $status confirmation", async (request) => {
  const older = deferred<List>();
  const empty = deferred<List>();
  const list = jest.fn(async (): Promise<List> => ({ items: [] }))
    .mockReturnValueOnce(older.promise)
    .mockReturnValueOnce(empty.promise);
  const api = apiFor(list);
  const first = open(api);
  await first.app.pass(50);
  expect(list).toHaveBeenCalledTimes(1);
  const second = open(api);
  await second.app.pass(50);
  expect(list).toHaveBeenCalledTimes(2);
  older.resolve({ items: [request] });
  await first.app.pass(50);
  expect(second.offered()).toBe(false);

  empty.resolve({ items: [] });
  await second.app.pass(50);
  expect(second.offered()).toBe(true);
});

test("200: a late older confirmation cannot lower the recorded read number", async () => {
  const older = deferred<List>();
  const empty = deferred<List>();
  const list = jest.fn(async (): Promise<List> => ({ items: [] }))
    .mockReturnValueOnce(older.promise)
    .mockReturnValueOnce(empty.promise)
    .mockResolvedValueOnce({ items: [outgoing] });
  const api = apiFor(list);
  const first = open(api);
  await first.app.pass(50);
  expect(list).toHaveBeenCalledTimes(1);
  const second = open(api);
  await second.app.pass(50);
  expect(list).toHaveBeenCalledTimes(2);
  const third = open(api);
  await third.app.pass(50);
  expect(list).toHaveBeenCalledTimes(3);
  expect(third.app.text()).toContain(sent);
  older.resolve({ items: [outgoing] });
  await first.app.pass(50);
  expect(first.app.text()).toContain(sent);

  empty.resolve({ items: [] });
  await second.app.pass(50);
  expect(confirmedAsked(api, FRIEND)).toBe(true);
  expect(second.offered()).toBe(false);
});

test("237 P2: a refused send's notice survives a friendship appearing and ending", async () => {
  let list: List = { items: [] };
  const listFriendRequests = jest.fn(async () => list);
  const screen = open(apiFor(listFriendRequests, async () => { throw new ApiError("conflict", 409); }));
  await screen.app.pass(50);
  await screen.send();
  expect(listFriendRequests).toHaveBeenCalledTimes(2);
  expect(screen.app.text()).toContain(neutral);

  await screen.refresh();
  expect(listFriendRequests).toHaveBeenCalledTimes(3);
  expect(screen.offered()).toBe(true);
  expect(screen.app.text()).toContain(neutral);

  list = { items: [accepted] };
  await screen.refresh();
  expect(listFriendRequests).toHaveBeenCalledTimes(4);
  expect(screen.offered()).toBe(false);
  expect(screen.app.text()).toContain(neutral);

  list = { items: [] };
  await screen.refresh();
  expect(listFriendRequests).toHaveBeenCalledTimes(5);
  expect(screen.offered()).toBe(true);
  expect(screen.app.text()).toContain(neutral);
});
