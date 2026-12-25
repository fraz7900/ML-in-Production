// Review probes for T-053 S9 at d9eec346. Each says what the brief promises; a red one is a finding.
import type { AccountId } from "@yaarian/shared";
import * as React from "react";
import { AccessibilityInfo, KeyboardAvoidingView, StyleSheet, TextInput } from "react-native";

import { ApiError } from "../../projects/yaarian/apps/mobile/src/api/errors";
import { ApiClient } from "../../projects/yaarian/apps/mobile/src/api/client";
import { callRuntimeFor } from "../../projects/yaarian/apps/mobile/src/calls/callScope";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { SessionScope } from "../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { CallLayer } from "../../projects/yaarian/apps/mobile/src/ui/CallLayer";
import { CallOverlay } from "../../projects/yaarian/apps/mobile/src/ui/CallOverlay";
import { PracticeReport } from "../../projects/yaarian/apps/mobile/src/ui/PracticeReport";
import { SafetyPanel } from "../../projects/yaarian/apps/mobile/src/ui/ReportPanel";
import { ReportWords } from "../../projects/yaarian/apps/mobile/src/ui/ReportWords";
import { SafetyOutbox, safetyOutboxFor, unsentText } from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { callEvent, FakeClock, incoming, ringing, settle } from "../../projects/yaarian/apps/mobile/test-support/callFakes";
import { FRIEND, ME, TOKEN } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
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

function form(api: unknown, outbox: SafetyOutbox | null, context: "profile" | "chat" = "chat") {
  const mount = mountShimmed(SafetyPanel, { api: api as never, target: { accountId: FRIEND, context }, onBlocked: jest.fn(), outbox });
  const tree = () => elements(mount.render());
  const press = (label: string) => tree().find(({ props }) => props.label === label)!.props.onPress();
  return {
    tree, press, unmount: mount.unmount,
    open: () => (press("Report"), press("Harassment")),
    type: (text: string) => tree().find(({ type }) => type === TextInput)!.props.onChangeText(text),
    field: () => tree().find(({ type }) => type === TextInput)?.props.value as string | undefined,
    notices: () => tree().map(({ props }) => props.text).filter((text) => typeof text === "string"),
  };
}

function calls() {
  const clock = new FakeClock();
  const scope = new SessionScope({ api: { block: jest.fn(), report: jest.fn() } as never, bus: new EventBus() });
  const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
  const { controller } = callRuntimeFor(scope, options)!;
  const layer = mountShimmed(CallLayer, { scope, api: scope.api, friends: [], ...options });
  const shown = () => (layer.render() as React.ReactElement<any> | null)?.props;
  return { clock, scope, controller, shown, outbox: safetyOutboxFor(scope)! };
}

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe("F-T-053-41: words typed in a chat or a profile are lost by a ring of that person", () => {
  // A ring that nobody answers closes by itself, without "Close": there the words stay.
  it.each(["I decline", "they give up"])("%s, then Close: the form in the chat still has them", (how) => {
    const t = calls();
    const chat = form(t.scope.api, t.outbox);
    chat.open();
    chat.type(WORDS);
    t.scope.bus.publish(ringing(incoming(t.clock)));
    if (how === "I decline") t.shown().onAction("decline");
    else t.scope.bus.publish(callEvent("call.cancelled"));
    const ended = t.shown();
    // The one button there is; the report form of the call was never opened.
    expect([t.controller.snapshot().phase, ended.model.actions.map((one: { key: string }) => one.key)]).toEqual(["ended", ["dismiss"]]);
    expect(chat.field()).toBe(WORDS);
    ended.onAction("dismiss");
    expect(chat.field()).toBe(WORDS);
  });

  it("the card's panel, opened and closed with its form shut, leaves the profile's words", () => {
    const outbox = new SafetyOutbox({ report: jest.fn(), block: jest.fn() } as never, new EventBus());
    const profile = form({}, outbox, "profile");
    profile.open();
    profile.type(WORDS);
    const reported = { requestId: "r", accountId: FRIEND as AccountId, name: "sam" };
    const panel = mountShimmed(PracticeReport, {
      reporting: { api: {} as never, outbox, blockPeer: jest.fn(), set: jest.fn(), open: reported }, reported, covered: () => false,
    });
    elements(panel.render()).find(({ props }) => props.label === "Close")!.props.onPress();
    panel.unmount();
    expect(profile.field()).toBe(WORDS);
  });
});

describe("the friend's call screen", () => {
  it("keeps its room of 24 at the lower edge while no keyboard is up", () => {
    const model = { title: "t", status: "s", note: null, actions: [], showSafety: false, peerId: FRIEND, gen: 1, callId: null } as never;
    const root = CallOverlay({ model, onAction: () => undefined, safety: null }) as React.ReactElement<any>;
    expect(root.type).toBe(KeyboardAvoidingView);
    const view = new (KeyboardAvoidingView as any)(root.props);
    const style = StyleSheet.flatten(view.render().props.style) as Record<string, number>;
    expect(style.paddingBottom ?? style.padding).toBe(24);
  });
});

describe("what is said of a report with words", () => {
  it("changed after a refusal and then taken: nothing is said to be unsent", async () => {
    const report = jest.fn().mockRejectedValueOnce(new ApiError("invalid_request", 400)).mockResolvedValue(undefined);
    const outbox = new SafetyOutbox({ report, block: jest.fn() } as never, new EventBus());
    const one = form({ report }, outbox);
    one.open();
    one.type(WORDS);
    one.press("Send report");
    await settle();
    one.type("Other words.");
    one.press("Send report");
    await settle();
    expect(report).toHaveBeenCalledTimes(2);
    expect(outbox.getSnapshot().map(unsentText)).toEqual([]);
  });

  it("an answer that comes late: the form says that it arrived when it takes the words away", async () => {
    const late = new Set<(request: unknown) => void>();
    const report = jest.fn().mockRejectedValue(new ApiError("network", 0));
    const outbox = new SafetyOutbox({ report, block: jest.fn(), lateSuccess: late } as never, new EventBus());
    const one = form({ report }, outbox);
    one.open();
    one.type(WORDS);
    one.press("Send report");
    await settle();
    expect(one.field()).toBe(WORDS);
    for (const listener of late) listener({ kind: "report", report: report.mock.calls[0]![0] });
    expect([one.field(), one.notices()]).not.toEqual(["", []]);
  });

  it("over 1000, refused by the app's own check: the text is about the words", async () => {
    const fetchImpl = jest.fn();
    const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
    const outbox = new SafetyOutbox(api, new EventBus());
    const one = form(api, outbox);
    one.open();
    one.type("a".repeat(1001));
    one.press("Send report");
    await settle();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(one.notices().join(" ")).toContain("your words");
  });
});
