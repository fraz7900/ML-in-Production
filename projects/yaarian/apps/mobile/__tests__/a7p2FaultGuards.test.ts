// T-052 A7p2: targeted tests for every unnoticed planted fault in faults.js (m1, m5-m10, m14-m19, m22).
import { mount } from "../test-support/realApp/mount"; // first: settles which React the rest gets
import React from "react";

import AppDefault from "../App";
import { EventBus } from "../src/events/bus";
import { ChatScreen } from "../src/screens/ChatScreen";
import { ConfirmScreen } from "../src/screens/ConfirmScreen";
import { DeleteScreen } from "../src/screens/DeleteScreen";
import { RequestsScreen } from "../src/screens/RequestsScreen";
import { SuspendedScreen } from "../src/screens/SuspendedScreen";
import { Button } from "../src/ui/kit";
import { PracticeCard } from "../src/ui/PracticeCard";
import { useTapGuard } from "../src/ui/tapGuard";
import { createPracticeCard } from "../src/viewmodel/practiceCard";
import { req } from "../test-support/askHarness";
import { FakeClock } from "../test-support/callFakes";
import { FRIEND, FRIENDSHIP, ME, makeMessage, makeRequest } from "../test-support/fixtures";

jest.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaView: "SafeAreaView",
}));

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const clickEvent = { nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined };
const touch = (n: number) => ({ nativeEvent: { touches: Array.from({ length: n }, () => ({})) } });

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("m1: RequestsScreen never merges stale inbox.data back into a newer load", () => {
  it("drops a request that disappeared from a newer resync load", async () => {
    const first = makeRequest({ id: "freq_AAAAAAAAAAAAAAAAAAAAAA", from: FRIEND, introPromptId: "hi_connect" });
    let call = 0;
    const api = {
      listFriendRequests: () => Promise.resolve({ items: call++ === 0 ? [first] : [] }),
    };
    const bus = new EventBus();
    let setResyncs!: (n: number) => void;
    function Host() {
      const [resyncs, set] = React.useState(0);
      setResyncs = set;
      return React.createElement(RequestsScreen, {
        api: api as never,
        me: ME,
        bus,
        onFriendsChanged: () => undefined,
        scope: undefined,
        resyncs,
      });
    }
    const s = mount(React.createElement(Host));
    await s.pass();
    expect(s.text()).toContain("Accept");
    setResyncs(1);
    await s.pass();
    expect(s.text()).not.toContain("Accept");
    expect(s.text()).toContain("No requests waiting.");
    s.unmount();
  });
});

describe("m5-m9: ChatScreen closed guard blocks every late write after gone", () => {
  const friendship = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };

  it("m5 & m9: late listMessages reload after unlisted does not show old message", async () => {
    const reload = deferred<{ items: ReturnType<typeof makeMessage>[] }>();
    let n = 0;
    const api = {
      listMessages: () => (n++ === 0 ? Promise.resolve({ items: [makeMessage("hello_first", "2026-12-24T00:00:00.000Z", FRIEND)] }) : reload.promise),
      sendMessage: jest.fn(),
    };
    const bus = new EventBus();
    let setState!: (next: { unlisted: boolean; resyncs: number }) => void;
    function Host() {
      const [st, set] = React.useState({ unlisted: false, resyncs: 0 });
      setState = set;
      return React.createElement(ChatScreen, { api: api as never, me: ME, friendship, bus, onBack: () => undefined, onBlocked: () => undefined, unlisted: st.unlisted, resyncs: st.resyncs });
    }
    const s = mount(React.createElement(Host));
    await s.pass();
    expect(s.text()).toContain("hello_first");
    setState({ unlisted: true, resyncs: 1 });
    await s.pass();
    reload.resolve({ items: [makeMessage("stale_reload", "2026-12-24T00:01:00.000Z", FRIEND)] });
    await s.pass();
    expect(s.text()).not.toContain("stale_reload");
    expect(s.text()).not.toContain("hello_first");
    s.unmount();
  });

  it("m6, m7, m8: late send success, late send failure, and WS event after unlisted write nothing", async () => {
    const sendOk = deferred<ReturnType<typeof makeMessage>>();
    const sendFail = deferred<ReturnType<typeof makeMessage>>();
    let sendCall = 0;
    const api = {
      listMessages: async () => ({ items: [] }),
      sendMessage: () => (sendCall++ === 0 ? sendOk.promise : sendFail.promise),
    };
    const bus = new EventBus();
    let setUnlisted!: (v: boolean) => void;
    function Host() {
      const [unlisted, set] = React.useState(false);
      setUnlisted = set;
      return React.createElement(ChatScreen, { api: api as never, me: ME, friendship, bus, onBack: () => undefined, onBlocked: () => undefined, unlisted, resyncs: 0 });
    }
    const s = mount(React.createElement(Host));
    await s.pass();
    const input = () => s.find("Message input", (one) => typeof one.props.onChangeText === "function");
    const sendBtn = () => s.find("Send", (one) => typeof one.type === "string" && one.words === "Send");
    (input().props.onChangeText as (t: string) => void)("first");
    await s.pass();
    (sendBtn().props.onClick as (e: object) => void)(clickEvent);
    (input().props.onChangeText as (t: string) => void)("second");
    await s.pass();
    (sendBtn().props.onClick as (e: object) => void)(clickEvent);

    // Go unlisted while both sends are in flight, keeping report form open so ChatScreen stays mounted.
    const reportBtn = s.find("Report", (one) => typeof one.type === "string" && one.words === "Report");
    (reportBtn.props.onClick as (e: object) => void)(clickEvent);
    await s.pass();
    setUnlisted(true);
    await s.pass();

    sendOk.resolve(makeMessage("late_sent_ok", "2026-12-24T00:02:00.000Z", ME));
    sendFail.reject(new Error("late_send_boom"));
    bus.publish({ type: "chat.message", message: makeMessage("live_after_gone", "2026-12-24T00:03:00.000Z", FRIEND) });
    await s.pass();

    expect(s.text()).not.toContain("late_sent_ok");
    expect(s.text()).not.toContain("Something went wrong");
    expect(s.text()).not.toContain("live_after_gone");
    s.unmount();
  });
});

describe("m10: two fingers keep the first finger's start time", () => {
  it("refuses a tap when finger 1 began inside the guard and finger 2 begins after it", async () => {
    let time = 100;
    const since = { current: 0 };
    let guard!: ReturnType<typeof useTapGuard>;
    function Probe() {
      guard = useTapGuard(() => time, since, 500);
      return null;
    }
    const host = mount(React.createElement(Probe));
    await host.pass();
    guard.touchStart!(touch(1));
    time = 700;
    guard.touchStart!(touch(2));
    guard.pressIn();
    expect(guard()).toBe(false);
    host.unmount();
  });
});

describe("m14-m18: onTouchStart is wired on every guarded destructive button and forwarded by Button", () => {
  it("m18: Button forwards onTouchStart", async () => {
    const onTouchStart = jest.fn();
    const s = mount(React.createElement(Button, { label: "Go", onPress: () => undefined, onTouchStart }));
    await s.pass();
    const btn = s.find("Go", (one) => typeof one.type === "string" && one.words === "Go");
    (btn.props.onTouchStart as (() => void) | undefined)?.();
    expect(onTouchStart).toHaveBeenCalledTimes(1);
    s.unmount();
  });

  it("m14: ConfirmScreen wires onTouchStart to block a slide-off tap", async () => {
    let time = 100;
    const onGo = jest.fn();
    const s = mount(
      React.createElement(ConfirmScreen, {
        title: "Sure?",
        body: "Body",
        keepLabel: "Stay",
        goLabel: "Do it",
        onKeep: () => undefined,
        onGo,
        now: () => time,
      }),
    );
    await s.pass();
    const btn = s.find("Do it", (one) => typeof one.type === "string" && one.words === "Do it");
    expect(typeof btn.props.onTouchStart).toBe("function");
    (btn.props.onTouchStart as (e: object) => void)(touch(1));
    time = 2000;
    (btn.props.onClick as (e: object) => void)(clickEvent);
    expect(onGo).not.toHaveBeenCalled();
    s.unmount();
  });

  it("m15: DeleteScreen wires onTouchStart to block a slide-off tap", async () => {
    let time = 100;
    const onDelete = jest.fn();
    const s = mount(
      React.createElement(DeleteScreen, {
        calls: null,
        deletion: null,
        onKeep: () => undefined,
        onDelete,
        now: () => time,
      }),
    );
    await s.pass();
    const btn = s.find("Delete", (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words.includes("Delete"));
    expect(typeof btn.props.onTouchStart).toBe("function");
    (btn.props.onTouchStart as (e: object) => void)(touch(1));
    time = 2000;
    (btn.props.onClick as (e: object) => void)(clickEvent);
    expect(onDelete).not.toHaveBeenCalled();
    s.unmount();
  });

  it("m16: SuspendedScreen wires onTouchStart to block a slide-off tap on Yes, sign out", async () => {
    let time = 100;
    const onSignOut = jest.fn();
    const s = mount(
      React.createElement(SuspendedScreen, {
        barred: { status: null, unanswered: true },
        onCheck: async () => undefined,
        onSignOut,
        now: () => time,
      }),
    );
    await s.pass();
    const signOutBtn = s.find("Sign out", (one) => typeof one.type === "string" && one.words === "Sign out");
    (signOutBtn.props.onClick as (e: object) => void)(clickEvent);
    await s.pass();
    const yesBtn = s.find("Yes, sign out", (one) => typeof one.type === "string" && one.words === "Yes, sign out");
    expect(typeof yesBtn.props.onTouchStart).toBe("function");
    (yesBtn.props.onTouchStart as (e: object) => void)(touch(1));
    time = 2000;
    (yesBtn.props.onClick as (e: object) => void)(clickEvent);
    expect(onSignOut).not.toHaveBeenCalled();
    s.unmount();
  });

  it("m17: PracticeCard wires onTouchStart on Yes", async () => {
    const base = { name: "calm_fox", more: 0, inCall: false, answering: null, connecting: false, text: null };
    const snapshot = { ...base, card: req({ requester: FRIEND, recipient: ME }) };
    const yes = jest.fn();
    const door = { yes, notNow: jest.fn(), microphone: async () => true, dismiss: jest.fn(), snapshot: () => snapshot, subscribe: () => () => undefined };
    const clock = new FakeClock();
    const s = mount(React.createElement(PracticeCard as never, { door, onReport: jest.fn(), setTimer: clock.setTimer }));
    await s.pass();
    const yesBtn = s.find("Yes", (one) => typeof one.type === "string" && one.words === "Yes, start the call");
    expect(typeof yesBtn.props.onTouchStart).toBe("function");
    (yesBtn.props.onTouchStart as (e: object) => void)(touch(1));
    clock.advance(1100);
    (yesBtn.props.onClick as (e: object) => void)(clickEvent);
    await s.pass();
    expect(yes).not.toHaveBeenCalled();
    s.unmount();
  });
});

describe("m19: createPracticeCard keeps the first finger's place across two fingers", () => {
  it("blocks Yes when finger 1 started inside the guard and finger 2 starts after it", async () => {
    let fire: (() => void) | null = null;
    const yes = jest.fn();
    const door = {
      snapshot: () => ({
        card: { id: "req_1", from: FRIEND, to: ME, language: "en", promptId: "practice_together", status: "pending", createdAt: "2026-01-01T00:00:00Z", expiresAt: "2026-01-01T00:05:00Z" },
        name: "calm_fox",
        inCall: false,
        more: 0,
        connecting: false,
        text: null,
        answering: null,
      }),
      subscribe: () => () => undefined,
      microphone: async () => true,
      yes,
      notNow: jest.fn(),
      dismiss: jest.fn(),
      cancel: jest.fn(),
    };
    const model = createPracticeCard(door as never, (run) => {
      fire = run;
      return () => undefined;
    });
    model.start();
    model.touchStart(touch(1));
    fire!();
    model.touchStart(touch(2));
    model.yes("req_1");
    await Promise.resolve();
    expect(yes).not.toHaveBeenCalled();
  });
});

describe("m22: App default export mounts AppRoot with real content", () => {
  it("draws visible text rather than an empty View", async () => {
    const s = mount(React.createElement(AppDefault));
    await s.pass();
    expect(s.text().trim().length).toBeGreaterThan(0);
    s.unmount();
  });
});
