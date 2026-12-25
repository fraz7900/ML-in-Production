// T-053 S9: a person can say in words what happened when they report somebody.
import type { AccountId } from "@yaarian/shared";
import * as React from "react";
import { AccessibilityInfo, BackHandler, Keyboard, KeyboardAvoidingView, ScrollView, StyleSheet, TextInput } from "react-native";
import * as SecureStore from "expo-secure-store";

import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { Underneath } from "../src/ui/Underneath";
import { CallLayer } from "../src/ui/CallLayer";
import { CallOverlay } from "../src/ui/CallOverlay";
import { Screen } from "../src/ui/kit";
import { PracticeLayer } from "../src/ui/PracticeLayer";
import { PracticeReport } from "../src/ui/PracticeReport";
import { REPORT_WORDS_REFUSED_TEXT, SafetyPanel } from "../src/ui/ReportPanel";
import {
  leftText, ReportWords, REPORT_WORDS_FULL_TEXT, REPORT_WORDS_HINT, REPORT_WORDS_LABEL,
} from "../src/ui/ReportWords";
import { errorText } from "../src/viewmodel/errorText";
import { CLOSE } from "../src/viewmodel/practiceTexts";
import { cardPlace, SafetyOutbox, safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { FakeClock, incoming, ringing, settle } from "../test-support/callFakes";
import { FRIEND, ME, TOKEN } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { deferred } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));

const MARK = "zebra-1234";
const WORDS = `They said ${MARK} to me.`;

interface Props {
  children?: unknown;
  label?: string;
  behavior?: string;
  place?: string;
  style?: unknown;
  keyboardShouldPersistTaps?: string;
  value?: string;
  maxLength?: number;
  multiline?: boolean;
  accessibilityLabel?: string;
  disabled?: boolean;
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
const words = (tree: Element[]) => tree.flatMap(({ props }) => (typeof props.children === "string" ? [props.children] : []));

/** The real box, with a server that answers by hand. */
function world() {
  const sent: ReturnType<typeof deferred<void>>[] = [];
  const report = jest.fn<Promise<void>, [unknown]>(() => (sent.push(deferred<void>()), sent.at(-1)!.promise));
  const api = { report, block: jest.fn() };
  const outbox = new SafetyOutbox(api as never, new EventBus());
  /** A form: every mount is a screen that has just come. */
  const form = () => {
    const mount = mountShimmed(SafetyPanel, { api: api as never, target: { accountId: FRIEND, context: "profile" as const }, onBlocked: jest.fn(), outbox });
    const tree = () => elements(mount.render());
    const press = (label: string) => tree().find(({ props }) => props.label === label)!.props.onPress!();
    const field = () => tree().find(({ type }) => type === TextInput);
    const open = () => {
      press("Report");
      press("Harassment");
    };
    const type = (text: string) => field()!.props.onChangeText!(text);
    return { tree, press, field, open, type, value: () => field()?.props.value, unmount: mount.unmount };
  };
  const answer = async (error?: unknown) => {
    if (error === undefined) sent.at(-1)!.resolve();
    else sent.at(-1)!.reject(error);
    await settle();
  };
  return { api, report, outbox, form, answer };
}

let announced: string[] = [];
beforeEach(() => {
  announced = [];
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation((text) => void announced.push(text));
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void announced.push(text));
});
afterEach(() => jest.restoreAllMocks());

describe("the field", () => {
  it("stands below the categories with its label and the request to name nobody", () => {
    const t = world().form();
    t.open();
    expect(t.field()!.props).toMatchObject({ accessibilityLabel: REPORT_WORDS_LABEL, multiline: true, maxLength: 1000, value: "" });
    expect(words(t.tree())).toEqual(expect.arrayContaining([REPORT_WORDS_LABEL, REPORT_WORDS_HINT]));
    const order = t.tree().flatMap(({ type, props }) => (type === TextInput ? ["field"] : props.label === undefined ? [] : [props.label]));
    expect(order.slice(-3)).toEqual(["Other", "field", "Send report"]);
  });

  it("counts only when little is left, and says it only when it is full", () => {
    const t = world().form();
    t.open();
    const count = () => words(t.tree()).filter((text) => text.endsWith(" left"));
    t.type("a".repeat(899));
    expect(count()).toEqual([]);
    t.type("a".repeat(900));
    expect([count(), announced]).toEqual([[leftText(100)], []]);
    t.type("a".repeat(999));
    t.type("a".repeat(1000));
    t.type("a".repeat(1000));
    expect([count(), announced]).toEqual([[leftText(0)], [REPORT_WORDS_FULL_TEXT]]);
    expect(leftText(1)).toBe("1 character left");
  });
});

describe("what goes out", () => {
  it.each([["  ", undefined], [`  ${WORDS} \n`, WORDS]])("%j is sent as %j", async (typed, sent) => {
    const t = world();
    const form = t.form();
    form.open();
    form.type(typed);
    form.press("Send report");
    expect((t.report.mock.calls[0]![0] as { text?: string }).text).toBe(sent);
    await t.answer();
  });

  it("waits for the network in memory only, and goes again as it was", async () => {
    const t = world();
    const form = t.form();
    form.open();
    form.type(WORDS);
    form.press("Send report");
    await t.answer(new ApiError("network", 0));
    form.unmount();
    expect(t.outbox.getSnapshot()).toHaveLength(1);
    void t.outbox.retry(FRIEND);
    expect((t.report.mock.calls[1]![0] as { text?: string }).text).toBe(WORDS);
    await t.answer();
    expect([t.outbox.getSnapshot(), t.outbox.draft(FRIEND)]).toEqual([[], ""]);
    expect([SecureStore.setItemAsync, SecureStore.getItemAsync].map((one) => (one as jest.Mock).mock.calls.length)).toEqual([0, 0]);
  });
});

describe("a failed sending", () => {
  it.each([
    ["refused for the words", new ApiError("invalid_request", 400), WORDS, REPORT_WORDS_REFUSED_TEXT],
    ["refused with no words", new ApiError("invalid_request", 400), "", errorText("invalid_request")],
    ["no network", new ApiError("network", 0), WORDS, errorText("network")],
  ])("%s", async (_, error, typed, said) => {
    const t = world();
    const form = t.form();
    form.open();
    form.type(typed);
    form.press("Send report");
    await t.answer(error);
    expect([words(form.tree()).includes(said) || form.tree().some(({ props }) => (props as { text?: string }).text === said), form.value()])
      .toEqual([true, typed]);
  });
});

describe("when the words are gone", () => {
  it("after the report was sent", async () => {
    const t = world();
    const form = t.form();
    form.open();
    form.type(WORDS);
    form.press("Send report");
    await t.answer();
    expect([t.outbox.draft(FRIEND), form.field()]).toEqual(["", undefined]);
  });

  it("not those typed while it was on its way: they stay, and the form with them", async () => {
    const t = world();
    const form = t.form();
    form.open();
    form.type(WORDS);
    form.press("Send report");
    form.type(`${WORDS} And more.`);
    await t.answer();
    expect([t.outbox.draft(FRIEND), form.value()]).toEqual([`${WORDS} And more.`, `${WORDS} And more.`]);
  });

  it("not when a ring takes the screen away: the next form about that person has them", () => {
    const t = world();
    const first = t.form();
    first.open();
    first.type(WORDS);
    first.unmount();
    const second = t.form();
    second.open();
    expect(second.value()).toBe(WORDS);
  });

  it("at sign-out", () => {
    const t = world();
    t.outbox.setDraft(FRIEND, WORDS);
    t.outbox.close();
    t.outbox.setDraft(FRIEND, "late");
    expect(t.outbox.draft(FRIEND)).toBe("");
  });

  it("at Close of the box's line for that report", async () => {
    const t = world();
    const form = t.form();
    form.open();
    form.type(WORDS);
    form.press("Send report");
    await t.answer(new ApiError("network", 0));
    form.unmount();
    t.outbox.dismiss(FRIEND);
    expect(t.outbox.draft(FRIEND)).toBe("");
  });

  const panel = () => {
    const t = world();
    const set = jest.fn();
    const reporting = { api: t.api as never, outbox: t.outbox, blockPeer: jest.fn(), set, open: { requestId: "r", accountId: FRIEND, name: "sam" } };
    // Typed in this panel: only then is its "Close" about them (F-T-053-41).
    t.outbox.setDraft(FRIEND, WORDS);
    t.outbox.draftShownAt(FRIEND, cardPlace("r"));
    return { ...t, set, reporting };
  };

  it("at Close of the card's panel, not when a Block closes it", () => {
    const t = panel();
    const mount = mountShimmed(PracticeReport, { reporting: t.reporting, reported: t.reporting.open, covered: () => false });
    const tree = elements(mount.render());
    (tree.find(({ type }) => type === SafetyPanel)!.props as { onBlocked?: () => void }).onBlocked!();
    expect([t.outbox.draft(FRIEND), t.set.mock.calls.length]).toEqual([WORDS, 1]);
    tree.find(({ props }) => props.label === CLOSE)!.props.onPress!();
    expect([t.outbox.draft(FRIEND), t.set.mock.calls.length]).toEqual(["", 2]);
    mount.unmount();
  });

  it("at Android's back on that panel, which is its Close", () => {
    const t = panel();
    let back: () => unknown = () => undefined;
    jest.spyOn(BackHandler, "addEventListener").mockImplementation((_, handler) => {
      back = handler as () => unknown;
      return { remove: () => undefined };
    });
    const still = () => () => undefined;
    const practice = { subscribe: still, snapshot: () => null, answer: { subscribe: still, snapshot: () => ({ connecting: false }) } };
    mountShimmed(PracticeLayer, { practice: practice as never, calls: null, reporting: t.reporting }).render();
    back();
    expect([t.outbox.draft(FRIEND), t.set.mock.calls]).toEqual(["", [[null]]]);
  });
});

describe("on a call's screen", () => {
  function ended() {
    const clock = new FakeClock();
    const scope = new SessionScope({ api: { block: jest.fn(), report: jest.fn() } as never, bus: new EventBus() });
    const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
    const runtime = callRuntimeFor(scope, options)!;
    const mount = mountShimmed(CallLayer, { scope, api: scope.api, friends: [], ...options });
    const render = () => (mount.render() as React.ReactElement<{ safety: React.ReactElement<Props>; onAction: (key: string) => void }>).props;
    scope.bus.publish(ringing(incoming(clock)));
    runtime.controller.hangUp(runtime.controller.snapshot().gen, runtime.controller.snapshot().callId);
    const outbox = safetyOutboxFor(scope)!;
    const peer = runtime.controller.snapshot().peerId as AccountId;
    return { render, outbox, peer };
  }

  it("the words are gone at Close", () => {
    const t = ended();
    const shown = t.render();
    t.outbox.setDraft(t.peer, WORDS);
    t.outbox.draftShownAt(t.peer, shown.safety.props.place!);
    shown.onAction("dismiss");
    expect(t.outbox.draft(t.peer)).toBe("");
  });
});

describe("the keyboard does not lie over Send report", () => {
  const avoids = (tree: Element[]) => tree.filter(({ type, props }) => type === KeyboardAvoidingView && props.behavior === "padding");
  const model = { title: "t", status: "s", note: null, actions: [], showSafety: true, peerId: FRIEND, gen: 1, callId: null } as never;

  it("on a screen, the card's panel and both call screens", () => {
    const screen = avoids(elements(Screen({ title: "t", children: "x" })));
    expect(elements(screen[0]!.props.children).some(({ type }) => type === ScrollView)).toBe(true);
    const reporting = { api: {} as never, outbox: world().outbox, blockPeer: jest.fn(), set: jest.fn(), open: null };
    const panel = mountShimmed(PracticeReport, { reporting, reported: { requestId: "r", accountId: FRIEND, name: null }, covered: () => false });
    expect(avoids(elements(panel.render()))).toHaveLength(1);
    panel.unmount();
    expect(avoids(elements(CallOverlay({ model, onAction: () => undefined, safety: null })))).toHaveLength(1);
    const practice = { ...(model as object), time: null } as never;
    expect(avoids(elements(CallOverlay({ model: practice, onAction: () => undefined, safety: null })))).toHaveLength(1);
  });

  it("a call's screen keeps its room around it, and its buttons stay below what scrolls, also with the keyboard up", () => {
    const actions = [{ key: "decline", label: "Decline", kind: "danger" }];
    const tree = elements(CallOverlay({ model: { ...(model as object), actions } as never, onAction: () => undefined, safety: null }));
    // The keyboard's view sets its own lower padding: the room of 24 has to be outside it (F-T-053-42).
    expect([tree[0]!.type, StyleSheet.flatten(tree[0]!.props.style as never)]).toEqual(["SafeAreaView", expect.objectContaining({ padding: 24 })]);
    // It fills the screen, so that the buttons lie at the lower edge and what is above them takes the rest.
    expect(StyleSheet.flatten(avoids(tree)[0]!.props.style as never)).toMatchObject({ flex: 1 });
    const [scroll, buttons] = React.Children.toArray(avoids(tree)[0]!.props.children as React.ReactNode) as React.ReactElement<Props>[];
    expect([scroll!.type, scroll!.props.keyboardShouldPersistTaps]).toEqual([ScrollView, "handled"]);
    expect(elements(scroll!.props.children).filter(({ props }) => props.label === "Decline")).toHaveLength(0);
    expect(elements(buttons).some(({ props }) => props.label === "Decline")).toBe(true);
  });

  it("an open keyboard closes when a call's screen comes", () => {
    const dismiss = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => undefined);
    const under = (overlay: boolean) => {
      const calls = { subscribe: () => () => undefined, snapshot: () => ({ overlay }) };
      dismiss.mockClear();
      mountShimmed(Underneath, { calls: calls as never, children: "app" }).render();
      return dismiss.mock.calls.length;
    };
    expect([under(false), under(true)]).toEqual([0, 1]);
  });
});

describe("the words are written nowhere", () => {
  it("not into a log, an error, an announcement or the box's line", async () => {
    const logs = (["log", "info", "warn", "error", "debug", "trace"] as const).map((level) =>
      jest.spyOn(console, level).mockImplementation(() => undefined));
    const t = world();
    const form = t.form();
    form.open();
    form.type(WORDS);
    for (const error of [new ApiError("invalid_request", 400), new ApiError("network", 0), new Error("crash")]) {
      form.press("Send report");
      await t.answer(error);
    }
    form.unmount();
    const line = JSON.stringify(t.outbox.getSnapshot().map((person) => [person.name, person.accountId]));
    const client = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl: jest.fn() });
    const tooLong = await client.report({ targetAccountId: FRIEND, context: "profile", category: "other", text: MARK.repeat(200) })
      .then(() => "", (error: Error) => `${error.message} ${error.stack} ${JSON.stringify(error)}`);
    expect(tooLong).not.toBe("");
    const seen = JSON.stringify([logs.map((log) => log.mock.calls), announced, line, tooLong]);
    expect(seen).not.toContain(MARK);
  });
});
