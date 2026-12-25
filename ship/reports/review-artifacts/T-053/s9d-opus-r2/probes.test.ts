// Review probes for T-053 S9b and S9c at 7f0efd17, without a renderer. A red one is a finding.
import type { AccountId } from "@yaarian/shared";
import * as React from "react";
import { AccessibilityInfo, TextInput } from "react-native";

import { ApiError } from "../../projects/yaarian/apps/mobile/src/api/errors";
import { callRuntimeFor } from "../../projects/yaarian/apps/mobile/src/calls/callScope";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { SessionScope } from "../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { CallLayer } from "../../projects/yaarian/apps/mobile/src/ui/CallLayer";
import { SafetyPanel } from "../../projects/yaarian/apps/mobile/src/ui/ReportPanel";
import { ReportWords } from "../../projects/yaarian/apps/mobile/src/ui/ReportWords";
import { SafetyOutbox, safetyOutboxFor, unsentText } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { callEvent, FakeClock, incoming, ringing, settle } from "../../projects/yaarian/apps/mobile/test-support/callFakes";
import { FRIEND, ME } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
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

function drive(render: () => unknown) {
  const tree = () => elements(render());
  const press = (label: string) => tree().find(({ props }) => props.label === label)!.props.onPress();
  return {
    press,
    open: () => (press("Report"), press("Harassment")),
    type: (text: string) => { tree().find(({ type }) => type === TextInput)!.props.onChangeText(text); tree(); },
    field: () => tree().find(({ type }) => type === TextInput)?.props.value as string | undefined,
    notices: () => tree().map(({ props }) => props.text).filter((text) => typeof text === "string"),
  };
}
const form = (api: unknown, outbox: SafetyOutbox | null, context: "profile" | "chat" = "chat") => {
  const mount = mountShimmed(SafetyPanel, { api: api as never, target: { accountId: FRIEND as AccountId, context }, onBlocked: jest.fn(), outbox });
  return { ...drive(mount.render), unmount: mount.unmount };
};

function calls() {
  const clock = new FakeClock();
  const scope = new SessionScope({ api: { block: jest.fn(), report: jest.fn() } as never, bus: new EventBus() });
  const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
  const { controller } = callRuntimeFor(scope, options)!;
  const layer = mountShimmed(CallLayer, { scope, api: scope.api, friends: [], ...options });
  const shown = () => (layer.render() as React.ReactElement<any> | null)?.props;
  /** The call's own panel, mounted once, with the props of the screen as it is now. */
  let props: Record<string, any> = {};
  const now = () => Object.assign(props, shown()?.safety?.props ?? {});
  props = {};
  now();
  const panel = mountShimmed(SafetyPanel as never, props as never);
  return { clock, scope, controller, shown, panel: () => (now(), drive(panel.render as never)), outbox: safetyOutboxFor(scope)! };
}

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe("41: what Close does with words, the other ways", () => {
  it("typed in the chat, the ring times out: they stay", () => {
    const t = calls();
    const chat = form(t.scope.api, t.outbox);
    chat.open();
    chat.type(WORDS);
    t.scope.bus.publish(ringing(incoming(t.clock)));
    t.clock.advance(61_000);
    expect([t.shown(), chat.field()]).toEqual([undefined, WORDS]);
  });

  it("typed on the ring's own form, still open on the ended screen: Close gives them up", () => {
    const t = calls();
    t.scope.bus.publish(ringing(incoming(t.clock)));
    t.panel().open();
    t.panel().type(WORDS);
    t.scope.bus.publish(callEvent("call.cancelled"));
    expect(t.panel().field()).toBe(WORDS);
    t.shown().onAction("dismiss");
    expect(t.outbox.draft(FRIEND as AccountId)).toBe("");
  });

  it("table, row 1: typed on that call's screen, form shut again, then the call ends: Close gives them up", () => {
    const t = calls();
    t.scope.bus.publish(ringing(incoming(t.clock)));
    t.panel().open();
    t.panel().type(WORDS);
    t.panel().press("Report"); // shut
    t.shown().onAction("decline");
    t.panel().field();
    t.shown().onAction("dismiss");
    expect(t.outbox.draft(FRIEND as AccountId)).toBe("");
  });
});

describe("what the box remembers of a report that was sent", () => {
  it("nothing of its words (safetyOutbox.ts:96; S9's brief, point 1: they are gone after the report was sent)", async () => {
    const outbox = new SafetyOutbox({ report: jest.fn().mockResolvedValue(undefined), block: jest.fn() } as never, new EventBus());
    const one = form({ report: jest.fn().mockResolvedValue(undefined) }, outbox);
    one.open();
    one.type(WORDS);
    one.press("Send report");
    await settle();
    const held = Object.entries(outbox).filter(([, value]) => value instanceof Map || value instanceof Set)
      .filter(([, value]) => JSON.stringify([...(value as Map<unknown, unknown>)]).includes(WORDS)).map(([name]) => name);
    expect([outbox.draft(FRIEND as AccountId), held]).toEqual(["", []]);
  });
});

describe("43, 44: the same words sent twice", () => {
  it("the first arrives late while the second is on its way and fails: after the thanks nothing says 'may not have been sent'", async () => {
    const late = new Set<(request: unknown) => void>();
    let failSecond: (error: unknown) => void = () => undefined;
    const report = jest.fn().mockRejectedValueOnce(network()).mockImplementationOnce(() => new Promise((_, reject) => (failSecond = reject)));
    const outbox = new SafetyOutbox({ report, block: jest.fn(), lateSuccess: late } as never, new EventBus());
    const one = form({ report }, outbox);
    one.open();
    one.type(WORDS);
    one.press("Send report");
    await settle();
    one.press("Send report");
    for (const listener of late) listener({ kind: "report", report: report.mock.calls[0]![0] });
    expect(one.notices()).toContain("Thanks, we received your report.");
    failSecond(network());
    await settle();
    expect(one.notices()).toContain("Thanks, we received your report.");
    one.unmount();
    expect(outbox.getSnapshot().map(unsentText)).toEqual([]);
  });

  it("another category without words after a refused one with words: the refused one goes without a line", async () => {
    const report = jest.fn().mockRejectedValueOnce(new ApiError("invalid_request", 400)).mockResolvedValue(undefined);
    const outbox = new SafetyOutbox({ report, block: jest.fn() } as never, new EventBus());
    const one = form({ report }, outbox);
    one.press("Report");
    one.press("Someone under 18");
    one.type(WORDS);
    one.press("Send report");
    await settle();
    one.type("");
    one.press("Spam or scam");
    one.press("Send report");
    await settle();
    // Documents what happens; whether it is right is a matter of the decision, not of this probe.
    expect([report.mock.calls.length, outbox.getSnapshot()]).toEqual([2, []]);
  });
});

describe("double taps on the call's screen", () => {
  it("End call or Decline, tapped twice: the second tap does not close the ended screen with the words", () => {
    const t = calls();
    t.scope.bus.publish(ringing(incoming(t.clock)));
    t.panel().open();
    t.panel().type(WORDS);
    t.shown().onAction("decline");
    t.panel().field(); // drawn
    const [button] = t.shown().model.actions; // stands exactly where the one before it stood
    t.shown().onAction(button.key);
    expect(t.outbox.draft(FRIEND as AccountId)).toBe(WORDS);
  });
});
