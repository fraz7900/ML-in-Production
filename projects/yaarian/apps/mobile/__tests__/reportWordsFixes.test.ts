// T-053 S9, fix pass 1: whose words a "Close" gives up, what is said of an older report, a late success.
import type { AccountId } from "@yaarian/shared";
import * as React from "react";
import { AccessibilityInfo, KeyboardAvoidingView, ScrollView, StyleSheet, TextInput } from "react-native";

import { ApiClient } from "../src/api/client";

import { ApiError } from "../src/api/errors";
import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { Screen } from "../src/ui/kit";
import { PracticeReport } from "../src/ui/PracticeReport";
import { makeGuardClock } from "../test-support/safetyHelpers";
import { REPORT_WORDS_LONG_TEXT, REPORT_WORDS_REFUSED_TEXT, SafetyPanel } from "../src/ui/ReportPanel";
import { ReportWords } from "../src/ui/ReportWords";
import { errorText } from "../src/viewmodel/errorText";
import { CLOSE } from "../src/viewmodel/practiceTexts";
import { SafetyOutbox, safetyOutboxFor, unsentText } from "../src/viewmodel/safetyOutbox";
import { callEvent, FakeClock, incoming, ringing, settle } from "../test-support/callFakes";
import { FRIEND, ME, TOKEN } from "../test-support/fixtures";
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
  style?: unknown;
  keyboardShouldPersistTaps?: string;
  importantForAutofill?: string;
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

function form(api: unknown, outbox: SafetyOutbox | null, context: "profile" | "chat" = "chat", accountId: string = FRIEND) {
  const clock = makeGuardClock();
  const target = { accountId: accountId as AccountId, context };
  const mount = mountShimmed(SafetyPanel, { api: api as never, target, onBlocked: jest.fn(), outbox, now: clock.now });
  const tree = () => elements(mount.render());
  const press = (label: string) => tree().find(({ props }) => props.label === label)!.props.onPress!();
  return {
    press,
    open: () => (press("Report"), tree(), clock.pass(), press("Harassment")),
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

const OTHER = "acct_DDDDDDDDDDDDDDDDDDDDDD" as AccountId;
const THANKS = "Thanks, we received your report.";
const network = () => new ApiError("network", 0);

describe("the words belong to one person and one place (46)", () => {
  it("a form about somebody else never has them, and each person keeps their own", () => {
    const t = world();
    t.outbox.setDraft(FRIEND as AccountId, WORDS);
    const other = form(t.api, t.outbox, "chat", OTHER);
    other.open();
    expect(other.field()).toBe("");
    other.type("Something else.");
    expect([t.outbox.draft(FRIEND as AccountId), other.field()]).toEqual([WORDS, "Something else."]);
  });

  it("the card's Close gives up the words that its own form showed", () => {
    const t = world();
    t.outbox.setDraft(FRIEND as AccountId, WORDS);
    const reported = { requestId: "r", accountId: FRIEND as AccountId, name: "sam" };
    const reporting = { api: t.api as never, outbox: t.outbox, blockPeer: jest.fn(), set: jest.fn(), open: reported };
    const panel = mountShimmed(PracticeReport, { reporting, reported, covered: () => false });
    const tree = elements(panel.render());
    const own = mountShimmed(SafetyPanel, tree.find(({ type }) => type === SafetyPanel)!.props as never);
    elements(own.render()).find(({ props }) => props.label === "Report")!.props.onPress!();
    own.render();
    tree.find(({ props }) => props.label === CLOSE)!.props.onPress!();
    expect(t.outbox.draft(FRIEND as AccountId)).toBe("");
  });

  it("a place is forgotten with its words", () => {
    const t = world();
    const me = FRIEND as AccountId;
    t.outbox.setDraft(me, WORDS);
    t.outbox.draftShownAt(me, "there");
    t.outbox.setDraft(me, "");
    t.outbox.setDraft(me, "Typed somewhere else.");
    t.outbox.giveUpDraft(me, "there");
    expect(t.outbox.draft(me)).toBe("Typed somewhere else.");
  });

  it("a change is told to the screens", () => {
    const t = world();
    const told = jest.fn();
    t.outbox.subscribe(told);
    t.outbox.setDraft(FRIEND as AccountId, WORDS);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it("Close of the box keeps words that are not those of its report", async () => {
    const t = world(network());
    const one = form(t.api, t.outbox);
    one.open();
    await t.send(one, WORDS);
    one.type("Typed since.");
    one.unmount();
    t.outbox.dismiss(FRIEND as AccountId);
    expect(t.outbox.draft(FRIEND as AccountId)).toBe("Typed since.");
  });

  it("declining a ring gives up nothing, also words typed on that call", () => {
    const clock = new FakeClock();
    const scope = new SessionScope({ api: { block: jest.fn(), report: jest.fn() } as never, bus: new EventBus() });
    const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
    callRuntimeFor(scope, options);
    const layer = mountShimmed(CallLayer, { scope, api: scope.api, friends: [], ...options });
    scope.bus.publish(ringing(incoming(clock)));
    const shown = (layer.render() as React.ReactElement<{ safety: React.ReactElement<{ place: string }>; onAction: (key: string) => void }>).props;
    const outbox = safetyOutboxFor(scope)!;
    outbox.setDraft(FRIEND as AccountId, WORDS);
    outbox.draftShownAt(FRIEND as AccountId, shown.safety.props.place);
    shown.onAction("decline");
    expect(outbox.draft(FRIEND as AccountId)).toBe(WORDS);
  });
});

describe("what a failed sending says (46, 47)", () => {
  it.each([
    ["bad_request", REPORT_WORDS_REFUSED_TEXT],
    ["internal", errorText("internal")],
  ] as const)("%s with words", async (code, said) => {
    const t = world(new ApiError(code, 400));
    const one = form(t.api, t.outbox);
    one.open();
    await t.send(one, WORDS);
    expect(one.notices()).toContain(said);
  });

  it("words over the limit are refused by the app, which says that they are too long", async () => {
    const fetchImpl = jest.fn();
    const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl });
    const one = form(api, new SafetyOutbox(api, new EventBus()));
    one.open();
    one.type("a".repeat(1001));
    one.press("Send report");
    await settle();
    expect([fetchImpl.mock.calls.length, one.notices().includes(REPORT_WORDS_LONG_TEXT)]).toEqual([0, true]);
  });
});

describe("a form without the session's box (46)", () => {
  it("is empty again after its thanks, and stays with words typed since the tap", async () => {
    const t = world();
    const one = form(t.api, null);
    one.open();
    await t.send(one, WORDS);
    one.open();
    expect(one.field()).toBe("");
    one.type(WORDS);
    one.press("Send report");
    one.type("Typed since.");
    one.field(); // the screen is drawn with what was typed
    await settle();
    expect(one.field()).toBe("Typed since.");
  });
});

describe("older and late reports, the other ways (43, 44)", () => {
  it("a refused report from another place stays as it was", async () => {
    const t = world(new ApiError("invalid_request", 400));
    const chat = form(t.api, t.outbox);
    chat.open();
    await t.send(chat, WORDS);
    chat.unmount();
    const profile = form(t.api, t.outbox, "profile");
    profile.open();
    await t.send(profile, "Other words.");
    expect(t.lines()).toEqual(["Your report about this person may not have been sent. Try again."]);
  });

  it("one that nobody knew about stays, also when its second try was refused", async () => {
    const t = world(network(), new ApiError("invalid_request", 400));
    const one = form(t.api, t.outbox);
    one.open();
    await t.send(one, WORDS);
    await t.send(one, WORDS);
    await t.send(one, "Other words.");
    expect(t.lines()).toHaveLength(1);
  });

  it("one that was refused and then met no answer in the box stays too", async () => {
    const t = world(new ApiError("invalid_request", 400), network());
    const one = form(t.api, t.outbox);
    one.open();
    await t.send(one, WORDS);
    one.unmount();
    await t.outbox.retry(FRIEND as AccountId);
    const two = form(t.api, t.outbox);
    two.open();
    await t.send(two, "Other words.");
    expect(t.lines()).toHaveLength(1);
  });

  it("an older one that arrives late takes nothing from a newer one", async () => {
    const t = world(new ApiError("invalid_request", 400), network());
    const one = form(t.api, t.outbox);
    one.open();
    await t.send(one, WORDS);
    await t.send(one, "Other words.");
    one.unmount(); // the box has both
    for (const listener of t.late) listener({ kind: "report", report: t.report.mock.calls[0]![0] });
    expect(t.lines()).toEqual(["Your report about this person may not have been sent. Try again."]);
  });

  it("with nothing changed, a late success also closes the form", async () => {
    const t = world(network());
    const one = form(t.api, t.outbox);
    one.open();
    await t.send(one, WORDS);
    for (const listener of t.late) listener({ kind: "report", report: t.report.mock.calls[0]![0] });
    expect([one.field(), one.notices().includes(THANKS)]).toEqual([undefined, true]);
  });

  it("a form that came after the failure thanks for the words that it shows and that have arrived", async () => {
    const t = world(network());
    const first = form(t.api, t.outbox);
    first.open();
    await t.send(first, WORDS);
    first.unmount();
    const second = form(t.api, t.outbox);
    second.open();
    expect(second.field()).toBe(WORDS);
    await t.outbox.retry(FRIEND as AccountId);
    expect([second.field(), second.notices().includes(THANKS)]).toEqual(["", true]);
  });
});

describe("the field and the screens (46)", () => {
  it("the field takes no autofill and has a smallest and a largest height", () => {
    const tree = elements(React.createElement(ReportWords, { value: "", onChange: () => undefined }));
    const field = tree.find(({ type }) => type === TextInput)!.props;
    expect(field.importantForAutofill).toBe("no");
    expect(StyleSheet.flatten(field.style as never)).toMatchObject({ minHeight: 96, maxHeight: 200 });
  });

  it("a screen fills the room above the keyboard and takes a tap while it is up", () => {
    const tree = elements(Screen({ title: "t", children: "x" }));
    const avoids = tree.find(({ type }) => type === KeyboardAvoidingView)!.props;
    expect(StyleSheet.flatten(avoids.style as never)).toMatchObject({ flex: 1 });
    expect(tree.find(({ type }) => type === ScrollView)!.props.keyboardShouldPersistTaps).toBe("handled");
  });
});
