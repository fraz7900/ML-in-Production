/**
 * T-041 S5d, Opus review round 1: the REAL SignedInApp, useLoader, SessionScope, controller and CallLayer under the REAL
 * React reconciler (no hook shim). Only the network is faked: the socket's callbacks and the ApiClient's methods.
 */
import * as React from "react";
import { createRoot } from "test-renderer";

import { ApiError } from "../src/api/errors";
import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { CALL_B, FRIEND, FRIENDSHIP, ME, OTHER, OTHER_FRIENDSHIP, callEvent, endedEvent, ringing } from "../test-support/callFakes";
import { makeCall } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
const socket: { onEvent: ((event: unknown) => void) | null } = { onEvent: null };
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: { onEvent: (event: unknown) => void }) => {
    socket.onEvent = options.onEvent;
    return () => undefined;
  },
}));

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const sam = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "sam", createdAt: "2026-12-01T00:00:00.000Z" };
const ali = { id: OTHER_FRIENDSHIP, friend: OTHER, friendHandle: "ali", createdAt: "2026-12-01T00:00:00.000Z" };
type Item = typeof sam;

async function mountApp(options: { friends: Item[] | "fails"; strict?: boolean }) {
  const server = { friends: options.friends as Item[] | "fails" };
  const blocks: { resolve: () => void }[] = [];
  const api = {
    listFriends: jest.fn(async () => {
      if (server.friends === "fails") throw new ApiError("network", 0);
      return { items: server.friends };
    }),
    getCatalog: jest.fn(async () => ({ interests: [], languages: [] })),
    getMyProfile: jest.fn(async () => ({ handle: "me", interests: [], languages: [] })),
    getProfile: jest.fn(async () => {
      throw new Error("unexpected profile read");
    }),
    listMessages: jest.fn(async () => ({ items: [] })),
    block: jest.fn(() => new Promise<void>((resolve) => blocks.push({ resolve }))),
    forSession: () => api,
  } as never as { listFriends: jest.Mock; getProfile: jest.Mock };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  const props = { api, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope, environment: "test" };
  const root = createRoot();
  const app = React.createElement(SignedInApp, props as never);
  const act = async (run: () => void) =>
    React.act(async () => {
      run();
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });
  await act(() => root.render(options.strict === true ? React.createElement(React.StrictMode, null, app) : app));
  type Node = { type: string; props: Record<string, never>; children: (Node | string)[] };
  const all = () => root.container.queryAll(() => true) as never as Node[];
  const textOf = (node: Node | string): string => (typeof node === "string" ? node : node.children.map(textOf).join(""));
  const overlay = () => all().find((node) => node.props.accessibilityViewIsModal === true) ?? null;
  const title = () => {
    const shown = overlay();
    return shown === null ? null : textOf(shown.children[0]!);
  };
  const press = (label: string) => {
    const found = all().filter((node) => typeof node.props.onClick === "function" && textOf(node) === label)[0];
    if (found === undefined) throw new Error(`no control "${label}"`);
    return act(() => (found.props.onClick as (event: unknown) => void)({ persist: () => undefined, nativeEvent: {}, stopPropagation: () => undefined }));
  };
  const event = (value: unknown) => act(() => socket.onEvent!(value));
  /** What the server does when somebody else accepted a friend request: the app's own ordinary friend list reload. */
  const unrelatedReload = () => event({ type: "friend.request.updated", request: { status: "accepted" } });
  const controller = callRuntimeFor(scope, { selfId: ME, environment: "test" })!.controller;
  return { api, server, blocks, act, title, press, event, unrelatedReload, controller, overlay, textOf };
}

const ring = (overrides = {}) =>
  ringing(makeCall({ caller: FRIEND, callee: ME, createdAt: new Date().toISOString(), ringExpiresAt: new Date(Date.now() + 60_000).toISOString(), ...overrides }) as never);

describe("control: the kept name in the real app", () => {
  test.each([false, true])("no remount (strict mode %s): sam stays sam after the list lost him, ringing and ended", async (strict) => {
    const t = await mountApp({ friends: [sam, ali], strict });
    await t.event(ring());
    expect(t.title()).toBe("sam");
    t.server.friends = [ali];
    await t.unrelatedReload();
    expect(t.title()).toBe("sam");
    await t.event(endedEvent());
    expect(t.title()).toBe("sam");
    expect(t.controller.snapshot().phase).toBe("ended");
  });

  test("a list that fails at first, then arrives; then fails again: the name comes and stays", async () => {
    const t = await mountApp({ friends: "fails" });
    await t.event(ring());
    expect(t.title()).toBe("Your friend");
    t.server.friends = [sam];
    await t.unrelatedReload();
    expect(t.title()).toBe("sam");
    t.server.friends = "fails";
    await t.unrelatedReload();
    expect(t.title()).toBe("sam");
  });
});

describe("the call layer is mounted again while the same call is shown", () => {
  test("A: from a chat to the tabs under the call screen (Android screen reader, hardware keyboard)", async () => {
    const t = await mountApp({ friends: [sam, ali] });
    await t.press("ali");
    await t.event(ring());
    expect(t.title()).toBe("sam");
    t.server.friends = [ali]; // sam blocks
    await t.event(callEvent("call.cancelled"));
    await t.unrelatedReload();
    expect(t.title()).toBe("sam");
    await t.press("Back");
    expect(t.overlay()).not.toBeNull();
    expect(t.title()).toBe("sam");
  });

  test.each([
    ["control, no block", false],
    ["A2, sam blocks, no third person involved", true],
  ])("leave a chat, then open another, under the call screen: %s", async (_name, blocked) => {
    const t = await mountApp({ friends: [sam, ali] });
    await t.press("ali");
    await t.event(ring());
    if (blocked) t.server.friends = [ali];
    await t.event(callEvent("call.cancelled"));
    await t.press("Back"); // reloads the list
    expect(t.title()).toBe("sam");
    await t.press("ali");
    expect(t.overlay()).not.toBeNull();
    expect(t.title()).toBe("sam");
  });

  test("B: touch only: a Block of somebody else, pressed in the chat before the ring, is answered during the call", async () => {
    const t = await mountApp({ friends: [sam, ali] });
    await t.press("ali");
    await t.press("Block"); // ali; the request stays open
    await t.event(ring());
    expect(t.title()).toBe("sam");
    t.server.friends = []; // sam blocks; ali is blocked too
    await t.event({ type: "block.applied", accountId: OTHER }); // the app's own reload, before the reply
    expect(t.title()).toBe("sam");
    await t.act(() => t.blocks[0]!.resolve());
    expect(t.overlay()).not.toBeNull();
    expect(t.title()).toBe("sam");
  });

  test("B2: the same, with the reply before the reload: the old list is still there and the name survives", async () => {
    const t = await mountApp({ friends: [sam, ali] });
    await t.press("ali");
    await t.press("Block");
    await t.event(ring());
    t.server.friends = [];
    await t.act(() => t.blocks[0]!.resolve());
    expect(t.title()).toBe("sam");
  });
});

describe("test 12 in the place where the app really reloads the friend list", () => {
  test.each([
    ["call.ended", () => endedEvent()],
    ["call.declined", () => callEvent("call.declined")],
    ["call.cancelled", () => callEvent("call.cancelled")],
  ])("%s reads neither the friend list nor a profile", async (_name, make) => {
    const t = await mountApp({ friends: [sam] });
    await t.event(ring());
    const before = t.api.listFriends.mock.calls.length;
    await t.event(make());
    expect(t.controller.snapshot().phase).toBe("ended");
    expect(t.api.listFriends.mock.calls.length).toBe(before);
    expect(t.api.getProfile).not.toHaveBeenCalled();
  });
});

test("two calls one after the other: the second person's name, never the first", async () => {
  const t = await mountApp({ friends: [sam] });
  await t.event(ring());
  await t.event(endedEvent());
  await t.event(ring({ id: CALL_B, caller: OTHER, friendshipId: OTHER_FRIENDSHIP }));
  expect(t.title()).toBe("Your friend");
});
