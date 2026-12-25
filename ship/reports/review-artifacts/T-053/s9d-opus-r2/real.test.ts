// Review probes with React's own hooks and effects (react-reconciler over plain objects), at 7f0efd17.
import type { AccountId } from "@yaarian/shared";
import * as React from "react";
import { AccessibilityInfo, Keyboard } from "react-native";
import createReconciler from "react-reconciler";
import { DefaultEventPriority } from "react-reconciler/constants";

import { ApiError } from "../../projects/yaarian/apps/mobile/src/api/errors";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { SafetyPanel } from "../../projects/yaarian/apps/mobile/src/ui/ReportPanel";
import { Underneath } from "../../projects/yaarian/apps/mobile/src/ui/Underneath";
import { SafetyOutbox } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { FRIEND, ME } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { callRuntimeFor } from "../../projects/yaarian/apps/mobile/src/calls/callScope";
import { SessionScope } from "../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { CallLayer } from "../../projects/yaarian/apps/mobile/src/ui/CallLayer";
import { FakeClock, incoming, ringing } from "../../projects/yaarian/apps/mobile/test-support/callFakes";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

interface Host { type: string; props: Record<string, any>; children: (Host | string)[] }
const nothing = () => undefined;
const config: Record<string, unknown> = {
  supportsMutation: true, supportsPersistence: false, supportsHydration: false, isPrimaryRenderer: true, noTimeout: -1,
  scheduleTimeout: setTimeout, cancelTimeout: clearTimeout, supportsMicrotasks: true, scheduleMicrotask: queueMicrotask,
  createInstance: (type: string, props: Record<string, any>): Host => ({ type, props, children: [] }),
  createTextInstance: (text: string): Host => ({ type: "#text", props: { said: text }, children: [] }),
  commitTextUpdate: (host: Host, _old: string, text: string) => void (host.props = { said: text }),
  resetTextContent: nothing, hideInstance: nothing, unhideInstance: nothing, hideTextInstance: nothing, unhideTextInstance: nothing,
  appendInitialChild: (parent: Host, child: Host) => void parent.children.push(child),
  appendChild: (parent: Host, child: Host) => void parent.children.push(child),
  appendChildToContainer: (parent: Host, child: Host) => void parent.children.push(child),
  insertBefore: (parent: Host, child: Host, before: Host) => void parent.children.splice(parent.children.indexOf(before), 0, child),
  removeChild: (parent: Host, child: Host) => void parent.children.splice(parent.children.indexOf(child), 1),
  removeChildFromContainer: (parent: Host, child: Host) => void parent.children.splice(parent.children.indexOf(child), 1),
  commitUpdate: (host: Host, _type: string, _old: unknown, props: Record<string, any>) => void (host.props = props),
  finalizeInitialChildren: () => false, shouldSetTextContent: () => false, clearContainer: (host: Host) => void (host.children = []),
  getRootHostContext: () => ({}), getChildHostContext: (context: unknown) => context, getPublicInstance: (host: Host) => host,
  prepareForCommit: () => null, resetAfterCommit: nothing, preparePortalMount: nothing, detachDeletedInstance: nothing,
  setCurrentUpdatePriority: nothing, getCurrentUpdatePriority: () => DefaultEventPriority, resolveUpdatePriority: () => DefaultEventPriority,
  resolveEventType: () => null, resolveEventTimeStamp: () => -1.1, trackSchedulerEvent: nothing, shouldAttemptEagerTransition: () => false,
  requestPostPaintCallback: nothing, maySuspendCommit: () => false, maySuspendCommitOnUpdate: () => false, maySuspendCommitInSyncRender: () => false,
  preloadInstance: () => true, startSuspendingCommit: nothing, suspendInstance: nothing, waitForCommitToBeReady: () => null,
  NotPendingTransition: null, HostTransitionContext: React.createContext(null), resetFormInstance: nothing,
  beforeActiveInstanceBlur: nothing, afterActiveInstanceBlur: nothing, getInstanceFromNode: () => null, prepareScopeUpdate: nothing, getInstanceFromScope: () => null,
};
const reconciler = createReconciler(config as never) as any;

function mount(element: React.ReactElement) {
  const root: Host = { type: "root", props: {}, children: [] };
  const fail = (error: unknown) => { throw error; };
  const container = reconciler.createContainer(root, 1, null, false, null, "", fail, fail, fail, nothing, null);
  const render = (next: React.ReactElement) => {
    reconciler.updateContainerSync(next, container, null, null);
    reconciler.flushSyncWork();
    reconciler.flushPassiveEffects();
  };
  render(element);
  const all = (host: Host | string): Host[] => (typeof host === "string" ? [] : [host, ...host.children.flatMap(all)]);
  const words = (host: Host | string): string => (typeof host === "string" ? host : (host.props.said ?? host.children.map(words).join("")));
  return { render, hosts: () => all(root), text: () => words(root), words };
}
const turn = async () => {
  for (let n = 0; n < 5; n += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  reconciler.flushPassiveEffects();
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false; // this file lets React schedule by itself
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe("the keyboard closes when a call's screen comes (S9c)", () => {
  function app() {
    const dismiss = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => undefined);
    const clock = new FakeClock();
    const scope = new SessionScope({ api: { block: jest.fn(), report: jest.fn() } as never, bus: new EventBus() });
    const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
    const calls = callRuntimeFor(scope, options)!.controller;
    // As in SignedInApp: the call's layer is beside `Underneath`, not in it.
    const tree = (panel: boolean) =>
      React.createElement(
        React.Fragment, null,
        React.createElement(Underneath, { key: "u", calls, panel, children: "app" }),
        React.createElement(CallLayer, { key: "calls", scope, api: scope.api, friends: [], ...options }),
      );
    const ring = async () => {
      scope.bus.publish(ringing(incoming(clock)));
      await turn();
      expect(calls.snapshot().phase).toBe("incomingRinging");
    };
    return { dismiss, tree, ring };
  }

  it("a chat with its keyboard up, then a ring", async () => {
    const t = app();
    mount(t.tree(false));
    expect(t.dismiss).toHaveBeenCalledTimes(0);
    await t.ring();
    expect(t.dismiss).toHaveBeenCalledTimes(1);
  });

  it("the card's report panel, somebody types in it (keyboard up), then a friend rings", async () => {
    const t = app();
    const screen = mount(t.tree(false));
    screen.render(t.tree(true)); // the panel comes: what was open under it closes
    expect(t.dismiss).toHaveBeenCalledTimes(1);
    t.dismiss.mockClear(); // now the person taps the field of the panel: the keyboard is up again
    await t.ring();
    expect(t.dismiss).toHaveBeenCalledTimes(1);
  });
});

describe("late thanks with React's own store hook (44)", () => {
  it.each(["seen", "came after"])("the form that %s the failure thanks and is empty", async (which) => {
    const outbox = new SafetyOutbox({ report: jest.fn(), block: jest.fn() } as never, new EventBus());
    const report = jest.fn().mockRejectedValue(new ApiError("network", 0));
    const panel = (key: string) => React.createElement(SafetyPanel, { key, api: { report } as never, target: { accountId: FRIEND as AccountId, context: "chat" as const }, onBlocked: nothing, outbox });
    const screen = mount(panel("a"));
    const press = async (label: string) => {
      const found = screen.hosts().find((host) => typeof (host.props.onClick ?? host.props.onPress) === "function" && screen.words(host) === label)!;
      (found.props.onClick ?? found.props.onPress)({ nativeEvent: {}, stopPropagation: nothing, preventDefault: nothing, persist: nothing });
      await turn();
    };
    const field = () => screen.hosts().find((host) => typeof host.props.onChangeText === "function" || typeof host.props.onChange === "function");
    await press("Report");
    await press("Harassment");
    outbox.setDraft(FRIEND as AccountId, "They said something.");
    await turn();
    await press("Send report");
    const sent = report.mock.calls[0]![0];
    expect(sent.text).toBe("They said something.");
    if (which === "came after") {
      screen.render(panel("b"));
      await turn();
      await press("Report");
    }
    outbox.sent({ kind: "report", report: sent }, true);
    await turn();
    expect(screen.text()).toContain("Thanks, we received your report.");
    expect(which === "seen" ? field() : field()!.props.value ?? field()!.props.text).toBe(which === "seen" ? undefined : "");
  });
});
