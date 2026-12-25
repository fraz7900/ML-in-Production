// Review probes for T-053 S9d at e68091c5, without a renderer. A red one is a finding.
import type { AccountId } from "@yaarian/shared";
import * as React from "react";
import { AccessibilityInfo, Keyboard, TextInput } from "react-native";

import { ApiError } from "../../projects/yaarian/apps/mobile/src/api/errors";
import { callRuntimeFor } from "../../projects/yaarian/apps/mobile/src/calls/callScope";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { SessionScope } from "../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { CallLayer } from "../../projects/yaarian/apps/mobile/src/ui/CallLayer";
import { SafetyPanel } from "../../projects/yaarian/apps/mobile/src/ui/ReportPanel";
import { ReportWords } from "../../projects/yaarian/apps/mobile/src/ui/ReportWords";
import { useCallArrival } from "../../projects/yaarian/apps/mobile/src/ui/useCallArrival";
import { SafetyOutbox, safetyOutboxFor, unsentText } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { FakeClock, incoming, ringing, settle } from "../../projects/yaarian/apps/mobile/test-support/callFakes";
import { FRIEND, FRIENDSHIP, ME } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { mountShimmed } from "../../projects/yaarian/apps/mobile/test-support/reactShim";

jest.mock("react", () =>
  (jest.requireActual("../../projects/yaarian/apps/mobile/test-support/reactShim") as { shimmedReact: (r: unknown) => unknown }).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));

interface Element { type: unknown; props: Record<string, any> }
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const { type } = node;
  const props = node.props as Record<string, any>;
  if (type === ReportWords) return elements((type as (p: unknown) => unknown)(props));
  return [{ type, props }, ...elements(props.children)];
}
const WORDS = "They said something to me.";
const network = () => new ApiError("network", 0);
const refusal = () => new ApiError("invalid_request", 400);
const held = (outbox: SafetyOutbox, words: string) =>
  Object.entries(outbox)
    .filter(([, value]) => value instanceof Map || value instanceof Set || Array.isArray(value))
    .filter(([, value]) => JSON.stringify([...(value as Iterable<unknown>)]).includes(words))
    .map(([name]) => name);

function drive(render: () => unknown) {
  const tree = () => elements(render());
  const press = (label: string) => tree().find(({ props }) => props.label === label)!.props.onPress();
  return {
    press,
    open: () => (press("Report"), press("Harassment")),
    type: (text: string) => { tree().find(({ type }) => type === TextInput)!.props.onChangeText(text); tree(); },
    notices: () => tree().map(({ props }) => props.text).filter((text) => typeof text === "string"),
  };
}
let dismiss: jest.SpyInstance;
beforeEach(() => {
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  dismiss = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

function app(api: Record<string, unknown> = {}) {
  const clock = new FakeClock();
  const scope = new SessionScope({ api: { block: jest.fn(), report: jest.fn(), ...api } as never, bus: new EventBus() });
  const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
  const { controller } = callRuntimeFor(scope, options)!;
  const layer = mountShimmed(CallLayer, { scope, api: scope.api, friends: [], ...options });
  layer.render();
  const shown = () => (layer.render() as React.ReactElement<any> | null)?.props;
  return { clock, scope, controller, shown, outbox: safetyOutboxFor(scope)! };
}

describe("1: the keyboard", () => {
  it("an outgoing call that never got an id has ended, its form is typed in, then a friend rings", async () => {
    const t = app({ send: jest.fn().mockRejectedValue(network()) });
    t.controller.start(FRIENDSHIP, FRIEND);
    expect(dismiss).toHaveBeenCalledTimes(1); // from a chat
    t.controller.hangUp(t.controller.snapshot().gen, null);
    await settle();
    expect([t.controller.snapshot().phase, t.controller.snapshot().callId]).toEqual(["ended", null]);
    expect(dismiss).toHaveBeenCalledTimes(1);
    t.scope.bus.publish(ringing(incoming(t.clock)));
    expect(t.controller.snapshot().phase).toBe("incomingRinging");
    expect(dismiss).toHaveBeenCalledTimes(2);
  });

  it("no call: events that change nothing on the screen close no keyboard", () => {
    const t = app();
    t.controller.refresh();
    t.controller.checkDeadlines();
    expect(dismiss).not.toHaveBeenCalled();
  });

  it("a ring that times out, then another one: closed again", () => {
    const t = app();
    t.scope.bus.publish(ringing(incoming(t.clock)));
    t.clock.advance(61_000);
    expect(t.shown()).toBeUndefined();
    t.scope.bus.publish(ringing(incoming(t.clock, { id: "call_EEEEEEEEEEEEEEEEEEEEEE" })));
    expect(dismiss).toHaveBeenCalledTimes(2);
  });
});

describe("2: the half second", () => {
  const watch = (callId: string | null) => {
    let now = 10_000;
    let snapshot = { phase: "joining", callId, overlay: true };
    let listener: () => void = () => undefined;
    const calls = { snapshot: () => snapshot, subscribe: (l: () => void) => ((listener = l), () => undefined) };
    const mount = mountShimmed((p: { c: never }) => useCallArrival(p.c, () => now), { c: calls as never });
    mount.render();
    return { ready: () => mount.render()(), pass: (ms: number) => void (now += ms), to: (phase: string) => { snapshot = { ...snapshot, phase }; listener(); } };
  };

  it("changes that are no new state (peer absent, audio) do not start it again", () => {
    const t = watch("a");
    t.to("active");
    t.pass(500);
    expect(t.ready()).toBe(true);
    t.to("active");
    expect(t.ready()).toBe(true);
  });

  it("'End call' stands unchanged from joining to active: a tap on it then is not lost", () => {
    const t = watch("a");
    t.pass(2_000);
    expect(t.ready()).toBe(true);
    t.to("active"); // the microphone opens here
    t.pass(100);
    expect(t.ready()).toBe(true);
  });
});

describe("3: what is kept of words", () => {
  it.each([["refused", refusal], ["no answer", network]])("a report from the call's own form (%s), then Close on the ended call: nothing of it is held", async (_, error) => {
    const t = app({ report: jest.fn().mockRejectedValue(error()) });
    t.scope.bus.publish(ringing(incoming(t.clock)));
    t.controller.hangUp(t.controller.snapshot().gen, t.controller.snapshot().callId);
    const form = drive(mountShimmed(SafetyPanel as never, t.shown().safety.props as never).render as never);
    form.open();
    form.type(WORDS);
    form.press("Send report");
    await settle();
    t.shown().onAction("dismiss");
    expect(t.outbox.getSnapshot()).toEqual([]);
    expect([t.outbox.draft(FRIEND as AccountId), held(t.outbox, WORDS)]).toEqual(["", []]);
  });

  it("closed in the box while 'Try again' is under way, fails again, then a newer one is sent: said to be an earlier version", async () => {
    let fail: (error: unknown) => void = () => undefined;
    const report = jest.fn().mockRejectedValueOnce(network()).mockImplementationOnce(() => new Promise((_, reject) => (fail = reject))).mockResolvedValue(undefined);
    const outbox = new SafetyOutbox({ report, block: jest.fn() } as never, new EventBus());
    const mount = mountShimmed(SafetyPanel, { api: { report } as never, target: { accountId: FRIEND as AccountId, context: "chat" as const }, onBlocked: jest.fn(), outbox });
    const form = drive(mount.render);
    form.open();
    form.type(WORDS);
    form.press("Send report");
    await settle();
    outbox.gone("chat");
    const again = outbox.retry(FRIEND as AccountId);
    outbox.dismiss(FRIEND as AccountId);
    fail(network());
    await again;
    expect(outbox.getSnapshot()).toHaveLength(1);
    form.type("Other words.");
    form.press("Send report");
    await settle();
    expect(outbox.getSnapshot().map(unsentText)[0]).toContain("An earlier version");
  });

  it("the same words sent on purpose a second time, after the first arrived, and that fails: it is said", async () => {
    const report = jest.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(network());
    const outbox = new SafetyOutbox({ report, block: jest.fn() } as never, new EventBus());
    const mount = mountShimmed(SafetyPanel, { api: { report } as never, target: { accountId: FRIEND as AccountId, context: "chat" as const }, onBlocked: jest.fn(), outbox });
    const form = drive(mount.render);
    for (let n = 0; n < 2; n += 1) {
      form.open();
      form.type(WORDS);
      form.press("Send report");
      await settle();
    }
    mount.unmount();
    expect(outbox.getSnapshot().map(unsentText)).toEqual(["Your report about this person may not have been sent. Try again."]);
  });

  it("an older version arrives late while the changed one is on its way and fails: the changed one is not lost", async () => {
    let fail: (error: unknown) => void = () => undefined;
    const late = new Set<(request: unknown) => void>();
    const report = jest.fn().mockRejectedValueOnce(network()).mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    const outbox = new SafetyOutbox({ report, block: jest.fn(), lateSuccess: late } as never, new EventBus());
    const mount = mountShimmed(SafetyPanel, { api: { report } as never, target: { accountId: FRIEND as AccountId, context: "chat" as const }, onBlocked: jest.fn(), outbox });
    const form = drive(mount.render);
    form.open();
    form.type(WORDS);
    form.press("Send report");
    await settle();
    form.type("Other words.");
    form.press("Send report");
    for (const listener of late) listener({ kind: "report", report: report.mock.calls[0]![0] });
    fail(network());
    await settle();
    expect(outbox.draft(FRIEND as AccountId)).toBe("Other words.");
    expect(form.notices()).not.toContain("Thanks, we received your report.");
    mount.unmount();
    expect(outbox.getSnapshot()[0]!.requests).toMatchObject([{ report: { text: "Other words." } }]);
  });

  it("late arrival while 'Try again' of the box is under way and fails: gone, and nothing held", async () => {
    let fail: (error: unknown) => void = () => undefined;
    const late = new Set<(request: unknown) => void>();
    const report = jest.fn(() => new Promise<void>((_, reject) => (fail = reject)));
    const outbox = new SafetyOutbox({ report, block: jest.fn(), lateSuccess: late } as never, new EventBus());
    const request = { kind: "report", report: { targetAccountId: FRIEND, context: "chat", category: "harassment", text: WORDS } } as never;
    outbox.keep(request, "sam");
    const again = outbox.retry(FRIEND as AccountId);
    for (const listener of late) listener(request);
    fail(network());
    await again;
    expect([outbox.getSnapshot(), held(outbox, WORDS), outbox.getReportOnWay()]).toEqual([[], [], false]);
  });
});

describe("4: words of an outgoing call without an id", () => {
  it("are kept at Close for that person only, and are in no notice", async () => {
    const t = app({ send: jest.fn(() => new Promise(() => undefined)) });
    t.controller.start(FRIENDSHIP, FRIEND);
    const form = drive(mountShimmed(SafetyPanel as never, t.shown().safety.props as never).render as never);
    form.open();
    form.type(WORDS);
    form.press("Report"); // shut
    t.controller.hangUp(t.controller.snapshot().gen, null);
    t.shown().onAction("dismiss");
    expect(t.outbox.draft(FRIEND as AccountId)).toBe(WORDS);
    expect(t.outbox.draft("acct_DDDDDDDDDDDDDDDDDDDDDD" as AccountId)).toBe("");
    expect([t.outbox.getSnapshot(), t.shown()]).toEqual([[], undefined]);
  });
});
