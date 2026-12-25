// T-053 S9, fix pass 1: whose words a "Close" gives up, what is said of an older report, a late success.
import type { AccountId } from "@yaarian/shared";
import * as React from "react";
import { AccessibilityInfo, TextInput } from "react-native";

import { ApiError } from "../src/api/errors";
import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { PracticeReport } from "../src/ui/PracticeReport";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { ReportWords } from "../src/ui/ReportWords";
import { CLOSE } from "../src/viewmodel/practiceTexts";
import { SafetyOutbox, safetyOutboxFor, unsentText } from "../src/viewmodel/safetyOutbox";
import { callEvent, FakeClock, incoming, ringing, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));

const WORDS = "They said something to me.";

interface Props {
  children?: unknown;
  label?: string;
  text?: string | null;
  value?: string;
  onPress?: () => void;
  onChangeText?: (words: string) => void;
}
interface Element { type: unknown; props: Props }
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const { type } = node;
  const props = node.props as Props;
  if (type === ReportWords) return elements((type as (p: unknown) => unknown)(props));
  return [{ type, props }, ...elements(props.children)];
}

function form(api: unknown, outbox: SafetyOutbox, context: "profile" | "chat" = "chat") {
  const mount = mountShimmed(SafetyPanel, { api: api as never, target: { accountId: FRIEND, context }, onBlocked: jest.fn(), outbox });
  const tree = () => elements(mount.render());
  const press = (label: string) => tree().find(({ props }) => props.label === label)!.props.onPress!();
  return {
    press,
    open: () => (press("Report"), press("Harassment")),
    type: (text: string) => tree().find(({ type }) => type === TextInput)!.props.onChangeText!(text),
    field: () => tree().find(({ type }) => type === TextInput)?.props.value,
    notices: () => tree().flatMap(({ props }) => (typeof props.text === "string" ? [props.text] : [])),
    unmount: mount.unmount,
  };
}

/** The real box; the server answers each report with the next of `answers`, and then accepts. */
function world(...answers: unknown[]) {
  const late = new Set<(request: unknown) => void>();
  const report = jest.fn<Promise<void>, [unknown]>(async () => {
    const error = answers.shift();
    if (error !== undefined) throw error;
  });
  const api = { report, block: jest.fn(), lateSuccess: late };
  const outbox = new SafetyOutbox(api as never, new EventBus());
  const send = async (one: ReturnType<typeof form>, text: string) => {
    one.type(text);
    one.press("Send report");
    await settle();
  };
  return { api, report, late, outbox, send, lines: () => outbox.getSnapshot().map(unsentText) };
}

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe("Close gives up only the words of its own place (41)", () => {
  function calls() {
    const clock = new FakeClock();
    const scope = new SessionScope({ api: { block: jest.fn(), report: jest.fn() } as never, bus: new EventBus() });
    const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
    const { controller } = callRuntimeFor(scope, options)!;
    const layer = mountShimmed(CallLayer, { scope, api: scope.api, friends: [], ...options });
    const shown = () => (layer.render() as React.ReactElement<{ onAction: (key: string) => void }>).props;
    return { clock, scope, controller, shown, outbox: safetyOutboxFor(scope)! };
  }

  it.each(["I decline", "they give up"])("%s, then Close: the form in the chat still has them", (how) => {
    const t = calls();
    const chat = form(t.scope.api, t.outbox);
    chat.open();
    chat.type(WORDS);
    t.scope.bus.publish(ringing(incoming(t.clock)));
    if (how === "I decline") t.shown().onAction("decline");
    else t.scope.bus.publish(callEvent("call.cancelled"));
    expect(t.controller.snapshot().phase).toBe("ended");
    t.shown().onAction("dismiss");
    expect(chat.field()).toBe(WORDS);
  });

  it("the card's panel, closed with its form shut, leaves the profile's words", () => {
    const t = world();
    const profile = form(t.api, t.outbox, "profile");
    profile.open();
    profile.type(WORDS);
    const reported = { requestId: "r", accountId: FRIEND as AccountId, name: "sam" };
    const reporting = { api: t.api as never, outbox: t.outbox, blockPeer: jest.fn(), set: jest.fn(), open: reported };
    const panel = mountShimmed(PracticeReport, { reporting, reported, covered: () => false });
    elements(panel.render()).find(({ props }) => props.label === CLOSE)!.props.onPress!();
    panel.unmount();
    expect(profile.field()).toBe(WORDS);
  });
});

describe("an older report when a newer one was sent (43)", () => {
  const refused = () => new ApiError("invalid_request", 400);

  it("goes when it was clearly refused", async () => {
    const t = world(refused());
    const one = form(t.api, t.outbox);
    one.open();
    await t.send(one, WORDS);
    await t.send(one, "Other words.");
    expect([t.report.mock.calls.length, t.lines()]).toEqual([2, []]);
  });

  it("stays when nobody knows what became of it, says so, and only then goes again", async () => {
    const t = world(new ApiError("network", 0));
    const one = form(t.api, t.outbox);
    one.open();
    await t.send(one, WORDS);
    await t.send(one, "Other words.");
    expect(t.lines().join()).toContain("An earlier version may not have been sent.");
    await t.outbox.retry(FRIEND);
    expect([(t.report.mock.calls.at(-1)![0] as { text?: string }).text, t.lines()]).toEqual([WORDS, []]);
  });
});

describe("a late success (44)", () => {
  it.each([["", ""], ["More words.", "More words."]])("says its thanks; typed since: %j", async (since, left) => {
    const t = world(new ApiError("network", 0));
    const one = form(t.api, t.outbox);
    one.open();
    await t.send(one, WORDS);
    one.press("Hate");
    one.field(); // the screen is drawn with the new choice
    if (since !== "") one.type(since);
    for (const listener of t.late) listener({ kind: "report", report: t.report.mock.calls[0]![0] });
    expect(one.notices()).toContain("Thanks, we received your report.");
    expect(one.field()).toBe(left);
  });
});
