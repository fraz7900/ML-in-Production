// Reviewer's own cases for the touch of S5e (9338b127): what a late proof writes and speaks, on the way the app really takes.
import * as React from "react";
import { AccessibilityInfo } from "react-native";

import { ApiError } from "../../../t-033-200-review-astra/projects/yaarian/apps/mobile/src/api/errors";
import { callRuntimeFor } from "../../../t-033-200-review-astra/projects/yaarian/apps/mobile/src/calls/callScope";
import { createUnavailableNative } from "../../../t-033-200-review-astra/projects/yaarian/apps/mobile/src/calls/nativeBridges";
import { EventBus } from "../../../t-033-200-review-astra/projects/yaarian/apps/mobile/src/events/bus";
import { SessionScope } from "../../../t-033-200-review-astra/projects/yaarian/apps/mobile/src/sync/sessionScope";
import { CallLayer } from "../../../t-033-200-review-astra/projects/yaarian/apps/mobile/src/ui/CallLayer";
import { Notice } from "../../../t-033-200-review-astra/projects/yaarian/apps/mobile/src/ui/kit";
import { SafetyPanel } from "../../../t-033-200-review-astra/projects/yaarian/apps/mobile/src/ui/ReportPanel";
import { BLOCK_FAILED_TEXT } from "../../../t-033-200-review-astra/projects/yaarian/apps/mobile/src/viewmodel/block";
import { safetyOutboxFor } from "../../../t-033-200-review-astra/projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { FakeClock, incoming, ringing } from "../../../t-033-200-review-astra/projects/yaarian/apps/mobile/test-support/callFakes";
import { FRIEND, FRIENDSHIP, ME } from "../../../t-033-200-review-astra/projects/yaarian/apps/mobile/test-support/fixtures";
import { flush } from "../../../t-033-200-review-astra/projects/yaarian/apps/mobile/test-support/mediaFakes";
import { mountShimmed } from "../../../t-033-200-review-astra/projects/yaarian/apps/mobile/test-support/reactShim";
import { deferred } from "../../../t-033-200-review-astra/projects/yaarian/apps/mobile/test-support/storageFakes";

jest.mock("react", () => {
  const shim = jest.requireActual("../../../t-033-200-review-astra/projects/yaarian/apps/mobile/test-support/reactShim") as any;
  return shim.shimmedReact(jest.requireActual("react"));
});
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const APPLIED = { v: 1, type: "block.applied", accountId: FRIEND } as never;
const down = () => new ApiError("internal", 503);
function find(node: any, match: (element: any) => boolean): any[] {
  if (Array.isArray(node)) return node.flatMap((child) => find(child, match));
  if (!React.isValidElement(node)) return [];
  const element = node as any;
  return [...(match(element) ? [element] : []), ...Object.values(element.props).flatMap((value) => find(value, match))];
}
const tap = (tree: unknown) => find(tree, (element) => element.props.label === "Block")[0].props.onPress();
const words = (tree: unknown) => find(tree, (element) => element.type === Notice).map((element) => element.props.text).filter(Boolean);

function world() {
  const replies: any[] = [];
  const block = jest.fn(() => { replies.push(deferred<void>()); return replies.at(-1)!.promise; });
  const scope = new SessionScope({ api: { block, report: block } as never, bus: new EventBus() });
  const clock = new FakeClock();
  const native = createUnavailableNative({ guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never });
  const options = { selfId: ME, environment: "test" as const, native, now: clock.now, setTimer: clock.setTimer, acceptEnabled: true };
  const runtime = callRuntimeFor(scope, options) as any;
  return { scope, clock, options, runtime, replies, block, outbox: safetyOutboxFor(scope)! };
}
let spoken: jest.SpyInstance;
beforeEach(() => { spoken = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined); });
afterEach(() => spoken.mockRestore());
const said = () => spoken.mock.calls.map(([text]) => text);

/** The real call layer, and the real panel inside it mounted as React would keep it while the layer still draws it. */
function onCall() {
  const w = world();
  const layer = mountShimmed(CallLayer, { scope: w.scope, api: w.scope.api, friends: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "sam" }], ...w.options } as never);
  const props = () => (layer.render() as any).props;
  w.scope.bus.publish(ringing(incoming(w.clock)));
  const panel = mountShimmed(SafetyPanel, props().safety.props);
  panel.render();
  return { ...w, panel, props };
}

test("call: Block fails twice, then block.applied: nothing written, nothing spoken, the Block is gone", async () => {
  const t = onCall();
  tap(t.panel.render());
  t.replies[0].reject(down());
  await flush();
  expect(t.props().model.note).toBe(BLOCK_FAILED_TEXT);
  // The ended call's panel with the props that the layer gives it now: a press with the old ones touches nothing.
  const ended = mountShimmed(SafetyPanel, t.props().safety.props);
  ended.render();
  tap(ended.render());
  t.replies[1].reject(down());
  await flush();
  expect(words(ended.render())).toEqual([BLOCK_FAILED_TEXT]);
  spoken.mockClear();
  t.scope.bus.publish(APPLIED);
  expect([words(ended.render()), said(), t.props().model.note, t.props().safety]).toEqual([[], [], null, null]);
});

test("chat, through the controller as in the app: the doubt becomes Blocked., written and spoken once", async () => {
  const w = world();
  const panel = mountShimmed(SafetyPanel, { api: w.scope.api, target: { accountId: FRIEND, context: "chat" }, name: "Sam", outbox: w.outbox, onBlocked: jest.fn(),
    blockPeer: (id: string) => w.runtime.controller.blockPeer(id) } as never);
  panel.render();
  tap(panel.render());
  w.replies[0].reject(down());
  await flush();
  expect(words(panel.render())).toEqual([BLOCK_FAILED_TEXT]);
  spoken.mockClear();
  w.scope.bus.publish(APPLIED);
  expect([words(panel.render()), said()]).toEqual([["Blocked."], ["Blocked."]]);
});
