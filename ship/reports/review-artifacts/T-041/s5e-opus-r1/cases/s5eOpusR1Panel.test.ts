/** T-041 S5e, Opus review round 1: the panel with the controller's Block (as chat and profile get it), reports, and the runtime's name. */
import type { AccountId } from "@yaarian/shared";
import * as React from "react";
import { AccessibilityInfo } from "react-native";

import { ApiError } from "@mobile/src/api/errors";
import { callRuntimeFor } from "@mobile/src/calls/callScope";
import { createUnavailableNative } from "@mobile/src/calls/nativeBridges";
import { EventBus } from "@mobile/src/events/bus";
import { SessionScope } from "@mobile/src/sync/sessionScope";
import { Notice } from "@mobile/src/ui/kit";
import { SafetyPanel } from "@mobile/src/ui/ReportPanel";
import { safetyOutboxFor } from "@mobile/src/viewmodel/safetyOutbox";
import { FakeClock, blockEvent, callEvent, incoming, ringing } from "@mobile/test-support/callFakes";
import { FRIEND, ME } from "@mobile/test-support/fixtures";
import { flush } from "@mobile/test-support/mediaFakes";
import { mountShimmed } from "@mobile/test-support/reactShim";
import { deferred } from "@mobile/test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("@mobile/test-support/reactShim") as typeof import("@mobile/test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const SAM = FRIEND as AccountId;
const UNKNOWN = "We don't know if this person is blocked. Please try again.";
const OFFLINE = "Can't reach Yaarian. Check your connection.";
type Found = React.ReactElement<Record<string, unknown>>;
function find(node: unknown, match: (element: Found) => boolean): Found[] {
  if (Array.isArray(node)) return node.flatMap((child) => find(child, match));
  if (!React.isValidElement(node)) return [];
  const element = node as Found;
  return [...(match(element) ? [element] : []), ...Object.values(element.props).flatMap((value) => find(value, match))];
}
const press = (tree: unknown, label: string) => (find(tree, (element) => element.props.label === label)[0]!.props.onPress as () => void)();

let spoken: string[] = [];
beforeEach(() => {
  spoken = [];
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void spoken.push(text));
});

function world() {
  const waiting: ReturnType<typeof deferred<void>>[] = [];
  const send = () => {
    waiting.push(deferred<void>());
    return waiting.at(-1)!.promise;
  };
  const clock = new FakeClock();
  const native = createUnavailableNative({ guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never });
  const scope = new SessionScope({ api: { block: jest.fn(send), report: jest.fn(send) } as never, bus: new EventBus() });
  const runtime = callRuntimeFor(scope, { selfId: ME, environment: "test", native, now: clock.now, setTimer: clock.setTimer, acceptEnabled: true })!;
  const outbox = safetyOutboxFor(scope)!;
  const onBlocked = jest.fn();
  const mounted = mountShimmed(SafetyPanel, { api: scope.api, target: { accountId: SAM, context: "chat" }, name: "Sam", outbox, onBlocked, blockPeer: (id: AccountId) => runtime.controller.blockPeer(id) } as never);
  mounted.render();
  const lines = () => find(mounted.render(), (element) => element.type === Notice).map((element) => element.props.text);
  const answer = async (at: number, failure?: ApiError) => {
    if (failure === undefined) waiting[at]!.resolve();
    else waiting[at]!.reject(failure);
    await flush();
  };
  return { clock, scope, runtime, outbox, onBlocked, lines, answer, press: (label: string) => press(mounted.render(), label) };
}

test("the shipped chat: failed, applied, and each word is said once", async () => {
  const w = world();
  w.press("Block");
  await w.answer(0, new ApiError("internal", 503));
  expect(w.lines()).toEqual([UNKNOWN, null]);
  w.scope.bus.publish(blockEvent(FRIEND));
  w.scope.bus.publish(blockEvent(FRIEND));
  expect(w.lines()).toEqual(["Blocked.", null]);
  expect(spoken).toEqual([UNKNOWN, "Blocked."]);
});

test("724 (known): blocked by the server's word, Block again and lost answer", async () => {
  const w = world();
  w.press("Block");
  await w.answer(0, new ApiError("internal", 503));
  w.scope.bus.publish(blockEvent(FRIEND));
  w.press("Block");
  await w.answer(1, new ApiError("network", 0));
  expect(w.lines()).toEqual([UNKNOWN, null]); // documented in the S3f text as known
});

test("a report's failure and its late proof keep the report's words", async () => {
  const w = world();
  w.press("Report");
  w.press("Spam or scam");
  w.press("Send report");
  await w.answer(0, new ApiError("network", 0));
  expect(w.lines()).toEqual([null, OFFLINE]);
  w.press("Block");
  await w.answer(1, new ApiError("internal", 503));
  expect(w.lines()).toEqual([UNKNOWN, OFFLINE]);
  w.scope.bus.publish(blockEvent(FRIEND));
  expect(w.lines()).toEqual(["Blocked.", OFFLINE]);
  w.outbox.sent({ kind: "report", report: { targetAccountId: SAM, context: "chat", category: "spam_or_scam" } } as never);
  expect(w.lines()).toEqual(["Blocked.", null]);
});

test("one report at a time while a block fails and is proved", async () => {
  const w = world();
  w.press("Report");
  w.press("Spam or scam");
  w.press("Send report");
  expect(w.outbox.getReportOnWay()).toBe(true);
  w.press("Block");
  await w.answer(1, new ApiError("internal", 503));
  w.scope.bus.publish(blockEvent(FRIEND));
  expect(w.outbox.getReportOnWay()).toBe(true);
  await w.answer(0);
  expect(w.outbox.getReportOnWay()).toBe(false);
  expect(w.lines()).toEqual(["Blocked.", "Thanks, we received your report."]);
});

describe("the runtime's name", () => {
  test("a newer handle wins, an unanswered ring that runs out drops the name, and nothing of it is in the snapshot", () => {
    const { runtime, scope, clock } = world();
    scope.bus.publish(ringing(incoming(clock)));
    const shown = runtime.controller.snapshot();
    runtime.peerName(shown, "sam");
    expect(runtime.peerName(shown, "sammy")).toBe("sammy");
    expect(JSON.stringify(shown)).not.toContain("sam");
    scope.bus.publish(callEvent("call.expired"));
    expect(runtime.controller.snapshot().overlay).toBe(false);
    expect(runtime.peerName(shown, undefined)).toBeNull();
  });

  test("a closed runtime forgets the name", () => {
    const { runtime, scope, clock } = world();
    scope.bus.publish(ringing(incoming(clock)));
    const shown = runtime.controller.snapshot();
    runtime.peerName(shown, "sam");
    scope.close();
    expect(runtime.peerName(shown, undefined)).toBeNull();
  });
});
