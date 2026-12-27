import * as React from "react";

import { CallLayer } from "../src/ui/CallLayer";
import { CallOverlay } from "../src/ui/CallOverlay";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { ChatScreen } from "../src/screens/ChatScreen";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { callRuntimeFor } from "../src/calls/callScope";
import { createUnavailableNative } from "../src/calls/nativeBridges";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CALL_ID, FRIEND, FRIENDSHIP, ME } from "../test-support/fixtures";
import { FakeClock, incoming, ringing } from "../test-support/callFakes";
import { mountShimmed } from "../test-support/reactShim";
import { useLoaderData } from "../test-support/uiHarness";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => (jest.requireActual("../test-support/uiHarness") as typeof import("../test-support/uiHarness")).currentLoader(),
  messageFor: () => "failed",
}));

function findElement(node: unknown, match: (props: Record<string, unknown>, type: unknown) => boolean): React.ReactElement | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, match);
      if (found !== null) return found;
    }
    return null;
  }
  if (!React.isValidElement(node)) return null;
  const props = node.props as Record<string, unknown>;
  return match(props, node.type) ? node : findElement(props.children, match);
}
const later = () => new Promise((resolve) => setImmediate(resolve));

function layer(options: { acceptEnabled?: boolean } = {}) {
  const clock = new FakeClock();
  const block = jest.fn(async () => undefined);
  const scope = new SessionScope({ api: { block } as never, bus: new EventBus() });
  const native = createUnavailableNative({ guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never });
  const runtime = callRuntimeFor(scope, { selfId: ME, environment: "test", native, now: clock.now, setTimer: clock.setTimer, ...options })!;
  const friends = [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "sana" }] as never;
  const mount = mountShimmed(CallLayer, { scope, api: scope.api, friends, selfId: ME, environment: "test", native, now: clock.now, setTimer: clock.setTimer, ...options } as never);
  return { scope, runtime, clock, block, mount, bus: scope.bus };
}

describe("call layer", () => {
  test("renders nothing while there is no call", () => {
    expect(layer().mount.render()).toBeNull();
  });

  test("a ring on the session bus shows the overlay with the friend's handle and the displayed gen", () => {
    const t = layer({ acceptEnabled: true });
    t.bus.publish(ringing(incoming(t.clock)));
    const tree = t.mount.render();
    expect(React.isValidElement(tree) && tree.type).toBe(CallOverlay);
    const props = (tree as React.ReactElement).props as { model: { status: string; callId: string; gen: number; actions: { key: string }[] } };
    expect(props.model.status).toBe("sana is calling you");
    expect(props.model.callId).toBe(CALL_ID);
    expect(props.model.actions.map((a) => a.key)).toEqual(["accept", "decline"]);
  });

  test("pressing an action reaches the controller with the displayed gen", () => {
    const t = layer({ acceptEnabled: true });
    t.bus.publish(ringing(incoming(t.clock)));
    const tree = t.mount.render() as React.ReactElement;
    const hangUp = jest.spyOn(t.runtime.controller, "hangUp");
    const shownGen = (tree.props as { model: { gen: number } }).model.gen; // read BEFORE the press moves the controller on
    (tree.props as { onAction: (key: string) => void }).onAction("decline");
    expect(hangUp).toHaveBeenCalledWith(shownGen, CALL_ID);
  });

  test("the safety panel on the call blocks THROUGH the controller (call stops first), not around it", async () => {
    const t = layer({ acceptEnabled: true });
    t.bus.publish(ringing(incoming(t.clock)));
    const tree = t.mount.render() as React.ReactElement;
    const safety = (tree.props as { safety: React.ReactElement }).safety;
    expect(safety.type).toBe(SafetyPanel);
    const props = safety.props as { target: { accountId: string; context: string; callId: string }; blockPeer: (id: string) => Promise<"ok" | "failed"> };
    expect(props.target).toEqual({ accountId: FRIEND, context: "call", callId: CALL_ID });
    await expect(props.blockPeer(FRIEND)).resolves.toBe("ok");
    expect(t.runtime.controller.snapshot()).toMatchObject({ phase: "ended", endedReason: "blocked" });
    expect(t.block).toHaveBeenCalledTimes(1);
  });

  test("with Accept off the overlay offers only Decline and says why", () => {
    const t = layer();
    t.bus.publish(ringing(incoming(t.clock)));
    const model = ((t.mount.render() as React.ReactElement).props as { model: { actions: { key: string }[]; note: string | null } }).model;
    expect(model.actions.map((a) => a.key)).toEqual(["decline"]);
    expect(model.note).toMatch(/isn't available/);
  });

  test("after a block the overlay offers no further Block or Report", async () => {
    const t = layer({ acceptEnabled: true });
    t.bus.publish(ringing(incoming(t.clock)));
    await t.runtime.controller.blockPeer(FRIEND);
    expect(((t.mount.render() as React.ReactElement).props as { safety: unknown }).safety).toBeNull();
  });

  test("an unknown peer handle falls back to a neutral label", () => {
    const t = layer();
    const empty = mountShimmed(CallLayer, { scope: t.scope, api: t.scope.api, friends: [], selfId: ME, environment: "test", native: undefined, now: t.clock.now, setTimer: t.clock.setTimer } as never);
    t.bus.publish(ringing(incoming(t.clock)));
    const props = (empty.render() as React.ReactElement).props as { model: { status: string } };
    expect(props.model.status).toBe("Your friend is calling you");
  });
});

describe("SafetyPanel Block routing", () => {
  const press = (tree: unknown, label: string) => (findElement(tree, (p) => p.label === label)!.props as { onPress: () => void }).onPress();

  function panel(blockPeer?: jest.Mock) {
    const api = { block: jest.fn(async () => undefined), report: jest.fn() };
    const onBlocked = jest.fn();
    const onBlockFailed = jest.fn();
    const mount = mountShimmed(SafetyPanel, { api, target: { accountId: FRIEND, context: "call" }, onBlocked, onBlockFailed, ...(blockPeer === undefined ? {} : { blockPeer }) } as never);
    return { api, onBlocked, onBlockFailed, mount };
  }

  test("with a controller blockPeer, Block uses it and never the raw request", async () => {
    const blockPeer = jest.fn(async () => "ok" as const);
    const p = panel(blockPeer);
    press(p.mount.render(), "Block");
    await later();
    expect(blockPeer).toHaveBeenCalledWith(FRIEND);
    expect(p.api.block).not.toHaveBeenCalled();
    expect(p.onBlocked).toHaveBeenCalledTimes(1);
  });

  test("a failed controller block does not report blocked and says so", async () => {
    const p = panel(jest.fn(async () => "failed" as const));
    press(p.mount.render(), "Block");
    await later();
    expect(p.onBlocked).not.toHaveBeenCalled();
    expect(p.onBlockFailed).toHaveBeenCalledTimes(1);
    const notice = findElement(p.mount.render(), (props) => props.tone === undefined && typeof props.text === "string" && props.text !== "")!;
    expect(String((notice.props as { text: string }).text)).toMatch(/block/i);
  });

  test("without a controller the original block path is unchanged", async () => {
    const p = panel();
    press(p.mount.render(), "Block");
    await later();
    expect(p.api.block).toHaveBeenCalledWith({ accountId: FRIEND });
    expect(p.onBlocked).toHaveBeenCalledTimes(1);
  });
});

describe("screens pass the controller's block and the optional Call button", () => {
  const chatProps = (extra: object) => ({
    api: {},
    me: ME,
    friendship: { id: FRIENDSHIP, friend: FRIEND, friendHandle: "sana" },
    bus: { subscribe: () => () => undefined },
    onBack: jest.fn(),
    onBlocked: jest.fn(),
    ...extra,
  });

  test("chat: blockPeer reaches the safety panel, and a Call button exists only with onCall", () => {
    useLoaderData([]);
    const blockPeer = jest.fn();
    const onCall = jest.fn();
    const without = mountShimmed(ChatScreen, chatProps({ blockPeer }) as never).render();
    expect(findElement(without, (p) => p.label === "Call")).toBeNull();
    expect((findElement(without, (_p, type) => type === SafetyPanel)!.props as { blockPeer: unknown }).blockPeer).toBe(blockPeer);
    const withCall = mountShimmed(ChatScreen, chatProps({ blockPeer, onCall }) as never).render();
    (findElement(withCall, (p) => p.label === "Call")!.props as { onPress: () => void }).onPress();
    expect(onCall).toHaveBeenCalledTimes(1);
  });

  test("profile: blockPeer reaches the safety panel", () => {
    const blockPeer = jest.fn();
    const tree = mountShimmed(ProfileScreen, { api: { getProfile: () => new Promise(() => undefined) }, profile: { accountId: FRIEND, handle: "sana", languages: [], interests: [] }, own: null, onBack: jest.fn(), blockPeer } as never).render();
    expect((findElement(tree, (_p, type) => type === SafetyPanel)!.props as { blockPeer: unknown }).blockPeer).toBe(blockPeer);
  });
});

describe("call overlay controls", () => {
  test("each action button calls onAction with its key; the safety panel is rendered", () => {
    const onAction = jest.fn();
    const safety = React.createElement("safety-panel");
    const model = { gen: 1, callId: CALL_ID, peerId: FRIEND, title: "sana", status: "x", note: null, showSafety: true, actions: [{ key: "accept", label: "Accept", kind: "primary" }, { key: "decline", label: "Decline", kind: "danger" }] };
    const tree = CallOverlay({ model, onAction, safety } as never);
    for (const [label, key] of [["Accept", "accept"], ["Decline", "decline"]] as const) {
      (findElement(tree, (p) => p.label === label)!.props as { onPress: () => void }).onPress();
      expect(onAction).toHaveBeenLastCalledWith(key);
    }
    expect(findElement(tree, (_p, type) => type === "safety-panel")).not.toBeNull();
  });
});
