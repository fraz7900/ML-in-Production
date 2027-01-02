/** T-027: after a removal the old `accepted` request is still listed; only the friends list says who is a friend. */
import { mount } from "../test-support/realApp/mount"; // first: it settles which React the rest gets
import * as React from "react";

import type { Friendship } from "@yaarian/shared";

import type { ApiClient } from "../src/api/client";
import { MAX_LIST_ITEMS } from "../src/api/endpoints";
import { useLoader } from "../src/hooks/useLoader";
import { BLOCK_CHAT_TEXT } from "../src/viewmodel/block";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { DISCOVERY_LABELS } from "../src/viewmodel/labels";
import { removeFriend } from "../src/viewmodel/unfriend";
import { FRIEND, FRIENDSHIP, ME, makeRequest } from "../test-support/fixtures";

const CARD = { accountId: FRIEND, handle: "calm_fox", interests: ["music"], languages: ["en"] };
const OLD = makeRequest({ status: "accepted" });
const CONNECTED = "You're already connected, or a request is open. Look under Requests and Chats.";
const THEY_ASKED = "They've already asked you. Answer under Requests.";
const I_ASKED = "You've sent a request. You'll be friends when they accept.";
const FOX = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };

const EVENT = { nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined };

// One fake clock for the whole file: React's scheduler keeps the first one that it saw.
beforeAll(() => void jest.useFakeTimers());

/** `shared` is the api of an earlier visit: what the app remembers is kept under it. */
async function profile(requests: unknown[], friends: () => Promise<{ items: unknown[] }>, before: (api: ApiClient) => void = () => undefined, shared?: ApiClient) {
  const listFriends = jest.fn(friends);
  const api = shared ?? ({
    getProfile: () => Promise.resolve(CARD),
    listFriendRequests: () => Promise.resolve({ items: requests }),
  } as unknown as ApiClient);
  before(api);
  let resync: () => void = () => undefined;
  /** The session's friends as SignedInApp keeps and numbers them. */
  function Host() {
    const [resyncs, setResyncs] = React.useState(0);
    const asked = React.useRef(0);
    const answered = React.useRef(0);
    const list = useLoader(() => {
      const at = ++asked.current;
      return listFriends().then((reply) => {
        if (at > answered.current) answered.current = at;
        return reply;
      });
    });
    resync = () => {
      setResyncs((n) => n + 1);
      list.reload({ silent: true });
    };
    const items = list.data?.items as Friendship[] | undefined;
    const session = {
      items, full: (items?.length ?? 0) >= MAX_LIST_ITEMS, asked: () => asked.current, answered: answered.current,
      reload: () => list.reload({ silent: true }),
    };
    return React.createElement(ProfileScreen, { api, profile: CARD as never, own: CARD as never, onBack: jest.fn(), resyncs, friends: session });
  }
  const shown = mount(React.createElement(Host));
  await shown.pass(50);
  const offered = () => shown.drawn().some(({ props }) => props["label"] === DISCOVERY_LABELS.sendRequest);
  const again = async () => {
    resync();
    await shown.pass(50);
  };
  const block = async () => {
    shown.drawn().find((one) => one.words === "Block" && typeof one.props["onClick"] === "function")!.props["onClick"]!(EVENT as never);
    await shown.pass(50);
  };
  return { shown, offered, again, block, api, listFriends, text: () => shown.text() };
}
const none = () => Promise.resolve({ items: [] });
const down = () => Promise.reject(new Error("no"));
/** Asked after the friendship of FOX began; OLD_ONE is the request behind it. */
const LATER = { id: "freq_FFFFFFFFFFFFFFFFFFFFFF", createdAt: "2026-12-02T10:00:00.000Z" };
const OLD_ONE = makeRequest({ status: "accepted", createdAt: "2026-11-30T10:00:00.000Z" });

describe("an accepted request of a removed friendship", () => {
  it("does not stop a new request", async () => {
    const a = await profile([OLD], none);
    expect(a.offered()).toBe(true);
    expect(a.text()).not.toContain(CONNECTED);
    a.shown.unmount();
  });

  it.each([
    [makeRequest({ id: "freq_FFFFFFFFFFFFFFFFFFFFFF" }), THEY_ASKED],
    [makeRequest({ id: "freq_FFFFFFFFFFFFFFFFFFFFFF", from: ME, to: FRIEND }), I_ASKED],
  ])("still shows a newer pending request", async (pending, said) => {
    const a = await profile([pending, OLD], none);
    expect(a.text()).toContain(said);
    expect(a.offered()).toBe(false);
    a.shown.unmount();
  });

  it("counts when the friends list holds that person", async () => {
    const a = await profile([OLD], () => Promise.resolve({ items: [FOX] }));
    expect(a.text()).toContain(CONNECTED);
    expect(a.offered()).toBe(false);
    a.shown.unmount();
  });

  it("counts when the friends list cannot be read or is full", async () => {
    const full = Array.from({ length: MAX_LIST_ITEMS }, () => ({ ...FOX, friend: ME }));
    for (const friends of [() => Promise.reject(new Error("no")), () => Promise.resolve({ items: full })]) {
      const a = await profile([OLD], friends);
      expect(a.text()).toContain(CONNECTED);
      expect(a.offered()).toBe(false);
      a.shown.unmount();
    }
  });

  it("changes nothing when its answer comes after a newer one", async () => {
    let release!: () => void;
    let reads = 0;
    const a = await profile([OLD], () => {
      reads += 1;
      if (reads > 1) return Promise.resolve({ items: [FOX] });
      return new Promise((resolve) => (release = () => resolve({ items: [] })));
    });
    await a.again();
    expect(a.text()).toContain(CONNECTED);
    release();
    await a.shown.pass(50);
    expect(a.text()).toContain(CONNECTED);
    expect(a.offered()).toBe(false);
    a.shown.unmount();
  });

  it("does not call them a friend again from an answer that comes late", async () => {
    let release!: () => void;
    let reads = 0;
    const a = await profile([OLD], () => {
      reads += 1;
      if (reads > 1) return none();
      return new Promise((resolve) => (release = () => resolve({ items: [FOX] })));
    });
    await a.again();
    expect(a.offered()).toBe(true);
    release();
    await a.shown.pass(50);
    expect(a.offered()).toBe(true);
    expect(a.text()).not.toContain(CONNECTED);
    a.shown.unmount();
  });

  it("reads the friends list again only when there is an accepted request", async () => {
    for (const [requests, reads] of [[[], 1], [[OLD], 2]] as const) {
      const a = await profile([...requests], none);
      expect(a.listFriends).toHaveBeenCalledTimes(reads);
      a.shown.unmount();
    }
  });

  // Round 1 of the review.
  const hanging = () => new Promise<{ items: unknown[] }>(() => undefined);

  it("345: offers nothing and warns about the chat while the list is not known", async () => {
    const a = await profile([OLD], hanging);
    expect(a.offered()).toBe(false);
    expect(a.text()).toContain(CONNECTED);
    a.shown.drawn().find((one) => one.words === "Block" && typeof one.props["onClick"] === "function")!.props["onClick"]!(EVENT as never);
    await a.shown.pass(50);
    expect(a.text()).toContain(BLOCK_CHAT_TEXT);
    a.shown.unmount();
  });

  it("345: says their waiting request at once", async () => {
    const a = await profile([OLD, makeRequest({ id: "freq_FFFFFFFFFFFFFFFFFFFFFF" })], hanging);
    expect(a.text()).toContain(THEY_ASKED);
    a.shown.unmount();
  });

  it("offers as before while the list is loading and nothing says they are a friend", async () => {
    const a = await profile([], hanging);
    expect(a.offered()).toBe(true);
    a.shown.unmount();
  });

  it("does not believe a read that began before the accepted request was seen", async () => {
    let release!: () => void;
    let reads = 0;
    const a = await profile([OLD], () => {
      reads += 1;
      return reads > 1 ? hanging() : new Promise((resolve) => (release = () => resolve({ items: [] })));
    });
    release();
    await a.shown.pass(50);
    expect(a.offered()).toBe(false);
    a.shown.unmount();
  });

  it.each([
    ["cannot be read", () => Promise.reject(new Error("no"))],
    ["is full", () => Promise.resolve({ items: Array.from({ length: MAX_LIST_ITEMS }, () => ({ ...FOX, friend: ME })) })],
  ])("asks for the list once more, not again and again, when it %s", async (_, friends) => {
    const a = await profile([OLD], friends);
    await a.shown.pass(60_000);
    expect(a.listFriends).toHaveBeenCalledTimes(2);
    await a.again(); // the Host's own reload is the third; the profile adds none
    expect(a.listFriends).toHaveBeenCalledTimes(3);
    a.shown.unmount();
  });

  it("367: does not offer to a friend whose accepted request is no longer listed", async () => {
    const a = await profile([], () => Promise.resolve({ items: [FOX] }));
    expect(a.offered()).toBe(false);
    expect(a.text()).toContain(CONNECTED);
    a.shown.unmount();
  });

  it.each([
    [makeRequest({ from: ME, to: FRIEND, status: "accepted" }), makeRequest({ id: "freq_FFFFFFFFFFFFFFFFFFFFFF", from: ME, to: FRIEND }), I_ASKED],
    [OLD, makeRequest({ id: "freq_FFFFFFFFFFFFFFFFFFFFFF" }), THEY_ASKED],
  ])("347: an older accepted request listed first hides no newer one", async (old, pending, said) => {
    const a = await profile([old, pending], none);
    expect(a.text()).toContain(said);
    expect(a.offered()).toBe(false);
    a.shown.unmount();
  });

  // Round 2 of the review.
  it("381, 391: an older list cannot deny a friend who has accepted since", async () => {
    let reads = 0;
    const requests: unknown[] = [makeRequest({ ...LATER, from: ME, to: FRIEND }), OLD_ONE];
    const a = await profile(requests, () => (++reads > 2 ? down() : none()));
    requests.splice(0, 1, makeRequest({ ...LATER, from: ME, to: FRIEND, status: "accepted" }));
    await a.again();
    expect(a.offered()).toBe(false);
    await a.block();
    expect(a.text()).toContain(BLOCK_CHAT_TEXT);
    a.shown.unmount();
  });

  it("392: the list is read once for a listed person too, who may have removed me", async () => {
    let reads = 0;
    const a = await profile([], () => Promise.resolve({ items: ++reads > 1 ? [] : [FOX] }), (api) => {
      // The requests answer after the list, so the person is listed when the accepted one is seen.
      api.listFriendRequests = () => new Promise((resolve) => setTimeout(() => resolve({ items: [OLD] }), 10));
    });
    expect(a.offered()).toBe(true);
    await a.shown.pass(60_000);
    expect(a.listFriends).toHaveBeenCalledTimes(2); // 447: once for the request, the first read included
    await a.again(); // the Host's own reload is the third; the same accepted request adds none
    expect(a.listFriends).toHaveBeenCalledTimes(3);
    a.shown.unmount();
  });

  it.each([
    ["their waiting", makeRequest(LATER), THEY_ASKED],
    ["my waiting", makeRequest({ ...LATER, from: ME, to: FRIEND }), I_ASKED],
    ["an accepted", makeRequest({ ...LATER, status: "accepted" }), CONNECTED],
    ["no", OLD_ONE, "You will send:"],
  ])("393: a late success leaves %s newer request, when the reads after it fail", async (_, row, said) => {
    let release!: () => void;
    let reads = 0;
    const a = await profile([row, OLD_ONE], () => (++reads > 1 ? down() : none()), (api) => {
      api.unfriend = () => new Promise<void>((done) => (release = done));
      removeFriend(api, api, FOX as never);
    });
    a.api.listFriendRequests = down;
    release();
    await a.shown.pass(50);
    expect(a.offered()).toBe(row === OLD_ONE);
    expect(a.text()).toContain(said);
    a.shown.unmount();
  });

  // Round 4 of the review (D-648).
  /** My removal is asked and not answered, the profile sees an accepted request, is closed, and then the 204 arrives. */
  async function lateSuccess(friends: () => Promise<{ items: unknown[] }>, request: unknown = OLD) {
    let release!: () => void;
    const a = await profile([request], friends, (api) => {
      api.unfriend = () => new Promise<void>((done) => (release = done));
      removeFriend(api, api, FOX as never);
    });
    a.shown.unmount();
    release();
    await a.shown.pass(50);
    return a.api;
  }

  it("482: a late success keeps a friendship seen since the removal began", async () => {
    const api = await lateSuccess(hanging);
    api.listFriendRequests = () => new Promise(() => undefined);
    const b = await profile([], hanging, undefined, api);
    expect(b.offered()).toBe(false);
    await b.block();
    expect(b.text()).toContain(BLOCK_CHAT_TEXT);
    b.shown.unmount();
  });

  it("434, a known and accepted limit: after a late success they still count as connected until the requests are read", async () => {
    const api = await lateSuccess(() => Promise.resolve({ items: [FOX] }), OLD_ONE);
    api.listFriendRequests = down;
    const b = await profile([], down, undefined, api);
    expect(b.offered()).toBe(false);
    expect(b.text()).toContain(CONNECTED);
    api.listFriendRequests = () => Promise.resolve({ items: [OLD_ONE] as never });
    await b.again();
    expect(b.offered()).toBe(true);
    b.shown.unmount();
  });
});
