// T-051 A7s: red tests for F-T-048-565, 662, 663, 579, 628, 681 and F-T-052-517, 519, 456.
import { mount } from "../test-support/realApp/mount"; // first: settles React
import React from "react";
import { Platform } from "react-native";

import { ApiError } from "../src/api/errors";
import { EventBus } from "../src/events/bus";
import { LoaderStore } from "../src/hooks/loaderStore";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { ScopeOwner } from "../src/sync/sessionScope";
import { SafetyPanel } from "../src/ui/ReportPanel";
import { createPracticeCard } from "../src/viewmodel/practiceCard";
import { SafetyOutbox } from "../src/viewmodel/safetyOutbox";
import { req } from "../test-support/askHarness";
import { FakeClock } from "../test-support/callFakes";
import { FRIEND, INSTALL_ID, ME } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react-native-safe-area-context", () => ({
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaView: "SafeAreaView",
}));

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const clickEvent = { nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined };

async function makeAuth(accountStatus: jest.Mock) {
  const session = sessionOf("A", ME);
  const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(session) }), () => INSTALL_ID);
  const scopes = new ScopeOwner({ forSession: () => ({}) } as never, () => undefined);
  const timers: { ms: number; run: () => void; off: boolean }[] = [];
  const auth = new AuthController(store, async () => { throw new Error("unused"); }, undefined, scopes, {
    api: { renewSession: jest.fn(async () => new Promise<never>(() => undefined)), deleteSession: jest.fn(async () => undefined), deleteAccount: jest.fn(), accountStatus },
    schedule: (run, ms) => {
      const t = { ms, run, off: false };
      timers.push(t);
      return () => { t.off = true; };
    },
  });
  await auth.load();
  return { auth, session, scopes, timers };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("F-T-048-565, 662, 663: single proof-count rule and doubt re-check", () => {
  it("565: accepted connection (no intervening bar) raises proof count; old 403 does not bar and asks status immediately", async () => {
    const status = deferred<{ status: "active" }>();
    const accountStatus = jest.fn(() => status.promise);
    const { auth, session } = await makeAuth(accountStatus);
    const sentBeforeProof = auth.currentAsked();
    auth.connectionAccepted();
    expect(auth.currentAsked()).toBeGreaterThan(sentBeforeProof);
    auth.suspended(session.sessionToken, sentBeforeProof);
    expect(auth.getView().barred).toBeNull();
    expect(accountStatus).toHaveBeenCalledTimes(1);
    status.resolve({ status: "active" });
    await Promise.resolve();
    await Promise.resolve();
    expect(auth.getView().barred).toBeNull();
  });

  it("662: older 403 arriving after an active status immediately asks status again and bars if suspended", async () => {
    const first = deferred<{ status: "active" }>();
    const second = deferred<{ status: "suspended"; until: null; reason: string }>();
    const accountStatus = jest.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { auth, session } = await makeAuth(accountStatus);
    const sentBeforeActive = auth.currentAsked();
    void auth.checkAccount();
    first.resolve({ status: "active" });
    await Promise.resolve();
    await Promise.resolve();
    expect(accountStatus).toHaveBeenCalledTimes(1);
    auth.suspended(session.sessionToken, sentBeforeActive);
    // Must not bar yet, AND must immediately send a new status question (ignoring 60 s floor).
    expect(auth.getView().barred).toBeNull();
    expect(accountStatus).toHaveBeenCalledTimes(2);
    second.resolve({ status: "suspended", until: null, reason: "spam" });
    await Promise.resolve();
    await Promise.resolve();
    expect(auth.getView().barred).not.toBeNull();
  });

  it("663: unanswered doubt check retries after 5 s and 15 s, then stops, and a fresh 403 after a lift bars at once", async () => {
    const accountStatus = jest.fn().mockResolvedValueOnce({ status: "active" }).mockRejectedValue(new Error("offline"));
    const { auth, session, timers } = await makeAuth(accountStatus);
    const oldProof = auth.currentAsked();
    await auth.checkAccount();
    auth.suspended(session.sessionToken, oldProof);
    await Promise.resolve();
    await Promise.resolve();
    const retry5 = timers.find((t) => !t.off && t.ms === 5_000);
    expect(retry5).toBeDefined();
    retry5!.run();
    await Promise.resolve();
    await Promise.resolve();
    const retry15 = timers.find((t) => !t.off && t.ms === 15_000);
    expect(retry15).toBeDefined();
    // Fresh 403 at current proof bars immediately.
    auth.suspended(session.sessionToken, auth.currentAsked());
    expect(auth.getView().barred).not.toBeNull();
  });
});

describe("F-T-048-579: drafts are keyed by person, place, and message", () => {
  it("person report success does not clear another message form's draft, and editing m2 leaves person draft intact", () => {
    const outbox = new SafetyOutbox({ block: jest.fn(), report: jest.fn() }, new EventBus());
    const api = outbox as unknown as {
      draftFor?: (id: string, key: string) => string;
      setDraftFor?: (id: string, key: string, words: string) => void;
    };
    expect(typeof api.draftFor).toBe("function");
    expect(typeof api.setDraftFor).toBe("function");
    api.setDraftFor!(FRIEND, "profile\0", "same words");
    api.setDraftFor!(FRIEND, "chat\0msg_2", "same words");
    api.setDraftFor!(FRIEND, "chat\0msg_2", "edited m2");
    expect(api.draftFor!(FRIEND, "profile\0")).toBe("same words");
    expect(api.draftFor!(FRIEND, "chat\0msg_2")).toBe("edited m2");
    outbox.sent({ kind: "report", report: { targetAccountId: FRIEND, context: "profile", category: "harassment", text: "same words" } });
    expect(api.draftFor!(FRIEND, "chat\0msg_2")).toBe("edited m2");
  });
});

describe("F-T-052-517: touch begun in guard lasts until ALL fingers end on the same card", () => {
  it("refuses Yes when finger 1 started in guard, timer expired, and finger 2 arrived before finger 1 lifted", async () => {
    const clock = new FakeClock();
    const card = req({ requester: FRIEND, recipient: ME });
    const yes = jest.fn();
    const door = {
      yes,
      notNow: jest.fn(),
      microphone: async () => true,
      dismiss: jest.fn(),
      cancel: jest.fn(),
      snapshot: () => ({ card, name: "calm_fox", more: 0, inCall: false, answering: null, connecting: false, text: null }),
      subscribe: () => () => undefined,
    };
    const model = createPracticeCard(door as never, clock.setTimer);
    model.start();
    model.touchStart(); // finger 1 inside guard
    clock.advance(1_100); // guard timer expires while finger 1 is still down
    model.touchStart(); // finger 2 arrives while finger 1 is still down
    model.yes(card.id);
    await Promise.resolve();
    await Promise.resolve();
    expect(yes).not.toHaveBeenCalled();
  });
});

describe("F-T-052-519 & 456: LoaderStore silent failure rules", () => {
  it("519: silent failure ending last does not hide a non-silent failure that happened while both were out", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const store = new LoaderStore<string>(
      jest.fn().mockResolvedValueOnce("good").mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise),
    );
    store.reload();
    await Promise.resolve();
    await Promise.resolve();
    store.reload();
    store.reload({ silent: true });
    first.reject(new ApiError(500, "internal"));
    await Promise.resolve();
    await Promise.resolve();
    second.reject(new ApiError(500, "internal"));
    await Promise.resolve();
    await Promise.resolve();
    expect(store.getSnapshot().error).not.toBeNull();
  });

  it("456: silent failure keeps good data with no error, except not_found still exposes errorCode", async () => {
    const store = new LoaderStore<string>(
      jest.fn().mockResolvedValueOnce("good").mockRejectedValueOnce(new ApiError(500, "internal")).mockRejectedValueOnce(new ApiError(404, "not_found")),
    );
    store.reload();
    await Promise.resolve();
    await Promise.resolve();
    store.reload({ silent: true });
    await Promise.resolve();
    await Promise.resolve();
    expect(store.getSnapshot().data).toBe("good");
    expect(store.getSnapshot().error).toBeNull();
    store.reload({ silent: true });
    await Promise.resolve();
    await Promise.resolve();
    expect(store.getSnapshot().errorCode).toBe("not_found");
  });
});

describe("F-T-048-628 & 681: ReportPanel Block question live region and synchronous double-Block lock", () => {
  it("628: Android Block confirmation renders the warning with accessibilityLiveRegion", async () => {
    const prev = Platform.OS;
    Platform.OS = "android";
    let time = 1_000;
    const s = mount(
      React.createElement(SafetyPanel, {
        api: { block: jest.fn(), report: jest.fn() } as never,
        target: { accountId: FRIEND, context: "profile" },
        onBlocked: jest.fn(),
        now: () => time,
      }),
    );
    try {
      await s.pass();
      const blockBtn = s.find("Block", (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words === "Block");
      (blockBtn.props.onClick as (e: object) => void)(clickEvent);
      await s.pass();
      const live = s.drawn().some((one) => one.props.accessibilityLiveRegion === "polite" && one.words.includes("can't undo"));
      expect(live).toBe(true);
    } finally {
      s.unmount();
      Platform.OS = prev;
    }
  });

  it("681: two synchronous activations of red Block send only one POST", async () => {
    let time = 1_000;
    const block = jest.fn(() => new Promise<void>(() => undefined));
    const s = mount(
      React.createElement(SafetyPanel, {
        api: { block, report: jest.fn() } as never,
        target: { accountId: FRIEND, context: "profile" },
        onBlocked: jest.fn(),
        now: () => time,
      }),
    );
    try {
      await s.pass();
      const firstBlock = s.find("Block", (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words === "Block");
      (firstBlock.props.onClick as (e: object) => void)(clickEvent);
      await s.pass();
      time = 2_000;
      const confirmBlock = s.find("Confirm Block", (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words === "Block");
      (confirmBlock.props.onClick as (e: object) => void)(clickEvent);
      (confirmBlock.props.onClick as (e: object) => void)(clickEvent);
      expect(block).toHaveBeenCalledTimes(1);
    } finally {
      s.unmount();
    }
  });
});
