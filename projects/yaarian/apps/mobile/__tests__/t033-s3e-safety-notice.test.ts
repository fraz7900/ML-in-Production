/**
 * T-033 S3e (F-T-033-541, D-351): a block or a report that fails after the person has left its screen must reach them,
 * on whatever screen they are on, until they act. And the two tests of F-T-033-542. Fix pass 1 adds what the reviewer's
 * reproductions (t033-s3e-opus-r1.test.ts) do not hold.
 */
import type { AccountId, CallId, MessageId } from "@yaarian/shared";
import * as React from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet } from "react-native";

import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { CallOverlay } from "../src/ui/CallOverlay";
import { makeGuardClock } from "../test-support/safetyHelpers";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { Row } from "../src/ui/kit";
import { SafetyNotices } from "../src/ui/SafetyNotices";
import { ChatScreen } from "../src/screens/ChatScreen";
import { DiscoveryScreen } from "../src/screens/DiscoveryScreen";
import { FriendsScreen } from "../src/screens/FriendsScreen";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { consentSyncFor } from "../src/viewmodel/consentSync";
import { DISCOVERY_LABELS } from "../src/viewmodel/labels";
import { safetyOutboxFor, unsentText, type SafetyOutbox } from "../src/viewmodel/safetyOutbox";
import { blockEvent, CALL_B, callEvent, FakeClock, incoming, ringing } from "../test-support/callFakes";
import { FRIEND, FRIENDSHIP, jsonResponse, ME } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, iso, type Sent } from "../test-support/pr200";
import { mountShimmed } from "../test-support/reactShim";
import { deferred, sessionOf } from "../test-support/storageFakes";
import { loaderOf, setLoaders } from "../test-support/uiHarness";

/** Effect cleanups, in the order the effects ran: running a mount's own is that screen going away. */
const mockCleanups: (() => void)[] = [];
/** One entry each time a store tells a component to draw again. */
const mockRedraws: number[] = [];
jest.mock("react", () => {
  const hooks = (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(
    jest.requireActual("react"),
  ) as unknown as typeof import("react");
  return {
    ...hooks,
    useEffect: (effect: () => unknown) =>
      hooks.useEffect(() => {
        const cleanup = effect();
        if (typeof cleanup === "function") mockCleanups.push(cleanup as () => void);
      }),
    // The shim alone never subscribes, so a component that would not appear by itself would pass (F-T-033-589).
    useSyncExternalStore: (subscribe: (listener: () => void) => () => void, getSnapshot: () => unknown) => {
      hooks.useEffect(() => void mockCleanups.push(subscribe(() => mockRedraws.push(1))), []);
      return getSnapshot();
    },
  };
});
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => (jest.requireActual("../test-support/uiHarness") as typeof import("../test-support/uiHarness")).nextLoader(),
}));

afterEach(() => {
  mockCleanups.length = 0;
  mockRedraws.length = 0;
  jest.useRealTimers();
});

const SAM = FRIEND as AccountId;
const KIM = "acct_KKKKKKKKKKKKKKKKKKKKKK" as AccountId;
const block = (accountId: AccountId) => ({ kind: "block", accountId }) as const;
const report = (accountId: AccountId, category: "harassment" | "hate" = "harassment") =>
  ({ kind: "report", report: { targetAccountId: accountId, context: "profile", category } }) as const;

/** A session scope over a fake API whose block and report requests answer when the test says so. */
function world() {
  const sent: { kind: "block" | "report"; input: unknown; reply: ReturnType<typeof deferred<void>> }[] = [];
  const request = (kind: "block" | "report") =>
    jest.fn((input: unknown) => {
      const reply = deferred<void>();
      sent.push({ kind, input, reply });
      return reply.promise;
    });
  const api = { block: request("block"), report: request("report"), getProfile: () => new Promise<never>(() => undefined) };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  const outbox = safetyOutboxFor(scope)!;
  const fail = async (index: number) => {
    sent[index]!.reply.reject(new ApiError("network", 0));
    await flush();
  };
  const succeed = async (index: number) => {
    sent[index]!.reply.resolve();
    await flush();
  };
  return { api, scope, outbox, sent, fail, succeed };
}

type Found = React.ReactElement<Record<string, unknown>>;
function find(node: unknown, match: (element: Found) => boolean): Found[] {
  if (Array.isArray(node)) return node.flatMap((child) => find(child, match));
  if (!React.isValidElement(node)) return [];
  const element = node as Found;
  return [...(match(element) ? [element] : []), ...Object.values(element.props).flatMap((value) => find(value, match))];
}
const byLabel = (tree: unknown, label: string): Found => find(tree, (element) => element.props.label === label)[0]!;
const press = (tree: unknown, label: string) => (byLabel(tree, label).props.onPress as () => void)();
const texts = (tree: unknown): string =>
  JSON.stringify(tree, (key, value) => (typeof value === "function" || key === "_owner" ? undefined : value));

type PanelProps = Parameters<typeof SafetyPanel>[0];
/** One screen's Report and Block controls; `leave` is that screen going away. */
function panel(w: ReturnType<typeof world>, overrides: Partial<PanelProps> = {}) {
  const onBlocked = jest.fn();
  const clock = makeGuardClock();
  const props: PanelProps = { api: w.api as never, target: { accountId: SAM, context: "profile" }, name: "Sam", outbox: w.outbox, onBlocked, now: clock.now, ...overrides };
  const mounted = mountShimmed(SafetyPanel, props);
  const before = mockCleanups.length;
  mounted.render();
  const own = mockCleanups.splice(before);
  const render = () => mounted.render();
  const sendReport = () => {
    press(render(), "Report");
    render();
    clock.pass();
    press(render(), "Harassment");
    press(render(), "Send report");
  };
  const block = () => {
    press(render(), "Block");
    if (props.target.context !== "call") {
      render();
      clock.pass();
      press(render(), "Block");
    }
  };
  return { props, onBlocked, render, sendReport, block, leave: () => own.forEach((cleanup) => cleanup()) };
}

/** The box as the app draws it. */
const box = (outbox: SafetyOutbox, blockPeer?: (id: AccountId) => Promise<"ok" | "failed">) => {
  const mounted = mountShimmed(SafetyNotices, { outbox, ...(blockPeer === undefined ? {} : { blockPeer }) });
  return () => mounted.render();
};
const said = (tree: unknown): string => find(tree, (element) => element.props.accessibilityLiveRegion === "polite")[0]!.props.children as string;
const held = (outbox: SafetyOutbox) => outbox.getSnapshot().map((person) => [person.accountId, person.name, person.requests.map((item) => item.kind)]);

describe("541 the result belongs to the session, not to the screen", () => {
  test("a block that fails while its screen is shown is said there, once, as before", async () => {
    const w = world();
    const screen = panel(w);
    screen.block();
    await w.fail(0);
    expect(texts(screen.render())).toContain("We don't know if this person is blocked");
    expect(held(w.outbox)).toEqual([]);
  });

  test("a block that fails after the person has left is kept, with the name", async () => {
    const w = world();
    const screen = panel(w);
    screen.block();
    screen.leave();
    await w.fail(0);
    expect(held(w.outbox)).toEqual([[SAM, "Sam", ["block"]]]);
    expect(said(box(w.outbox)())).toBe("We don't know if Sam is blocked. Try again.");
    expect(screen.onBlocked).not.toHaveBeenCalled();
  });

  test("the same through the call controller's Block", async () => {
    const w = world();
    const reply = deferred<"ok" | "failed">();
    const screen = panel(w, { blockPeer: () => reply.promise });
    screen.block();
    screen.leave();
    reply.resolve("failed");
    await flush();
    expect(held(w.outbox)).toEqual([[SAM, "Sam", ["block"]]]);
  });

  test("a report that fails after the person has left is kept, and Try again sends the same request once", async () => {
    const w = world();
    const screen = panel(w);
    screen.sendReport();
    screen.leave();
    await w.fail(0);
    const draw = box(w.outbox);
    expect(said(draw())).toBe("Your report about Sam may not have been sent. Try again.");
    press(draw(), "Try again");
    expect(byLabel(draw(), "Try again").props.disabled).toBe(true);
    press(draw(), "Try again");
    expect(w.sent.map((item) => item.input)).toEqual([w.sent[0]!.input, w.sent[0]!.input]);
    await w.succeed(1);
    expect(held(w.outbox)).toEqual([]);
    expect(said(draw())).toBe("");
  });

  test("a screen that now shows somebody else is not the screen of the earlier request", async () => {
    const w = world();
    const screen = panel(w);
    screen.block();
    screen.props.target = { accountId: KIM, context: "profile" };
    screen.render();
    await w.fail(0);
    expect(held(w.outbox)).toEqual([[SAM, "Sam", ["block"]]]);
  });

  test("a block and two different reports about one person are one notice; Try again sends the Block and one report", async () => {
    const w = world();
    w.outbox.keep(report(SAM), "Sam");
    w.outbox.keep(block(SAM), "Sam");
    w.outbox.keep(report(SAM, "hate"), "Sam");
    w.outbox.keep(report(SAM), "Sam");
    expect(w.outbox.getSnapshot()).toHaveLength(1);
    expect(unsentText(w.outbox.getSnapshot()[0]!)).toBe("We don't know if Sam is blocked. Try again.\nYour report about Sam may not have been sent. Try again.");
    const retry = w.outbox.retry(SAM);
    expect(w.sent.map((item) => item.kind)).toEqual(["block", "report"]); // one report at a time (D-466)
    await w.succeed(0);
    await w.fail(1);
    await retry;
    expect(w.outbox.getSnapshot()[0]!.requests).toEqual([report(SAM), report(SAM, "hate")]); // refused: behind (865)
    expect(w.outbox.getSnapshot()[0]!.sending).toBe(false);
  });

  test("several people: the newest is shown with the number of the others, and Close drops only the one shown", () => {
    const w = world();
    w.outbox.keep(block(SAM), "Sam");
    w.outbox.keep(block(KIM), null);
    const draw = box(w.outbox);
    expect(said(draw())).toBe("We don't know if this person is blocked. Try again.");
    expect(texts(draw())).toContain("and 1 more");
    expect(texts(draw())).not.toContain("acct_");
    press(draw(), "Close");
    expect(said(draw())).toBe("We don't know if Sam is blocked. Try again.");
    expect(texts(draw())).not.toContain("more");
    expect(w.sent).toEqual([]);
  });

  test("the live region is there before there is anything to say, with no buttons", () => {
    const draw = box(world().outbox);
    expect(said(draw())).toBe("");
    expect(byLabel(draw(), "Try again")).toBeUndefined();
  });

  test("a later success from a screen removes it, and a late failure of an earlier attempt adds nothing", async () => {
    const w = world();
    w.outbox.keep(block(SAM), "Sam");
    const first = panel(w);
    first.block();
    first.leave();
    const second = panel(w);
    second.block();
    await w.succeed(1);
    expect(held(w.outbox)).toEqual([]);
    await w.fail(0);
    expect(held(w.outbox)).toEqual([]);
  });

  test("a report that a screen then sends removes the same held one, not a different one", async () => {
    const w = world();
    w.outbox.keep(report(SAM), "Sam");
    w.outbox.keep(report(SAM, "hate"), "Sam");
    const screen = panel(w);
    screen.sendReport();
    await w.succeed(0);
    expect(w.outbox.getSnapshot()[0]!.requests).toEqual([report(SAM, "hate")]);
  });

  test("a report with words of its own is not remembered once it is sent; one without is", () => {
    const w = world();
    const words = { kind: "report", report: { ...report(SAM).report, text: "they said this" } } as const;
    w.outbox.sent(words);
    w.outbox.sent(report(KIM));
    w.outbox.keep(words, "Sam");
    w.outbox.keep(report(KIM), "Kim");
    expect(held(w.outbox)).toEqual([[SAM, "Sam", ["report"]]]);
  });

  test("sign-out empties it: a late result changes nothing, and a request under way still went out", async () => {
    const w = world();
    w.outbox.keep(report(KIM), "Kim");
    const screen = panel(w);
    screen.block();
    screen.leave();
    const retry = w.outbox.retry(KIM);
    const slow = deferred<void>();
    w.scope.owned("slow", () => ({ finish: () => slow.promise, close: () => undefined }));
    const drained = w.scope.drain();
    expect(w.outbox.getSnapshot()).toEqual([]); // at once, not only when the drain ends
    slow.resolve();
    await drained;
    await w.fail(0);
    await w.fail(1);
    await retry;
    expect(w.outbox.getSnapshot()).toEqual([]);
    expect(w.sent.map((item) => item.kind)).toEqual(["block", "report"]);
    expect(safetyOutboxFor(w.scope)).toBeNull();
  });

  test("a closed scope (an ended sign-in) empties it, and the next session starts empty", () => {
    const w = world();
    w.outbox.keep(block(SAM), "Sam");
    w.scope.close();
    expect(w.outbox.getSnapshot()).toEqual([]);
    w.outbox.keep(block(SAM), "Sam");
    expect(w.outbox.getSnapshot()).toEqual([]);
    expect(world().outbox.getSnapshot()).toEqual([]);
  });

  test("a block sent again from the box goes through the call controller when there is one", async () => {
    const w = world();
    const blockPeer = jest.fn(async () => "failed" as const);
    w.outbox.keep(block(SAM), "Sam");
    press(box(w.outbox, blockPeer)(), "Try again");
    await flush();
    expect(blockPeer).toHaveBeenCalledWith(SAM);
    expect(w.api.block).not.toHaveBeenCalled();
    expect(held(w.outbox)).toEqual([[SAM, "Sam", ["block"]]]);
  });

  test("a block that succeeds from the box does on a screen of that person what a successful block does there", async () => {
    const w = world();
    w.outbox.keep(block(SAM), "Sam");
    const sam = panel(w);
    const other = panel(w, { target: { accountId: KIM, context: "chat" } });
    const gone = panel(w);
    gone.leave();
    void w.outbox.retry(SAM);
    await w.succeed(0);
    expect([sam.onBlocked.mock.calls.length, other.onBlocked.mock.calls.length, gone.onBlocked.mock.calls.length]).toEqual([1, 0, 0]);
  });
});

/** A ringing call from Sam on a mounted call layer. */
function call(friends: { friend: string; friendHandle: string }[] = [{ friend: FRIEND, friendHandle: "Sam" }]) {
  const w = world();
  const clock = new FakeClock();
  const options = { selfId: ME, environment: "test" as const, now: clock.now, setTimer: clock.setTimer };
  const runtime = callRuntimeFor(w.scope, options)!;
  const layer = mountShimmed(CallLayer, { scope: w.scope, api: w.api as never, friends: friends as never, notices: "the box", ...options });
  const render = () => layer.render() as React.ReactElement<Record<string, unknown>>;
  w.scope.bus.publish(ringing(incoming(clock)));
  const pressBlock = () => {
    const safety = render().props.safety as React.ReactElement<{ blockPeer: (id: string) => Promise<string> }>;
    return safety.props.blockPeer(FRIEND);
  };
  const dismiss = () => runtime.controller.dismiss(runtime.controller.snapshot().gen);
  return { ...w, clock, runtime, render, pressBlock, dismiss };
}

describe("541 a block on a call", () => {
  test("it fails after the ended call was closed: kept, with the friend's name", async () => {
    const t = call();
    const result = t.pressBlock();
    t.dismiss();
    await t.fail(0);
    await result;
    expect(held(t.outbox)).toEqual([[SAM, "Sam", ["block"]]]);
  });

  test("the friend list does not know the person: no name, never an id", async () => {
    const t = call([]);
    const result = t.pressBlock();
    t.dismiss();
    await t.fail(0);
    await result;
    expect(unsentText(t.outbox.getSnapshot()[0]!)).toBe("We don't know if this person is blocked. Try again.");
  });

  test("it fails while the ended call is shown: the call says so, and there is no second message", async () => {
    const t = call();
    const result = t.pressBlock();
    await t.fail(0);
    await result;
    const panelElement = t.render().props.safety as React.ReactElement<PanelProps>;
    expect((t.render().props.model as { note: string }).note).toBe("We don't know if this person is blocked. Please try again.");
    expect([held(t.outbox), panelElement.type]).toEqual([[], SafetyPanel]);
  });

  test("the panel on the call does not keep a second copy when it goes away as the call stops", async () => {
    const t = call();
    const element = t.render().props.safety as React.ReactElement<PanelProps>;
    const screen = mountShimmed(SafetyPanel, element.props);
    const before = mockCleanups.length;
    press(screen.render(), "Block");
    mockCleanups.splice(before).forEach((cleanup) => cleanup());
    await t.fail(0);
    expect(held(t.outbox)).toEqual([]);
  });

  test("a block from a call that succeeds removes the held one", async () => {
    const t = call();
    t.outbox.keep(block(SAM), "Sam");
    const screen = mountShimmed(SafetyPanel, (t.render().props.safety as React.ReactElement<PanelProps>).props);
    press(screen.render(), "Block");
    await t.succeed(0);
    expect(held(t.outbox)).toEqual([]);
  });

  test("a report from a call that fails after the call's screen is gone is kept, with the name", async () => {
    const t = call();
    const clock = makeGuardClock();
    const screen = mountShimmed(SafetyPanel, { ...(t.render().props.safety as React.ReactElement<PanelProps>).props, now: clock.now });
    const before = mockCleanups.length;
    press(screen.render(), "Report");
    screen.render();
    clock.pass();
    press(screen.render(), "Harassment");
    press(screen.render(), "Send report");
    mockCleanups.splice(before).forEach((cleanup) => cleanup());
    await t.fail(0);
    expect(held(t.outbox)).toEqual([[SAM, "Sam", ["report"]]]);
  });

  // Since T-053 S9c the buttons stand below the part that scrolls, and the box is the last thing in that part.
  test("the box is drawn inside the call's screen, last in the part that scrolls, and alone when there is no call", () => {
    const t = call();
    expect(t.render().props.notices).toBe("the box");
    const tree = CallOverlay({ model: t.render().props.model as never, onAction: () => undefined, safety: "safety", notices: "the box" });
    const [scroll, after] = find(tree, (element) => element.type === KeyboardAvoidingView)[0]!.props.children as React.ReactElement<{ children: unknown[] }>[];
    const children = scroll!.props.children;
    expect([scroll!.type, after!.type]).toEqual([ScrollView, Row]); // the box pushes no button of the call away
    expect(children.indexOf("the box")).toBeGreaterThan(children.indexOf("safety")); // it pushes "Send report" nowhere
    t.runtime.controller.hangUp(t.runtime.controller.snapshot().gen, t.runtime.controller.snapshot().callId);
    t.dismiss();
    expect(t.render()).toBe("the box");
    t.scope.bus.publish(ringing(incoming(t.clock, { id: CALL_B })));
    expect(t.render().props.notices).toBe("the box");
  });
});

describe("541 the signed-in app", () => {
  function signedIn(profile = loaderOf({ handle: "me" })) {
    const w = world();
    const friends = loaderOf({ items: [{ id: FRIENDSHIP, friend: SAM, friendHandle: "Sam" }] });
    const reload = jest.fn();
    setLoaders([{ ...friends, reload }, loaderOf({ interests: [], languages: [] }), profile]);
    const mounted = mountShimmed(SignedInApp, { api: {} as never, session: { ...sessionOf("A"), accountId: ME as AccountId }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope: w.scope });
    return { ...w, reload, render: () => mounted.render() };
  }
  const notices = (tree: unknown) => find(tree, (element) => element.type === SafetyNotices);

  test("the box stands on the waiting screen too", () => {
    expect(notices(signedIn(loaderOf(null)).render())).toHaveLength(1);
  });

  test("the box goes to the call layer on the tabs, and stands alone on the set-up screen", () => {
    const tabs = signedIn();
    const layer = find(tabs.render(), (element) => element.type === CallLayer)[0]!;
    expect((layer.props.notices as Found).type).toBe(SafetyNotices);
    const setUp = signedIn({ ...loaderOf(null, "not_found") });
    expect(notices(setUp.render())).toHaveLength(1);
  });

  test("the chat, the discovery screen and the box get what they need", () => {
    const t = signedIn();
    const only = (type: unknown) => find(t.render(), (element) => element.type === type)[0]!.props;
    const layer = only(CallLayer);
    expect((layer.notices as Found).props.blockPeer).toEqual(expect.any(Function));
    press(t.render(), "Find friends");
    expect(only(DiscoveryScreen).outbox).toBe(t.outbox);
    press(t.render(), "Friends");
    (only(FriendsScreen).onOpen as (friendship: unknown) => void)({ id: FRIENDSHIP, friend: SAM, friendHandle: "Sam" });
    expect(only(ChatScreen).outbox).toBe(t.outbox);
  });

  test("a block that succeeds from the box reads the friends again, whatever screen is shown", async () => {
    const t = signedIn();
    t.render();
    t.outbox.keep(block(SAM), "Sam");
    void t.outbox.retry(SAM);
    await t.succeed(0);
    expect(t.reload).toHaveBeenCalledTimes(1);
  });
});

describe("581 the server's own word, block.applied", () => {
  test("it takes the failure off the ended call, and one that came first keeps it from being said", async () => {
    const after = call();
    const first = after.pressBlock();
    await after.fail(0);
    await first;
    after.scope.bus.publish(blockEvent(FRIEND));
    expect([(after.render().props.model as { note: string | null }).note, held(after.outbox)]).toEqual([null, []]);

    const before = call();
    const second = before.pressBlock();
    before.scope.bus.publish(blockEvent(FRIEND));
    await before.fail(0);
    await second;
    expect([(before.render().props.model as { note: string | null }).note, held(before.outbox)]).toEqual([null, []]);
  });

  test("during a Try again it counts as success although the answer is an error", async () => {
    const w = world();
    const told = jest.fn();
    w.outbox.onSent(told);
    w.outbox.keep(block(SAM), "Sam");
    void w.outbox.retry(SAM);
    w.scope.bus.publish(blockEvent(SAM));
    await w.fail(0);
    expect(held(w.outbox)).toEqual([]);
    expect(told).toHaveBeenLastCalledWith(block(SAM), true);
  });
});

describe("582 the failure on a call belongs to the session", () => {
  const note = (tree: unknown) => (tree as React.ReactElement<{ model: { note: string | null } }>).props.model.note;
  async function failedCall() {
    const t = call();
    const result = t.pressBlock();
    await t.fail(0);
    await result;
    return t;
  }

  test("already said on the call, and the screen is built again: still said, not in the box too", async () => {
    const t = await failedCall();
    const again = mountShimmed(CallLayer, { scope: t.scope, api: t.api as never, friends: [], selfId: ME, environment: "test" });
    expect(note(again.render())).toBe("We don't know if this person is blocked. Please try again.");
    expect(held(t.outbox)).toEqual([]);
  });

  test("another call replaces it before the person closed it: the box takes over", async () => {
    const t = await failedCall();
    t.render();
    t.scope.bus.publish(ringing(incoming(t.clock, { id: CALL_B })));
    expect(held(t.outbox)).toEqual([[SAM, "Sam", ["block"]]]);
    expect([note(t.render()), t.outbox.getSaidOnCall()]).toEqual(["Answering calls isn't available in this version yet.", null]);
  });

  test("the Report and Block on the ended call go away: the call still says it", async () => {
    const t = await failedCall();
    t.outbox.gone("call");
    expect([note(t.render()), held(t.outbox)]).toEqual(["We don't know if this person is blocked. Please try again.", []]);
  });

  test("a second Block on the ended call: the message and the controls stay while it is under way", async () => {
    const t = await failedCall();
    void t.pressBlock();
    expect(note(t.render())).toBe("We don't know if this person is blocked. Please try again.");
    expect(t.render().props.safety).not.toBeNull();
  });

  test("an ended sign-in forgets what the call was saying", async () => {
    const t = await failedCall();
    t.scope.close();
    expect(t.outbox.getSaidOnCall()).toBeNull();
  });

  test("Close on the ended call: the person has read it, and no box follows", async () => {
    const t = await failedCall();
    (t.render().props.onAction as (key: string) => void)("dismiss");
    expect([held(t.outbox), t.outbox.getSaidOnCall(), t.render()]).toEqual([[], null, "the box"]);
  });

  test("the call's screen is drawn again by itself when the failure arrives", async () => {
    const t = call();
    const result = t.pressBlock();
    mockRedraws.length = 0;
    await t.fail(0);
    await result;
    expect(mockRedraws.length).toBeGreaterThan(0);
  });
});

describe("584 Close during Try again", () => {
  test("the call controller's Block fails after it: the box comes back with the name", async () => {
    const w = world();
    const reply = deferred<"ok" | "failed">();
    w.outbox.keep(block(SAM), "Sam");
    const retry = w.outbox.retry(SAM, () => reply.promise);
    w.outbox.dismiss(SAM);
    reply.resolve("failed");
    await retry;
    expect(held(w.outbox)).toEqual([[SAM, "Sam", ["block"]]]);
  });
});

describe("586 a late success leaves only the screen of that person", () => {
  const chat = (accountId: AccountId) => ({ target: { accountId, context: "chat" as const } });

  test("the screen that asked is gone and somebody else is shown: nothing is left", async () => {
    const w = world();
    const sam = panel(w, chat(SAM));
    sam.block();
    sam.leave();
    const kim = panel(w, chat(KIM));
    await w.succeed(0);
    expect([sam.onBlocked.mock.calls.length, kim.onBlocked.mock.calls.length]).toEqual([0, 0]);
  });

  test("the same when the screen now shows somebody else, and through the call controller", async () => {
    const w = world();
    const reply = deferred<"ok" | "failed">();
    const reused = panel(w, chat(SAM));
    reused.block();
    reused.props.target = chat(KIM).target;
    reused.render();
    const gone = panel(w, { ...chat(SAM), blockPeer: () => reply.promise });
    gone.block();
    gone.leave();
    await w.succeed(0);
    reply.resolve("ok");
    await flush();
    expect([reused.onBlocked.mock.calls.length, gone.onBlocked.mock.calls.length]).toEqual([0, 0]);
  });

  test("the person was opened again meanwhile: that screen is left, and it counts as unseen", async () => {
    const w = world();
    const told = jest.fn();
    w.outbox.onSent(told);
    const first = panel(w, chat(SAM));
    first.block();
    first.leave();
    const again = panel(w, chat(SAM));
    await w.succeed(0);
    expect(again.onBlocked).toHaveBeenCalledTimes(1);
    expect(told).toHaveBeenLastCalledWith(block(SAM), true);
  });

  test("a call has nothing to leave: its late success closes no chat", async () => {
    const w = world();
    const told = jest.fn();
    w.outbox.onSent(told);
    const onCall = panel(w, { blockFailureSeen: () => true });
    onCall.block();
    onCall.leave();
    await w.succeed(0);
    expect(told).toHaveBeenLastCalledWith(block(SAM), false);
  });
});

describe("621 a failure that a screen says is not yet read", () => {
  const places = ["chat", "profile", "call"] as const;

  // A block on a call is the session's already (582, below).
  test.each(["chat", "profile"] as const)("%s, block: the screen goes away without the person: the box says it", async (context) => {
    const w = world();
    const screen = panel(w, { target: { accountId: SAM, context } });
    screen.block();
    await w.fail(0);
    expect(held(w.outbox)).toEqual([]); // while it is there, the screen says it
    screen.leave();
    expect(held(w.outbox)).toEqual([[SAM, "Sam", ["block"]]]);
  });

  test.each(places)("%s, report: the same", async (context) => {
    const w = world();
    const screen = panel(w, { target: { accountId: SAM, context } });
    screen.sendReport();
    await w.fail(0);
    screen.leave();
    expect(held(w.outbox)).toEqual([[SAM, "Sam", ["report"]]]);
  });
});

describe("621 the person reads it by doing something with it", () => {
  const chatScreen = (w: ReturnType<typeof world>) => {
    setLoaders([loaderOf([])]);
    const friendship = { id: FRIENDSHIP, friend: SAM, friendHandle: "Sam" };
    return mountShimmed(ChatScreen, { api: w.api as never, me: ME as AccountId, friendship: friendship as never, bus: new EventBus(), onBack: jest.fn(), onBlocked: jest.fn(), outbox: w.outbox });
  };
  const backOf = (tree: unknown): (() => void) => {
    if (Array.isArray(tree)) return tree.map((child) => (child ? findBack(child) : undefined)).find(Boolean)!;
    return findBack(tree)!;
  };
  const findBack = (node: unknown): (() => void) | undefined => {
    if (Array.isArray(node)) return node.map(findBack).find(Boolean);
    if (node === null || typeof node !== "object") return undefined;
    const { props } = node as { props?: { onBack?: () => void; children?: unknown } };
    return props?.onBack ?? findBack(props?.children);
  };

  // 641, D-360, turns three tests round. Old rule: leaving a chat or a profile by Back or another tab counted as
  // reading what it said. New rule: going back is not reading; the box says it.
  test("Back on the chat: the box says it (D-360)", () => {
    const w = world();
    w.outbox.show(block(SAM), "Sam", w.outbox.started(block(SAM)), "chat");
    backOf(chatScreen(w).render())();
    w.outbox.gone("chat");
    expect(held(w.outbox)).toEqual([[SAM, "Sam", ["block"]]]);
  });

  test("Back on a profile: the box says it (D-360)", () => {
    const w = world();
    w.outbox.show(block(SAM), "Sam", 0, "profile");
    const card = { accountId: SAM, handle: "Sam", languages: [], interests: [] };
    backOf(mountShimmed(ProfileScreen, { api: w.api as never, profile: card as never, own: null, onBack: jest.fn(), outbox: w.outbox }).render())();
    w.outbox.gone("profile");
    expect(held(w.outbox)).toEqual([[SAM, "Sam", ["block"]]]);
  });

  test.each([
    ["another tab: the profile is left, and the box says it (D-360)", "Requests", 1],
    ["the tab that is already open: nothing is left", "Friends", 1],
  ])("%s", (_name, tab, boxes) => {
    const w = world();
    setLoaders([loaderOf({ items: [] }), loaderOf({ interests: [], languages: [] }), loaderOf({ handle: "me" })]);
    const app = mountShimmed(SignedInApp, { api: {} as never, session: { ...sessionOf("A"), accountId: ME as AccountId }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope: w.scope });
    w.outbox.show(block(SAM), "Sam", 0, "profile");
    press(app.render(), tab);
    w.outbox.gone("profile");
    expect(held(w.outbox)).toHaveLength(boxes);
  });

  test("Close on the ended call reads what the call's screen said, and keeps what the chat beneath it said", () => {
    const t = call();
    t.outbox.show(report(SAM), "Sam", 0, "call");
    t.outbox.show(block(SAM), "Sam", 0, "chat");
    t.scope.bus.publish(callEvent("call.cancelled"));
    (t.render().props.onAction as (key: string) => void)("dismiss");
    t.outbox.gone("call");
    expect(held(t.outbox)).toEqual([]);
    t.outbox.gone("chat");
    expect(held(t.outbox)).toEqual([[SAM, "Sam", ["block"]]]); // 644
  });

  /** Both on one chat, which the person then leaves by Back; its controls go with it. */
  async function leftByBack(first: "block" | "report", answers: (w: ReturnType<typeof world>) => Promise<void>) {
    const w = world();
    const screen = panel(w, { target: { accountId: SAM, context: "chat" } });
    if (first === "block") screen.block();
    screen.sendReport();
    if (first === "report") screen.block();
    await answers(w);
    backOf(chatScreen(w).render())();
    screen.leave();
    return held(w.outbox);
  }

  test("641: the report's answer took the failed Block's place on the chat, Back: the box says the Block", async () => {
    const after = async (w: ReturnType<typeof world>) => {
      await w.fail(0);
      await w.succeed(1);
    };
    expect(await leftByBack("block", after)).toEqual([[SAM, "Sam", ["block"]]]);
  });

  test("641: a report and a Block both failed and the chat says only one, Back: the box says both", async () => {
    const after = async (w: ReturnType<typeof world>) => {
      await w.fail(0);
      await w.fail(1);
    };
    expect(await leftByBack("report", after)).toEqual([[SAM, "Sam", ["report", "block"]]]);
  });

  test("641: the same on a profile, left by another tab", async () => {
    const w = world();
    setLoaders([loaderOf({ items: [] }), loaderOf({ interests: [], languages: [] }), loaderOf({ handle: "me" })]);
    const app = mountShimmed(SignedInApp, { api: {} as never, session: { ...sessionOf("A"), accountId: ME as AccountId }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope: w.scope });
    const screen = panel(w);
    screen.block();
    screen.sendReport();
    await w.fail(0);
    await w.succeed(1);
    press(app.render(), "Requests");
    screen.leave();
    expect(held(w.outbox)).toEqual([[SAM, "Sam", ["block"]]]);
  });

  test("trying again reads the older failure; the new attempt speaks for itself", async () => {
    const w = world();
    const screen = panel(w);
    screen.block();
    await w.fail(0);
    screen.block();
    screen.leave();
    expect(held(w.outbox)).toEqual([]);
    await w.fail(1);
    expect(held(w.outbox)).toEqual([[SAM, "Sam", ["block"]]]);
  });

  test("a success takes the failure the screen was saying: nothing comes when the screen goes", async () => {
    const w = world();
    const screen = panel(w);
    screen.sendReport();
    await w.fail(0);
    w.outbox.sent(report(SAM));
    screen.leave();
    expect(held(w.outbox)).toEqual([]);
  });

  test("sign-out forgets what a screen was saying", () => {
    const w = world();
    w.outbox.show(report(SAM), "Sam", 0, "chat");
    w.scope.close();
    w.outbox.gone("chat");
    expect(held(w.outbox)).toEqual([]);
  });
});

describe("642 a new report from the same screen about the same person", () => {
  const on = (accountId: AccountId, context: "chat" | "profile", category: "harassment" | "hate" = "harassment") =>
    ({ kind: "report", report: { targetAccountId: accountId, context, category } }) as const;

  // D-466: another report takes nothing away any more; only the same one arriving, or Close, does (821, 841).
  test("leaves the older failed one there, in the box", async () => {
    const w = world();
    const screen = panel(w, { target: { accountId: SAM, context: "chat" } });
    screen.sendReport();
    await w.fail(0);
    press(screen.render(), "Hate");
    press(screen.render(), "Send report");
    await w.succeed(1);
    screen.leave();
    expect(held(w.outbox)).toEqual([[SAM, "Sam", ["report"]]]);
  });

  test("a new report keeps a Block there, another screen's report and another person's", () => {
    const w = world();
    w.outbox.show(block(SAM), "Sam", 0, "chat");
    w.outbox.show(on(SAM, "profile"), "Sam", 0, "profile");
    w.outbox.show(on(KIM, "chat"), "Kim", 0, "chat");
    w.outbox.started(on(SAM, "chat", "hate"));
    w.outbox.gone("chat");
    w.outbox.gone("profile");
    expect(held(w.outbox)).toEqual([[KIM, "Kim", ["report"]], [SAM, "Sam", ["report", "block"]]]);
  });
});

describe("661 a report about another message or another call is another report", () => {
  const MSG_A = "msg_AAAAAAAAAAAAAAAAAAAAAA" as MessageId;
  const MSG_B = "msg_BBBBBBBBBBBBBBBBBBBBBB" as MessageId;
  const CALL_A = "call_AAAAAAAAAAAAAAAAAAAAAA" as CallId;
  const callReport = (callId: CallId, category: "harassment" | "hate" = "harassment") =>
    ({ kind: "report", report: { targetAccountId: SAM, context: "call", callId, category } }) as const;

  test("two messages of the same person: first fails, second works; going back shows the first and Try again sends it", async () => {
    const w = world();
    const first = panel(w, { target: { accountId: SAM, context: "chat", messageId: MSG_A } });
    first.sendReport();
    await w.fail(0);
    const second = panel(w, { target: { accountId: SAM, context: "chat", messageId: MSG_B } });
    second.sendReport();
    await w.succeed(1);
    first.leave();
    second.leave();
    const draw = box(w.outbox);
    expect(said(draw())).toBe("Your report about Sam may not have been sent. Try again.");
    press(draw(), "Try again");
    await w.succeed(2);
    expect(w.sent[2]!.input).toEqual({ targetAccountId: SAM, context: "chat", messageId: MSG_A, category: "harassment" });
    expect(held(w.outbox)).toEqual([]);
  });

  test("two messages of the same person: both fail; Try again sends them one by one, newest first", async () => {
    const w = world();
    const first = panel(w, { target: { accountId: SAM, context: "chat", messageId: MSG_A } });
    first.sendReport();
    await w.fail(0);
    const second = panel(w, { target: { accountId: SAM, context: "chat", messageId: MSG_B } });
    second.sendReport();
    await w.fail(1);
    first.leave();
    second.leave();
    press(box(w.outbox)(), "Try again");
    await w.succeed(2);
    press(box(w.outbox)(), "Try again");
    await w.succeed(3);
    expect(w.sent.slice(2).map((item) => item.input)).toEqual([
      { targetAccountId: SAM, context: "chat", messageId: MSG_B, category: "harassment" },
      { targetAccountId: SAM, context: "chat", messageId: MSG_A, category: "harassment" },
    ]);
    expect(held(w.outbox)).toEqual([]);
  });

  test("two calls of the same person (on the store): first fails, second starts and works; leaving keeps the first", async () => {
    const w = world();
    const first = callReport(CALL_A);
    const second = callReport(CALL_B as CallId, "hate");
    w.outbox.show(first, "Sam", w.outbox.started(first), "call");
    w.outbox.started(second);
    w.outbox.sent(second);
    w.outbox.gone("call");
    expect(w.outbox.getSnapshot()[0]?.requests).toEqual([first]);
    press(box(w.outbox)(), "Try again");
    await w.succeed(0);
    expect(w.sent[0]!.input).toEqual(first.report);
    expect(held(w.outbox)).toEqual([]);
  });

  test("two calls of the same person (on the store): both fail; Try again sends them one by one, newest first", async () => {
    const w = world();
    const first = callReport(CALL_A);
    const second = callReport(CALL_B as CallId, "hate");
    w.outbox.show(first, "Sam", w.outbox.started(first), "call");
    w.outbox.show(second, "Sam", w.outbox.started(second), "call");
    w.outbox.gone("call");
    press(box(w.outbox)(), "Try again");
    await w.succeed(0);
    press(box(w.outbox)(), "Try again");
    await w.succeed(1);
    expect(w.sent.map((item) => item.input)).toEqual([second.report, first.report]);
    expect(held(w.outbox)).toEqual([]);
  });

  test("control: the same message with another reason leaves the older failed one in the box (D-466)", async () => {
    const w = world();
    const screen = panel(w, { target: { accountId: SAM, context: "chat", messageId: MSG_A } });
    screen.sendReport();
    await w.fail(0);
    press(screen.render(), "Hate");
    press(screen.render(), "Send report");
    await w.succeed(1);
    screen.leave();
    expect(held(w.outbox)).toEqual([[SAM, "Sam", ["report"]]]);
  });
});

describe("622 block.applied came before the failure: the screen says no failure either", () => {
  test.each([
    ["the request of the screen", false],
    ["the call controller's Block", true],
  ])("%s", async (_name, throughController) => {
    const w = world();
    const reply = deferred<"ok" | "failed">();
    const screen = panel(w, { target: { accountId: SAM, context: "chat" }, ...(throughController ? { blockPeer: () => reply.promise } : {}) });
    screen.block();
    w.scope.bus.publish(blockEvent(SAM));
    if (throughController) reply.resolve("failed");
    else await w.fail(0);
    await flush();
    expect(texts(screen.render())).not.toMatch(/may not|don't know|Can.t reach/);
    expect(screen.onBlocked).toHaveBeenCalledTimes(1);
  });
});

/** The reviewer's own test, which needs no renderer. */
describe("623 a request that never gets an answer", () => {
  test("the client sets a time limit on a block", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
    const client = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => "t", fetchImpl: (() => new Promise(() => undefined)) as unknown as typeof fetch });
    let ended = false;
    void client.block({ accountId: FRIEND }).then(() => (ended = true), () => (ended = true));
    await jest.advanceTimersByTimeAsync(60 * 60 * 1000);
    jest.useRealTimers();
    expect(ended).toBe(true);
  });
});

describe("624 another person's call gets its own Report and Block", () => {
  test("Sam's call ends and Kim rings: nothing of Sam's controls stays", () => {
    const t = call([{ friend: FRIEND, friendHandle: "Sam" }, { friend: KIM, friendHandle: "Kim" }]);
    const controls = () => t.render().props.safety as React.ReactElement;
    expect(controls().key).toBe(SAM);
    t.scope.bus.publish(callEvent("call.cancelled"));
    t.scope.bus.publish(ringing(incoming(t.clock, { id: CALL_B, caller: KIM })));
    expect(controls().key).toBe(KIM); // another key: React drops the open form and the message
  });
});

describe("589 and 590 the box itself", () => {
  test("it is told of a new failure and of its end, so it appears by itself", () => {
    const w = world();
    box(w.outbox)();
    w.outbox.keep(block(SAM), "Sam");
    w.outbox.sent(block(SAM));
    expect(mockRedraws).toHaveLength(4); // the box listens twice: for what it holds and for a report under way
  });

  test("it takes at most a third of the height, scrolls inside, and takes no room it does not need", () => {
    const w = world();
    w.outbox.keep(block(SAM), "Sam");
    const tree = box(w.outbox)() as Found;
    expect(tree.type).toBe(ScrollView);
    expect(StyleSheet.flatten(tree.props.style as never)).toMatchObject({ maxHeight: "33%", flexGrow: 0, flexShrink: 1 });
  });
});

describe("541 every screen with Report and Block hands over the name and the box", () => {
  const handed = (tree: unknown) => {
    const { name, outbox } = find(tree, (element) => element.type === SafetyPanel)[0]!.props;
    return [name, outbox];
  };
  const card = { accountId: SAM, handle: "Sam", languages: ["en"], interests: ["chess"] };

  test("the chat", () => {
    const w = world();
    setLoaders([loaderOf([])]);
    const friendship = { id: FRIENDSHIP, friend: SAM, friendHandle: "Sam" };
    const chat = mountShimmed(ChatScreen, { api: w.api as never, me: ME as AccountId, friendship: friendship as never, bus: new EventBus(), onBack: jest.fn(), onBlocked: jest.fn(), outbox: w.outbox });
    expect(handed(chat.render())).toEqual(["Sam", w.outbox]);
  });

  test("a profile", () => {
    const w = world();
    const screen = mountShimmed(ProfileScreen, { api: w.api as never, profile: card as never, own: null, onBack: jest.fn(), outbox: w.outbox });
    expect(handed(screen.render())).toEqual(["Sam", w.outbox]);
  });

  test("discovery hands the box on to the profile it shows", async () => {
    const w = world();
    const api = { discover: async () => ({ items: [card], nextCursor: null }) };
    const catalog = { interests: ["chess"], languages: ["en"] };
    const screen = mountShimmed(DiscoveryScreen, { api: api as never, catalog: catalog as never, own: card as never, outbox: w.outbox });
    press(screen.render(), "Chess");
    press(screen.render(), DISCOVERY_LABELS.search);
    await flush();
    (find(screen.render(), (element) => element.props.accessibilityRole === "button")[0]!.props.onPress as () => void)();
    expect((screen.render() as Found).type).toBe(ProfileScreen);
    expect((screen.render() as Found).props.outbox).toBe(w.outbox);
  });
});

describe("542 (a) an answered 401 leaves no timer behind", () => {
  test.each([JSON.stringify({ error: "unauthorized" }), "<html/>"])("body %s", async (body) => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
    const client = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => "t", fetchImpl: (async () => new Response(body, { status: 401 })) as unknown as typeof fetch });
    await client.listFriends().catch(() => undefined);
    expect(jest.getTimerCount()).toBe(0);
  });
});

// Taken over from the S3d reviewer's probe D1.
describe("542 (b) a sign-out drain and a 401", () => {
  test.each([
    ["not our server's: what is pending is still sent", "<html/>", [true, false]],
    ["our server's: what is pending is dropped", JSON.stringify({ error: "unauthorized" }), [true]],
  ])("%s", async (_name, body, expected) => {
    const first = deferred<Response>();
    const puts: boolean[] = [];
    const h = app({
      seed: { ...sessionOf("A"), expiresAt: iso(BASE + 30 * DAY) },
      reply: async (sent: Sent) => {
        if (sent.method === "DELETE") return new Response(null, { status: 204 });
        if (sent.url.endsWith("/renew")) return jsonResponse({ expiresAt: iso(h.clock.nowMs + 30 * DAY) }, 200);
        if (sent.method !== "PUT") return jsonResponse({ friendshipId: FRIENDSHIP, warmedUp: true, mine: false, mutual: false }, 200);
        const { enabled } = JSON.parse(String(sent.init.body)) as { enabled: boolean };
        puts.push(enabled);
        return puts.length === 1 ? first.promise : jsonResponse({ friendshipId: FRIENDSHIP, warmedUp: true, mine: enabled, mutual: false }, 200);
      },
    });
    await h.auth.load();
    await flush();
    const sync = consentSyncFor(h.owner.current()!, FRIENDSHIP as never)!;
    sync.attach();
    await sync.load();
    sync.flip(true);
    sync.flip(false);
    const done = h.auth.signOut();
    await flush();
    first.resolve(new Response(body, { status: 401 }));
    await flush();
    await done;
    expect([puts, h.deletes(), h.auth.getView().state.kind]).toEqual([expected, 1, "signedOut"]);
  });
});
