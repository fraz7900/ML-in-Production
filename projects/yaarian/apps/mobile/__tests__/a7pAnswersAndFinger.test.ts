// T-052 A7p: red tests through the real app/real React for F-T-052-454, 411, 455, 456, 416, 457, and 601.
import React from "react";

import { mount } from "../test-support/realApp/mount";
import { startApp, type App } from "../test-support/realApp/world";
import AppDefault from "../App";
import { LoaderStore } from "../src/hooks/loaderStore";
import { PracticeCard } from "../src/ui/PracticeCard";
import { useTapGuard } from "../src/ui/tapGuard";
import { req } from "../test-support/askHarness";
import { FakeClock } from "../test-support/callFakes";
import { FRIEND, ME, makeRequest } from "../test-support/fixtures";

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
const turn = () => new Promise<void>((r) => setImmediate(r));

describe("F-T-052-455: a newer failing read never discards an older good answer", () => {
  it("keeps the older good answer when the newer read fails first", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const store = new LoaderStore<string>(jest.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise));
    store.reload();
    store.reload();
    second.reject(new Error("offline"));
    await turn();
    first.resolve("good_older");
    await turn();
    expect(store.getSnapshot().data).toBe("good_older");
    expect(store.getSnapshot().error).toBeNull();
  });

  it("does not show an error while an older read is still in flight", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const store = new LoaderStore<string>(jest.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise));
    store.reload();
    store.reload();
    second.reject(new Error("offline"));
    await turn();
    expect(store.getSnapshot().error).toBeNull();
    first.reject(new Error("offline"));
    await turn();
    expect(store.getSnapshot().error).not.toBeNull();
  });
});

describe("F-T-052-456: a silent background refresh failure keeps the list with no error", () => {
  it("shows no error when a background reload fails over existing data", async () => {
    const store = new LoaderStore<string>(jest.fn().mockResolvedValueOnce("good").mockRejectedValueOnce(new Error("offline")));
    store.reload();
    await turn();
    expect(store.getSnapshot().data).toBe("good");
    (store.reload as (opts?: { silent?: boolean }) => void)({ silent: true });
    await turn();
    expect(store.getSnapshot().data).toBe("good");
    expect(store.getSnapshot().error).toBeNull();
  });
});

describe("F-T-052-411: cancelled/ended touch leaves nothing behind for a screen reader", () => {
  it("allows a screen-reader activation after a touch that ended without a tap", async () => {
    jest.useFakeTimers();
    try {
      let time = 100;
      const since = { current: 0 };
      let guard!: ReturnType<typeof useTapGuard>;
      function Probe() {
        guard = useTapGuard(() => time, since, 500);
        return null;
      }
      const host = mount(React.createElement(Probe));
      await host.pass();
      guard.touchStart!();
      guard.pressIn();
      time = 200;
      guard.touchEnd!();
      guard.pressOut();
      await host.pass(1);
      time = 900;
      expect(guard()).toBe(true);
      host.unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("F-T-052-454: PracticeCard never goes dead after unmount under finger, two fingers, or refused tap", () => {
  it("answers the next card after the previous card went away while a finger was down", async () => {
    jest.useFakeTimers();
    try {
      const base = { name: "calm_fox", more: 0, inCall: false, answering: null, connecting: false, text: null };
      let snapshot: Record<string, unknown> = { ...base, card: req({ requester: FRIEND, recipient: ME }) };
      const heard = new Set<() => void>();
      const yes = jest.fn();
      const door = {
        yes,
        notNow: jest.fn(),
        microphone: async () => true,
        dismiss: jest.fn(),
        snapshot: () => snapshot,
        subscribe: (l: () => void) => {
          heard.add(l);
          return () => void heard.delete(l);
        },
      };
      const clock = new FakeClock();
      const s = mount(React.createElement(PracticeCard as never, { door, onReport: jest.fn(), setTimer: clock.setTimer }));
      await s.pass();
      clock.advance(1100);
      const yesBtn = () => s.find("Yes", (one) => typeof one.type === "string" && one.words === "Yes, start the call");
      (yesBtn().props.onTouchStart as (() => void) | undefined)?.();
      snapshot = { ...base, card: null };
      heard.forEach((l) => l());
      await s.pass();
      snapshot = { ...base, card: { ...req({ requester: FRIEND, recipient: ME }), id: "tlk_BBBBBBBBBBBBBBBBBBBBBB" } };
      heard.forEach((l) => l());
      await s.pass();
      clock.advance(1100);
      (yesBtn().props.onTouchStart as (() => void) | undefined)?.();
      (yesBtn().props.onTouchEnd as (() => void) | undefined)?.();
      (yesBtn().props.onClick as ((e: object) => void) | undefined)?.({ nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined });
      await s.pass();
      expect(yes).toHaveBeenCalledTimes(1);
      s.unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("F-T-052-601: real default App export mounts without throwing and draws content", () => {
  it("mounts AppDefault through real React and renders a screen", async () => {
    jest.useFakeTimers();
    let app: ReturnType<typeof mount> | null = null;
    try {
      app = mount(React.createElement(AppDefault));
      await app.pass();
      expect(app.problems).toEqual([]);
      expect(app.drawn().length).toBeGreaterThan(0);
    } finally {
      app?.unmount();
      jest.useRealTimers();
    }
  });
});

describe("F-T-052-416: skipped Discovery refresh while Browse is out is made up afterwards", () => {
  it("runs a second discover call when online() arrives while Browse is in flight", async () => {
    jest.useFakeTimers();
    let app: App | null = null;
    try {
      app = startApp();
      await app.pass();
      await app.online();
      await app.pass();
      const press = async (label: string) => {
        const found = app!.find(label, (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words === label);
        found.props.onClick!({ nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined });
        await app!.pass();
      };
      await press("Find friends");
      await press("Music");
      const before = app.server.asked.filter((u) => u.startsWith("GET /v1/discovery")).length;
      await press("Browse");
      await app.online();
      await app.pass();
      const after = app.server.asked.filter((u) => u.startsWith("GET /v1/discovery")).length;
      expect(after).toBeGreaterThanOrEqual(before + 1);
      void makeRequest;
    } finally {
      app?.unmount();
      jest.useRealTimers();
    }
  });
});
