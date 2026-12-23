/**
 * T-041 S5d, Opus review round 2, at 28ba52a5. The REAL SignedInApp, useLoader, SessionScope, controller and CallLayer
 * under the REAL React reconciler. Only the network is faked. Needs jest.config.js next to it (one copy of react).
 */
import * as React from "react";
import { AppState } from "react-native";
import { createRoot } from "test-renderer";

import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { FRIEND, FRIENDSHIP, ME, OTHER, OTHER_FRIENDSHIP, callEvent, endedEvent, ringing } from "../test-support/callFakes";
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
type Node = { type: string; props: Record<string, never>; children: (Node | string)[] };

const listeners = { live: 0, added: 0 };
beforeEach(() => {
  listeners.live = 0;
  listeners.added = 0;
  jest.spyOn(AppState, "addEventListener").mockImplementation((() => {
    listeners.live += 1;
    listeners.added += 1;
    return { remove: () => void (listeners.live -= 1) };
  }) as never);
});

async function mountApp(friends: Item[]) {
  const server = { friends };
  const blocks: { resolve: () => void; reject: (error: unknown) => void }[] = [];
  const api = {
    listFriends: jest.fn(async () => ({ items: server.friends })),
    getCatalog: jest.fn(async () => ({ interests: [], languages: [] })),
    getMyProfile: jest.fn(async () => ({ handle: "me", interests: [], languages: [] })),
    getProfile: jest.fn(async () => {
      throw new Error("unexpected profile read");
    }),
    listMessages: jest.fn(async () => ({ items: [] })),
    block: jest.fn(() => new Promise<void>((resolve, reject) => blocks.push({ resolve, reject }))),
    forSession: () => api,
  } as never as { listFriends: jest.Mock };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  const props = { api, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope, environment: "test" };
  const root = createRoot();
  const act = async (run: () => void) =>
    React.act(async () => {
      run();
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    });
  const show = () => act(() => root.render(React.createElement(SignedInApp, props as never)));
  const takeDown = () => act(() => root.render(React.createElement(React.Fragment)));
  await show();
  const all = () => root.container.queryAll(() => true) as never as Node[];
  const within = (node: Node): Node[] => [node, ...node.children.flatMap((child) => (typeof child === "string" ? [] : within(child)))];
  const textOf = (node: Node | string): string => (typeof node === "string" ? node : node.children.map(textOf).join(""));
  const overlay = () => all().find((node) => node.props.accessibilityViewIsModal === true) ?? null;
  const title = () => {
    const shown = overlay();
    return shown === null ? null : textOf(shown.children[0]!);
  };
  const overlayText = () => (overlay() === null ? "" : textOf(overlay()!));
  const pressIn = (nodes: Node[], label: string) => {
    const found = nodes.find((node) => typeof node.props.onClick === "function" && textOf(node) === label);
    if (found === undefined) throw new Error(`no control "${label}"`);
    return act(() => (found.props.onClick as (event: unknown) => void)({ persist: () => undefined, nativeEvent: {}, stopPropagation: () => undefined }));
  };
  const press = (label: string) => pressIn(all(), label);
  const pressOverlay = (label: string) => pressIn(within(overlay()!), label);
  const event = (value: unknown) => act(() => socket.onEvent!(value));
  const controller = callRuntimeFor(scope, { selfId: ME, environment: "test" })!.controller;
  return { api, server, blocks, act, show, takeDown, title, overlayText, press, pressOverlay, event, controller };
}

const ring = () =>
  ringing(makeCall({ caller: FRIEND, callee: ME, createdAt: new Date().toISOString(), ringExpiresAt: new Date(Date.now() + 60_000).toISOString() }) as never);

describe("the kept layer does no harm", () => {
  test("one foreground listener, however often a chat opens and closes; none is left after the app is gone", async () => {
    const t = await mountApp([sam, ali]);
    const before = listeners.live;
    await t.press("ali");
    await t.press("Back");
    await t.press("ali");
    expect(listeners.live).toBe(before);
    expect(listeners.added).toBe(before); // never registered anew
    await t.takeDown();
    expect(listeners.live).toBe(0);
  });

  test("a failed Block of sam on the call screen: the notice stays when the chat below closes, and is gone at the next call", async () => {
    const t = await mountApp([sam, ali]);
    await t.press("ali");
    await t.event(ring());
    await t.pressOverlay("Block");
    await t.act(() => t.blocks[0]!.reject(new Error("offline")));
    expect(t.overlayText()).toContain("Couldn't block this person");
    await t.press("Back");
    expect(t.overlayText()).toContain("Couldn't block this person");
    await t.event(ringing(makeCall({ id: "call_EEEEEEEEEEEEEEEEEEEEEE", caller: OTHER, callee: ME, friendshipId: OTHER_FRIENDSHIP, createdAt: new Date().toISOString(), ringExpiresAt: new Date(Date.now() + 60_000).toISOString() } as never) as never));
    expect(t.title()).toBe("ali");
    expect(t.overlayText()).not.toContain("Couldn't block this person");
  });
});

/**
 * The scope and its call live longer than the screen as soon as T-033 S3c (appOwner.ts, D-342) is merged: AppRoot then
 * shows the same scope again after it was taken down. At 28ba52a5 AppRoot opens a new scope instead (next file).
 */
describe("the whole screen is built anew for the SAME scope during a call (T-033 S3c)", () => {
  test.each([
    ["control: sam hangs up", false],
    ["sam blocks", true],
  ])("%s: still sam", async (_name, blocked) => {
    const t = await mountApp([sam, ali]);
    await t.event(ring());
    expect(t.title()).toBe("sam");
    if (blocked) t.server.friends = [ali];
    await t.event(callEvent("call.cancelled"));
    expect(t.title()).toBe("sam");
    await t.takeDown();
    await t.show();
    expect(t.title()).toBe("sam");
  });
});

describe("where the loader answers later, as in the app", () => {
  test("ali's chat closes first, the reload comes after: the title at every drawing", async () => {
    const t = await mountApp([sam, ali]);
    await t.press("ali");
    await t.press("Block");
    await t.event(ring());
    let answer!: () => void;
    t.api.listFriends.mockImplementationOnce(() => new Promise((resolve) => (answer = () => resolve({ items: [] }))));
    await t.act(() => t.blocks[0]!.resolve());
    expect(t.title()).toBe("sam"); // the chat is closed, the old list is still there
    await t.act(() => answer());
    expect(t.title()).toBe("sam"); // the new list has no sam
    await t.event(endedEvent());
    expect(t.title()).toBe("sam");
  });
});
