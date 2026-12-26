// T-053 S9d: the keyboard and the buttons of a call's screen that has just come, and words that have arrived.
import type { AccountId } from "@yaarian/shared";
import * as React from "react";
import { AccessibilityInfo, BackHandler, Keyboard, TextInput } from "react-native";

import { ApiError } from "../src/api/errors";
import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { CallOverlay } from "../src/ui/CallOverlay";
import { PracticeLayer } from "../src/ui/PracticeLayer";
import { makeGuardClock } from "../test-support/safetyHelpers";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { ReportWords } from "../src/ui/ReportWords";
import { CALL_TAP_GUARD_MS, useCallArrival } from "../src/ui/useCallArrival";
import { SafetyOutbox, safetyOutboxFor, unsentText } from "../src/viewmodel/safetyOutbox";
import { CALL_B, FakeClock, incoming, ringing, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));

const WORDS = "They said something to me.";

interface Props { children?: unknown; label?: string; text?: string | null; onPress?: () => void; onChangeText?: (words: string) => void }
interface Element { type: unknown; props: Props }
interface OverlayProps { safety: React.ReactElement; onAction: (key: string) => void; ready: () => boolean }
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const { type } = node;
  const props = node.props as Props;
  if (type === ReportWords) return elements((type as (p: unknown) => unknown)(props));
  return [{ type, props }, ...elements(props.children)];
}

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe("the keyboard closes whenever a call's screen comes (96)", () => {
  it("whatever was open: the call's own layer closes it, also for the next call", () => {
    const dismiss = jest.spyOn(Keyboard, "dismiss").mockImplementation(() => undefined);
    const clock = new FakeClock();
    const scope = new SessionScope({ api: { block: jest.fn(), report: jest.fn() } as never, bus: new EventBus() });
    const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
    const { controller } = callRuntimeFor(scope, options)!;
    // Mounted long before the ring, as in the app: nothing under it has to change.
    mountShimmed(CallLayer, { scope, api: scope.api, friends: [], ...options }).render();
    expect(dismiss).not.toHaveBeenCalled();
    scope.bus.publish(ringing(incoming(clock)));
    expect(dismiss).toHaveBeenCalledTimes(1);
    // The person types on this call's screen: the call going on does not close their keyboard.
    controller.hangUp(controller.snapshot().gen, controller.snapshot().callId);
    expect(dismiss).toHaveBeenCalledTimes(1);
  });
});

function app() {
  const clock = new FakeClock();
  const scope = new SessionScope({ api: { block: jest.fn(), report: jest.fn() } as never, bus: new EventBus() });
  const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
  const { controller } = callRuntimeFor(scope, options)!;
  const layer = mountShimmed(CallLayer, { scope, api: scope.api, friends: [], ...options });
  layer.render();
  const shown = () => (layer.render() as React.ReactElement<OverlayProps>).props;
  /** The call's own panel, mounted once, as on the screen. */
  let panel: ReturnType<typeof mountShimmed> | null = null;
  const form = () => {
    panel ??= mountShimmed(SafetyPanel, shown().safety.props as never);
    const tree = () => elements(panel!.render());
    return { tree, press: (label: string) => tree().find(({ props }) => props.label === label)!.props.onPress!() };
  };
  /** A finger on a button of the call's screen. */
  const tap = (label: string) =>
    elements(CallOverlay(shown() as never)).find(({ props }) => props.label === label)!.props.onPress!();
  return { clock, scope, controller, shown, form, tap, outbox: safetyOutboxFor(scope)! };
}

describe("a call's screen that has just come takes no tap for half a second (97)", () => {
  it("neither the ring's buttons nor, after a double tap, Close", () => {
    const t = app();
    t.scope.bus.publish(ringing(incoming(t.clock)));
    t.clock.advance(CALL_TAP_GUARD_MS - 1);
    t.tap("Decline"); // the finger that was typing
    expect(t.controller.snapshot().phase).toBe("incomingRinging");
    t.clock.advance(1);
    t.tap("Decline");
    expect(t.controller.snapshot().phase).toBe("ended");
    t.tap("Close"); // the second tap of a double tap
    expect(t.controller.snapshot().phase).toBe("ended");
    t.clock.advance(CALL_TAP_GUARD_MS);
    t.tap("Close");
    expect(t.controller.snapshot().phase).toBe("idle");
    expect(CALL_TAP_GUARD_MS).toBe(500);
  });

  it("the phone's time set back leaves no button dead: the guard counts elapsed time, which goes on", () => {
    const t = app();
    t.scope.bus.publish(ringing(incoming(t.clock)));
    jest.spyOn(Date, "now").mockReturnValue(0);
    t.clock.advance(CALL_TAP_GUARD_MS);
    expect(t.shown().ready!()).toBe(true);
  });
});

describe("the half second starts only when the button under the finger changes (106)", () => {
  it("'End call' stands from joining to active, 'Cancel' from calling to ringing: a tap on it is not lost", () => {
    let now = 10_000;
    let snapshot = { phase: "joining", callId: "a", overlay: true };
    let listener: () => void = () => undefined;
    const calls = { snapshot: () => snapshot, subscribe: (next: () => void) => ((listener = next), () => undefined) };
    const mount = mountShimmed((p: { c: never }) => useCallArrival(p.c, () => now), { c: calls as never });
    mount.render();
    const to = (phase: string) => {
      snapshot = { ...snapshot, phase };
      listener();
      return mount.render()();
    };
    for (const [from, next] of [["joining", "active"], ["outgoingStarting", "outgoingRinging"]] as const) {
      to(from);
      now += CALL_TAP_GUARD_MS;
      expect(to(next)).toBe(true);
    }
    expect(to("ended")).toBe(false); // "Close" came under the finger
  });
});

describe("whose words a Close gives up (63, 65)", () => {
  const draft = (t: ReturnType<typeof app>) => t.outbox.draft(FRIEND as AccountId);
  const close = (t: ReturnType<typeof app>) => t.shown().onAction("dismiss");

  it("typed on the ring's form, shut again, then declined: Close gives them up", () => {
    const t = app();
    t.scope.bus.publish(ringing(incoming(t.clock)));
    const form = t.form();
    form.press("Report");
    t.outbox.setDraft(FRIEND as AccountId, WORDS);
    form.tree();
    form.press("Report"); // shut
    t.shown().onAction("decline");
    close(t);
    expect(draft(t)).toBe("");
  });

  it("a form that stayed shut has shown nothing: Close leaves the chat's words", () => {
    const t = app();
    t.outbox.setDraft(FRIEND as AccountId, WORDS);
    t.scope.bus.publish(ringing(incoming(t.clock)));
    t.form().tree();
    t.shown().onAction("decline");
    close(t);
    expect(draft(t)).toBe(WORDS);
  });

  it("words shown on one call are not given up by the Close of the next", () => {
    const t = app();
    t.scope.bus.publish(ringing(incoming(t.clock)));
    t.outbox.setDraft(FRIEND as AccountId, WORDS);
    t.form().press("Report");
    t.form().tree();
    t.shown().onAction("decline");
    t.scope.bus.publish(ringing(incoming(t.clock, { id: CALL_B })));
    t.shown().onAction("decline");
    close(t);
    expect(draft(t)).toBe(WORDS);
  });

  it("Android's back on the card's panel leaves a profile's words, as its Close does", () => {
    const outbox = new SafetyOutbox({ report: jest.fn(), block: jest.fn() } as never, new EventBus());
    outbox.setDraft(FRIEND as AccountId, WORDS);
    let back: () => unknown = () => undefined;
    jest.spyOn(BackHandler, "addEventListener").mockImplementation((_, handler) => {
      back = handler as () => unknown;
      return { remove: () => undefined };
    });
    const still = () => () => undefined;
    const practice = { subscribe: still, snapshot: () => null, answer: { subscribe: still, snapshot: () => ({ connecting: false }) } };
    const reporting = { api: {} as never, outbox, blockPeer: jest.fn(), set: jest.fn(), open: { requestId: "r", accountId: FRIEND as AccountId, name: "sam" } };
    mountShimmed(PracticeLayer, { practice: practice as never, calls: null, reporting }).render();
    back();
    expect(outbox.draft(FRIEND as AccountId)).toBe(WORDS);
  });
});

describe("thanks and marks, the ways nobody tried (61, 65)", () => {
  const network = () => new ApiError("network", 0);
  const world = (...answers: unknown[]) => {
    const report = jest.fn<Promise<void>, [unknown]>(async () => {
      const error = answers.shift();
      if (error !== undefined) throw error;
    });
    const outbox = new SafetyOutbox({ report, block: jest.fn() } as never, new EventBus());
    const form = (accountId: string = FRIEND) => {
      const clock = makeGuardClock();
      const mount = mountShimmed(SafetyPanel, {
        api: { report } as never, target: { accountId: accountId as AccountId, context: "chat" as const }, onBlocked: jest.fn(), outbox, now: clock.now,
      });
      const tree = () => elements(mount.render());
      const press = (label: string) => tree().find(({ props }) => props.label === label)!.props.onPress!();
      const send = async (words: string) => {
        tree().find(({ type }) => type === TextInput)!.props.onChangeText!(words);
        press("Send report");
        await settle();
      };
      return { tree, press, send, open: () => (press("Report"), tree(), clock.pass(), press("Harassment")), unmount: mount.unmount };
    };
    return { report, outbox, form };
  };

  it("nothing keeps the words of a report that was sent, dropped or closed", async () => {
    const t = world(new ApiError("invalid_request", 400), undefined, network());
    const one = t.form();
    one.open();
    await one.send(WORDS);
    await one.send("Sent."); // drops the refused one
    one.open();
    await one.send("Closed in the box.");
    one.unmount();
    t.outbox.dismiss(FRIEND as AccountId);
    const kept = Object.entries(t.outbox).filter(([, value]) => value instanceof Map || value instanceof Set);
    expect(JSON.stringify(kept.map(([, value]) => [...(value as Set<unknown>)]))).not.toMatch(/They said|Sent\.|Closed in/);
  });

  const chatForm = (outbox: SafetyOutbox, report: unknown) => {
    const clock = makeGuardClock();
    const mount = mountShimmed(SafetyPanel, { api: { report } as never, target: { accountId: FRIEND as AccountId, context: "chat" as const }, onBlocked: jest.fn(), outbox, now: clock.now });
    const tree = () => elements(mount.render());
    const press = (label: string) => tree().find(({ props }) => props.label === label)!.props.onPress!();
    const type = (words: string) => (tree().find(({ type: kind }) => kind === TextInput)!.props.onChangeText!(words), tree());
    return { tree, press, type, open: () => (press("Report"), tree(), clock.pass(), press("Harassment")), unmount: mount.unmount };
  };

  it.each([["refused", new ApiError("invalid_request", 400)], ["no answer", new ApiError("network", 0)]])(
    "%s on the call's own form, then Close on the ended call: nothing of it is held (107)",
    async (_, error) => {
      const t = world(error);
      const request = { kind: "report", report: { targetAccountId: FRIEND, context: "call", category: "harassment", text: WORDS } } as never;
      t.outbox.started(request);
      t.outbox.failed(request, error);
      t.outbox.show(request, "sam", 1, "call");
      t.outbox.settled(1); // the panel has had its answer
      t.outbox.read("call");
      const kept = Object.values(t.outbox).filter((value) => value instanceof Map || value instanceof Set);
      expect(JSON.stringify(kept.map((value) => [...(value as Set<unknown>)]))).not.toContain(WORDS);
    },
  );

  it("closed in the box during 'Try again', it fails, a newer one is sent: still an earlier version (108)", async () => {
    let fail: (error: unknown) => void = () => undefined;
    const report = jest.fn()
      .mockRejectedValueOnce(new ApiError("network", 0))
      .mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
      .mockResolvedValue(undefined);
    const outbox = new SafetyOutbox({ report, block: jest.fn() } as never, new EventBus());
    const form = chatForm(outbox, report);
    form.open();
    form.type(WORDS);
    form.press("Send report");
    await settle();
    outbox.gone("chat");
    const again = outbox.retry(FRIEND as AccountId);
    outbox.dismiss(FRIEND as AccountId);
    fail(new ApiError("invalid_request", 400)); // the first answer left its fate open: a later refusal does not close it
    await again;
    form.type("Other words.");
    form.press("Send report");
    await settle();
    expect(outbox.getSnapshot().map(unsentText)[0]).toContain("An earlier version");
  });

  it("an older version arrives late while the changed one is on its way and fails: the changed one is not lost (109)", async () => {
    let fail: (error: unknown) => void = () => undefined;
    const late = new Set<(request: unknown) => void>();
    const report = jest.fn().mockRejectedValueOnce(new ApiError("network", 0)).mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    const outbox = new SafetyOutbox({ report, block: jest.fn(), lateSuccess: late } as never, new EventBus());
    const form = chatForm(outbox, report);
    form.open();
    form.type(WORDS);
    form.press("Send report");
    await settle();
    form.type("Other words.");
    form.press("Send report");
    for (const listener of late) listener({ kind: "report", report: report.mock.calls[0]![0] });
    fail(new ApiError("network", 0));
    await settle();
    expect(form.tree().map(({ props }) => props.text)).not.toContain("Thanks, we received your report.");
    form.unmount();
    expect(outbox.getSnapshot()[0]!.requests).toMatchObject([{ report: { text: "Other words." } }]);
  });

  it("an earlier version that is sent again from the form is no earlier version any more", async () => {
    const t = world(network(), undefined, network());
    const one = t.form();
    one.open();
    await one.send(WORDS);
    await one.send("Other words.");
    one.open();
    await one.send(WORDS);
    one.unmount();
    expect(t.outbox.getSnapshot().map(unsentText)).toEqual(["Your report about this person may not have been sent. Try again."]);
  });

  it("no thanks in an open form that shows other words than those that arrived", async () => {
    const t = world(network());
    const first = t.form();
    first.open();
    await first.send(WORDS);
    first.unmount();
    const second = t.form();
    second.open();
    second.tree().find(({ type }) => type === TextInput)!.props.onChangeText!("Something else.");
    second.tree();
    await t.outbox.retry(FRIEND as AccountId);
    expect(second.tree().map(({ props }) => props.text)).not.toContain("Thanks, we received your report.");
  });

  it.each(["the form about somebody else", "a form that is shut"])("no thanks in %s when the box has sent words", async (where) => {
    const t = world(network());
    const first = t.form();
    first.open();
    await first.send(WORDS);
    first.unmount();
    t.outbox.setDraft("acct_DDDDDDDDDDDDDDDDDDDDDD" as AccountId, WORDS);
    const other = t.form(where === "a form that is shut" ? FRIEND : "acct_DDDDDDDDDDDDDDDDDDDDDD");
    if (where !== "a form that is shut") other.open();
    other.tree();
    await t.outbox.retry(FRIEND as AccountId);
    expect(other.tree().map(({ props }) => props.text)).not.toContain("Thanks, we received your report.");
  });
});

describe("the call's screen says and keeps what it must (98)", () => {
  it("draws the note and is read alone", () => {
    const model = { title: "t", status: "s", note: "Answering is not available yet.", actions: [], showSafety: false, peerId: FRIEND, gen: 1, callId: null };
    const tree = elements(CallOverlay({ model: model as never, onAction: () => undefined, safety: null }));
    expect(tree.map(({ props }) => props.text)).toContain(model.note);
    // Also clear of the system's bar at the lower edge, where the buttons lie.
    expect(tree[0]!.props).toMatchObject({ accessibilityViewIsModal: true, edges: ["bottom"] });
  });
});

describe("words that have arrived are not sent again (62)", () => {
  it("the first sending arrives late while the second fails: nothing says that it was not sent", async () => {
    const late = new Set<(request: unknown) => void>();
    let failSecond: (error: unknown) => void = () => undefined;
    const network = () => new ApiError("network", 0);
    const report = jest.fn<Promise<void>, [unknown]>()
      .mockRejectedValueOnce(network())
      .mockImplementationOnce(() => new Promise<void>((_, reject) => (failSecond = reject)));
    const outbox = new SafetyOutbox({ report, block: jest.fn(), lateSuccess: late } as never, new EventBus());
    const clock = makeGuardClock();
    const mount = mountShimmed(SafetyPanel, {
      api: { report } as never, target: { accountId: FRIEND as AccountId, context: "chat" as const }, onBlocked: jest.fn(), outbox, now: clock.now,
    });
    const tree = () => elements(mount.render());
    const press = (label: string) => tree().find(({ props }) => props.label === label)!.props.onPress!();
    press("Report");
    tree();
    clock.pass();
    press("Harassment");
    tree().find(({ type }) => type === TextInput)!.props.onChangeText!(WORDS);
    press("Send report");
    await settle();
    press("Send report");
    for (const listener of late) listener({ kind: "report", report: report.mock.calls[0]![0] });
    failSecond(network());
    await settle();
    expect(tree().map(({ props }) => props.text)).toContain("Thanks, we received your report.");
    mount.unmount();
    expect(outbox.getSnapshot().map(unsentText)).toEqual([]);
  });
});
