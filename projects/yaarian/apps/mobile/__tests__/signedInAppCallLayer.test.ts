import * as React from "react";

import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { ChatScreen } from "../src/screens/ChatScreen";
import { FriendsScreen } from "../src/screens/FriendsScreen";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer, type CallLayerProps } from "../src/ui/CallLayer";
import { FRIEND, FRIENDSHIP, FakeClock, ME, OTHER, OTHER_FRIENDSHIP, callEvent, endedEvent, incoming, ringing } from "../test-support/callFakes";
import { mountShimmed } from "../test-support/reactShim";
import { sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
const socket: { onEvent: ((event: unknown) => void) | null } = { onEvent: null };
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: { onEvent: (event: unknown) => void }) => {
    socket.onEvent = options.onEvent;
    return () => undefined;
  },
}));

type LoaderBox = { data: unknown; loading: boolean; error: string | null; errorCode: string | null; reload: jest.Mock; set: jest.Mock };
const mockLoaders: { items: LoaderBox[]; cursor: number } = { items: [], cursor: 0 };
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => mockLoaders.items[mockLoaders.cursor++ % mockLoaders.items.length]!,
  messageFor: () => "failed",
}));

interface Segment {
  readonly type: unknown;
  readonly slot: string;
}

/**
 * React keeps a mounted component only when every element from root to target keeps the same `type` and slot:
 * its explicit `key` when present, or its sibling index counting `null` and `false` as places.
 */
function findCallLayer(node: unknown, path?: readonly Segment[]): { path: Segment[]; props: CallLayerProps } | null {
  if (!React.isValidElement(node)) return null;
  const self: Segment = { type: node.type, slot: node.key !== null ? `key:${node.key}` : path === undefined ? "root" : "idx:0" };
  const here = path === undefined ? [self] : [...path];
  const props = node.props as Record<string, unknown>;
  if (node.type === CallLayer) return { path: here, props: props as unknown as CallLayerProps };
  const raw = props.children === undefined ? [] : Array.isArray(props.children) ? props.children : [props.children];
  for (let index = 0; index < raw.length; index += 1) {
    const child = raw[index];
    if (!React.isValidElement(child)) continue;
    const slot = child.key !== null ? `key:${child.key}` : `idx:${index}`;
    const found = findCallLayer(child, [...here, { type: child.type, slot }]);
    if (found !== null) return found;
  }
  return null;
}

function samePath(a: readonly Segment[], b: readonly Segment[]): boolean {
  return a.length === b.length && a.every((seg, i) => seg.type === b[i]!.type && seg.slot === b[i]!.slot);
}

function findByType<P>(node: unknown, target: unknown): React.ReactElement<P> | null {
  if (!React.isValidElement(node)) return null;
  if (node.type === target) return node as React.ReactElement<P>;
  const children = (node.props as Record<string, unknown>).children;
  const raw = children === undefined ? [] : Array.isArray(children) ? children : [children];
  for (const child of raw) {
    const found = findByType<P>(child, target);
    if (found !== null) return found;
  }
  return null;
}

const sam = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "sam", createdAt: "2026-12-01T00:00:00.000Z" };
const ali = { id: OTHER_FRIENDSHIP, friend: OTHER, friendHandle: "ali", createdAt: "2026-12-01T00:00:00.000Z" };

function mountApp(initialFriends: (typeof sam)[], extra: { callsOut?: boolean } = {}) {
  const clock = new FakeClock();
  const server = { friends: initialFriends };
  const friendsLoader: LoaderBox = {
    data: { items: server.friends },
    loading: false,
    error: null,
    errorCode: null,
    reload: jest.fn(() => {
      friendsLoader.data = { items: server.friends };
    }),
    set: jest.fn(),
  };
  mockLoaders.items = [
    friendsLoader,
    { data: { interests: [], languages: [] }, loading: false, error: null, errorCode: null, reload: jest.fn(), set: jest.fn() },
    { data: { handle: "me", interests: [], languages: [] }, loading: false, error: null, errorCode: null, reload: jest.fn(), set: jest.fn() },
  ];
  mockLoaders.cursor = 0;
  socket.onEvent = null;
  const api = {
    listFriends: jest.fn(async () => ({ items: server.friends })),
    getProfile: jest.fn(async () => {
      throw new Error("unexpected profile read");
    }),
    block: jest.fn(async () => undefined),
    forSession: () => api,
  };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
  const controller = callRuntimeFor(scope, options)!.controller;
  const app = mountShimmed(SignedInApp, { api, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope, environment: "test", ...extra } as never);

  let layerPath: Segment[] | null = null;
  let layerProps: CallLayerProps | null = null;
  let layerMount: { render: () => unknown } | null = null;
  let remounts = 0;

  const render = () => {
    mockLoaders.cursor = 0;
    const tree = app.render();
    const found = findCallLayer(tree);
    if (found === null) {
      layerPath = null;
      layerProps = null;
      layerMount = null;
      return { tree, overlay: null };
    }
    if (layerPath === null || !samePath(layerPath, found.path)) {
      layerPath = found.path;
      layerProps = { ...found.props };
      layerMount = mountShimmed(CallLayer, layerProps);
      remounts += 1;
    } else {
      Object.assign(layerProps!, found.props);
    }
    return { tree, overlay: layerMount!.render() as React.ReactElement<{ model: { title: string } }> | null };
  };

  const title = () => render().overlay?.props.model.title ?? null;
  const event = (value: unknown) => {
    socket.onEvent!(value);
    return render();
  };
  const openAli = () => {
    findByType<{ onOpen: (f: typeof ali) => void }>(render().tree, FriendsScreen)!.props.onOpen(ali);
    return render();
  };
  const leaveChat = () => {
    findByType<{ onBack: () => void }>(render().tree, ChatScreen)!.props.onBack();
    return render();
  };
  const blockedInChat = () => {
    findByType<{ onBlocked: () => void }>(render().tree, ChatScreen)!.props.onBlocked();
    return render();
  };
  render();
  const unrelatedReload = () => event({ type: "friend.request.updated", request: { status: "accepted" } });
  return { clock, server, friendsLoader, api, controller, render, title, event, openAli, leaveChat, blockedInChat, unrelatedReload, remounts: () => remounts };
}

const ring = () => ringing(incoming(new FakeClock()));

describe("SignedInApp keeps the CallLayer instance across chat open and close (F-T-041-1001)", () => {
  test("control: redraw without changing view keeps the instance and the name", () => {
    const t = mountApp([sam, ali]);
    t.event(ring());
    expect(t.title()).toBe("sam");
    const count = t.remounts();
    t.server.friends = [ali];
    t.unrelatedReload();
    expect(t.remounts()).toBe(count);
    expect(t.title()).toBe("sam");
    t.event(endedEvent());
    expect(t.title()).toBe("sam");
  });

  test("A: closing a chat under the call screen after sam blocks keeps sam", () => {
    const t = mountApp([sam, ali]);
    t.openAli();
    t.event(ring());
    expect(t.title()).toBe("sam");
    t.server.friends = [ali];
    t.event(callEvent("call.cancelled"));
    t.unrelatedReload();
    expect(t.title()).toBe("sam");
    t.leaveChat();
    expect(t.title()).toBe("sam");
  });

  test.each([
    ["control, no block", false],
    ["A2, sam blocks", true],
  ])("leave a chat and open it again under the call screen: %s", (_label, blocked) => {
    const t = mountApp([sam, ali]);
    t.openAli();
    t.event(ring());
    if (blocked) t.server.friends = [ali];
    t.event(callEvent("call.cancelled"));
    t.leaveChat();
    expect(t.title()).toBe("sam");
    t.openAli();
    expect(t.title()).toBe("sam");
  });

  test("B: ali blocked in chat (reload before chat closes) keeps sam", () => {
    const t = mountApp([sam, ali]);
    t.openAli();
    t.event(ring());
    expect(t.title()).toBe("sam");
    t.server.friends = [];
    t.event({ type: "block.applied", accountId: OTHER });
    expect(t.title()).toBe("sam");
    t.blockedInChat();
    expect(t.title()).toBe("sam");
  });

  test("B2: ali blocked in chat (chat closes and the list is already new in the same drawing) keeps sam", () => {
    const t = mountApp([sam, ali]);
    t.openAli();
    t.event(ring());
    t.server.friends = [];
    t.blockedInChat();
    expect(t.title()).toBe("sam");
  });
});

describe("SignedInApp onEvent reloads neither friends nor profile on call end (F-T-041-1002)", () => {
  test.each([
    ["call.ended", () => endedEvent()],
    ["call.declined", () => callEvent("call.declined")],
    ["call.cancelled", () => callEvent("call.cancelled")],
  ] as const)("%s triggers no friend-list reload and no profile read", (_name, makeEvent) => {
    const t = mountApp([sam]);
    t.event(ring());
    const before = t.friendsLoader.reload.mock.calls.length;
    t.event(makeEvent());
    expect(t.controller.snapshot().phase).toBe("ended");
    expect(t.friendsLoader.reload.mock.calls.length).toBe(before);
    expect(t.api.getProfile).not.toHaveBeenCalled();
  });

  test("positive control: accepted friend request and block.applied do reload the friend list", () => {
    const t = mountApp([sam]);
    t.render();
    const before = t.friendsLoader.reload.mock.calls.length;
    t.unrelatedReload();
    expect(t.friendsLoader.reload.mock.calls.length).toBe(before + 1);
    t.event({ type: "block.applied", accountId: FRIEND });
    expect(t.friendsLoader.reload.mock.calls.length).toBe(before + 2);
  });
});

test.each([true, false])("the call's screen is told whether it is out of reach (F-T-052-135): %s", (callsOut) => {
  const t = mountApp([sam], { callsOut });
  const overlay = t.event(ring()).overlay!.props as unknown as { unreachable?: boolean };
  expect(overlay.unreachable).toBe(callsOut);
});

describe("SignedInApp draws the call before the profile is there (F-T-048-411)", () => {
  test.each(["internal", "not_found"])("a given-up ring is shown and can be closed, profile: %s", (errorCode) => {
    const t = mountApp([sam]);
    Object.assign(mockLoaders.items[2]!, { data: null, errorCode });
    t.event(ring());
    t.event(callEvent("call.cancelled"));
    expect(t.title()).toBe("sam");
  });
});
