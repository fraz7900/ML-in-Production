/**
 * T-041 S5e (D-363, D-449): after a block the app never claims what it does not know. A 503 or no answer leaves it open
 * whether the block is stored; `block.applied` or a repeat's answer says that it is; only a 4xx answer is a refusal.
 */
import type { AccountId } from "@yaarian/shared";
import * as React from "react";
import { AccessibilityInfo } from "react-native";

import { ApiError, type ApiErrorCode } from "../src/api/errors";
import { callRuntimeFor } from "../src/calls/callScope";
import { createUnavailableNative } from "../src/calls/nativeBridges";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { Notice } from "../src/ui/kit";
import { makeGuardClock } from "../test-support/safetyHelpers";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { BLOCK_FAILED_TEXT } from "../src/viewmodel/block";
import { errorText } from "../src/viewmodel/errorText";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { FakeClock, incoming, ringing } from "../test-support/callFakes";
import { FRIEND, FRIENDSHIP, ME } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const SAM = FRIEND as AccountId;
const APPLIED = { v: 1, type: "block.applied", accountId: SAM } as never;

type Found = React.ReactElement<Record<string, unknown>>;
function find(node: unknown, match: (element: Found) => boolean): Found[] {
  if (Array.isArray(node)) return node.flatMap((child) => find(child, match));
  if (!React.isValidElement(node)) return [];
  const element = node as Found;
  return [...(match(element) ? [element] : []), ...Object.values(element.props).flatMap((value) => find(value, match))];
}
const press = (tree: unknown, label: string) => (find(tree, (element) => element.props.label === label)[0]!.props.onPress as () => void)();

function world() {
  const replies: ReturnType<typeof deferred<void>>[] = [];
  const block = jest.fn(() => {
    replies.push(deferred<void>());
    return replies.at(-1)!.promise;
  });
  const scope = new SessionScope({ api: { block, report: block } as never, bus: new EventBus() });
  const answer = async (failure?: ApiError) => {
    if (failure === undefined) replies.at(-1)!.resolve();
    else replies.at(-1)!.reject(failure);
    await flush();
  };
  return { scope, block, answer, outbox: safetyOutboxFor(scope)! };
}

function panel(w: ReturnType<typeof world>, extra: object = {}) {
  const clock = makeGuardClock();
  const mounted = mountShimmed(SafetyPanel, { api: w.scope.api, target: { accountId: SAM, context: "profile" }, name: "Sam", outbox: w.outbox, onBlocked: jest.fn(), now: clock.now, ...extra } as never);
  mounted.render();
  const lines = () => find(mounted.render(), (element) => element.type === Notice).map((element) => element.props.text);
  return {
    block: () => {
      press(mounted.render(), "Block");
      mounted.render();
      clock.pass();
      press(mounted.render(), "Block");
    },
    report: () => {
      press(mounted.render(), "Report");
      mounted.render();
      clock.pass();
      press(mounted.render(), "Spam or scam");
      press(mounted.render(), "Send report");
    },
    lines,
    line: () => lines()[0],
  };
}

const UNKNOWN: [ApiErrorCode, number][] = [["internal", 503], ["network", 0], ["internal", 500], ["invalid_response", 200]];
const REFUSED: [ApiErrorCode, number][] = [["unauthorized", 401], ["not_found", 404], ["invalid_request", 400], ["rate_limited", 429]];

describe("T-041 S5e: a block on a profile or a chat", () => {
  test.each(UNKNOWN)("%s (%i): the app says that it does not know", async (code, status) => {
    const w = world();
    const screen = panel(w);
    screen.block();
    await w.answer(new ApiError(code, status));
    expect(screen.line()).toBe(BLOCK_FAILED_TEXT);
  });

  test.each(REFUSED)("%s (%i): the refusal keeps its own words", async (code, status) => {
    const w = world();
    const screen = panel(w);
    screen.block();
    await w.answer(new ApiError(code, status));
    expect(screen.line()).toBe(errorText(code));
  });

  test("503, then block.applied: Blocked.", async () => {
    const w = world();
    const screen = panel(w);
    screen.block();
    await w.answer(new ApiError("internal", 503));
    w.scope.bus.publish(APPLIED);
    expect(screen.line()).toBe("Blocked.");
  });

  test("block.applied, then 503: Blocked.", async () => {
    const w = world();
    const screen = panel(w);
    screen.block();
    w.scope.bus.publish(APPLIED);
    await w.answer(new ApiError("internal", 503));
    expect(screen.line()).toBe("Blocked.");
  });

  test("503, then a repeat that answers 204: Blocked.", async () => {
    const w = world();
    const screen = panel(w);
    screen.block();
    await w.answer(new ApiError("internal", 503));
    screen.block();
    await w.answer();
    expect(screen.line()).toBe("Blocked.");
  });
});

describe("T-041 S5e: what a late proof says (F-T-041-1942, 1943)", () => {
  test("the panel of an ended call takes the doubt away without a word, written or spoken (D-473)", async () => {
    const spoken = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
    const w = world();
    const screen = panel(w, { blockPeer: async () => "failed", blockFailureSeen: () => true });
    screen.block();
    await flush();
    spoken.mockClear();
    w.scope.bus.publish(APPLIED);
    expect(screen.line()).toBeNull();
    expect(spoken).not.toHaveBeenCalled();
    spoken.mockRestore();
  });

  test("a report that arrives late never says Blocked.", async () => {
    const w = world();
    const report = { targetAccountId: SAM, context: "profile", category: "spam_or_scam" } as const;
    const screen = panel(w);
    screen.report();
    await w.answer(new ApiError("network", 0));
    w.outbox.sent({ kind: "report", report });
    // A late success says its thanks (F-T-053-44).
    expect(screen.lines()).toEqual([null, "Thanks, we received your report."]);
  });
});

/** The call screen: its note and, while it has them, the safety controls under it. */
function call() {
  const w = world();
  const clock = new FakeClock();
  const native = createUnavailableNative({ guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined }, createRoom: () => ({}) as never });
  const options = { selfId: ME, environment: "test" as const, native, now: clock.now, setTimer: clock.setTimer, acceptEnabled: true };
  callRuntimeFor(w.scope, options);
  const mounted = mountShimmed(CallLayer, { scope: w.scope, api: w.scope.api, friends: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "sam" }], ...options } as never);
  const props = () => (mounted.render() as React.ReactElement<{ model: { note: string | null }; safety: React.ReactElement<{ blockPeer: (id: string) => Promise<string> }> | null }>).props;
  w.scope.bus.publish(ringing(incoming(clock)));
  const block = () => void props().safety!.props.blockPeer(FRIEND);
  return { ...w, block, note: () => props().model.note, safety: () => props().safety };
}

describe("T-041 S5e: a block on a call", () => {
  test("503: the ended call says that it does not know", async () => {
    const t = call();
    t.block();
    await t.answer(new ApiError("internal", 503));
    expect(t.note()).toBe(BLOCK_FAILED_TEXT);
  });

  // A confirmed block leaves the ended call as a successful one does: no doubt on it, no further Block.
  test("503, then block.applied: the doubt and the Block are gone", async () => {
    const t = call();
    t.block();
    await t.answer(new ApiError("internal", 503));
    t.scope.bus.publish(APPLIED);
    expect(t.note()).toBeNull();
    expect(t.safety()).toBeNull();
  });

  test("block.applied, then 503: never a doubt", async () => {
    const t = call();
    t.block();
    t.scope.bus.publish(APPLIED);
    await t.answer(new ApiError("internal", 503));
    expect(t.note()).toBeNull();
    expect(t.safety()).toBeNull();
  });
});
