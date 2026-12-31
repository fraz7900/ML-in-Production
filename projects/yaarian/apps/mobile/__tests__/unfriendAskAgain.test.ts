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

async function profile(requests: unknown[], friends: () => Promise<{ items: unknown[] }>) {
  const listFriends = jest.fn(friends);
  const api = {
    getProfile: () => Promise.resolve(CARD),
    listFriendRequests: () => Promise.resolve({ items: requests }),
  } as unknown as ApiClient;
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
  return { shown, offered, again, listFriends, text: () => shown.text() };
}
const none = () => Promise.resolve({ items: [] });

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
});
