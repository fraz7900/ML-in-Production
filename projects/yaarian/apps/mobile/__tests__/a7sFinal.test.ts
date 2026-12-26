// T-051 A7s final: red tests for 661 (clear/hide/repeat), 566 (i11 reset), 580 (immediate Back), 457 (2nd finger + stale pendingError).
import { mount } from "../test-support/realApp/mount"; // first: settles React
import React from "react";

import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { EventBus } from "../src/events/bus";
import { LoaderStore } from "../src/hooks/loaderStore";
import { ChatScreen } from "../src/screens/ChatScreen";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { SignedInApp } from "../src/SignedInApp";
import { ScopeOwner, SessionScope } from "../src/sync/sessionScope";
import { REPORT_THANKS_TEXT, SafetyPanel } from "../src/ui/ReportPanel";
import { createPracticeCard } from "../src/viewmodel/practiceCard";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { req } from "../test-support/askHarness";
import { FakeClock } from "../test-support/callFakes";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, TOKEN, jsonResponse, makeMessage } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const CATALOG = { interests: ["music"], languages: ["en"] };
const clickEvent = { nativeEvent: {}, persist: () => undefined, stopPropagation: () => undefined, preventDefault: () => undefined };

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("F-T-048-661: reportNotice clears on screen change / form open, hides for any form, repeats", () => {
  async function startWorld() {
    const fetchImpl = (async (url: string) => {
      const path = String(url).slice(ORIGINS.http.length).split("?")[0];
      if (path === "/v1/catalog") return jsonResponse(CATALOG);
      if (path === "/v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", ...CATALOG });
      if (path === "/v1/friendships") return jsonResponse({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
      if (path.endsWith("/messages")) return jsonResponse({ items: [] });
      return jsonResponse({ items: [] });
    }) as unknown as typeof fetch;
    const api = new ApiClient({ baseUrl: ORIGINS.http, getToken: () => TOKEN, fetchImpl });
    const scope = new SessionScope({ api, bus: new EventBus() });
    const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: ORIGINS.ws, onSignOut: jest.fn(), scope }));
    await app.pass();
    const outbox = safetyOutboxFor(scope)!;
    const press = async (label: string) => {
      const found = app.find(`button "${label}"`, (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words === label);
      (found.props.onClick as (e: object) => void)(clickEvent);
      await app.pass();
    };
    const sendUnseen = async (id: string) => {
      outbox.sent({ kind: "report", report: { targetAccountId: FRIEND, context: "chat", category: "harassment", messageId: id } }, true);
      await app.pass();
    };
    return { app, outbox, press, sendUnseen };
  }

  it("is shown in an open chat, cleared on tab change, and shown again for a second report", async () => {
    const w = await startWorld();
    try {
      await w.press("calm_fox");
      await w.sendUnseen("msg_1");
      expect(w.app.text()).toContain(REPORT_THANKS_TEXT);
      await w.press("Back");
      expect(w.app.text()).not.toContain(REPORT_THANKS_TEXT);
      await w.press("Settings");
      expect(w.app.text()).not.toContain(REPORT_THANKS_TEXT);
      await w.sendUnseen("msg_2");
      expect(w.app.text()).toContain(REPORT_THANKS_TEXT);
    } finally {
      w.app.unmount();
    }
  });

  it("is not shown beside an open report form without a messageId (e.g. profile form)", async () => {
    const w = await startWorld();
    const panel = mount(
      React.createElement(SafetyPanel, {
        api: { block: jest.fn(), report: jest.fn() } as never,
        target: { accountId: "acct_HHHHHHHHHHHHHHHHHHHHHH" as never, context: "profile" },
        onBlocked: jest.fn(),
        outbox: w.outbox,
        openOnly: true,
      }),
    );
    try {
      await panel.pass();
      await w.sendUnseen("msg_1");
      expect(w.app.text()).not.toContain(REPORT_THANKS_TEXT);
    } finally {
      panel.unmount();
      w.app.unmount();
    }
  });
});

describe("F-T-048-566: session reset (i11) clears doubt timers and proof marks cleanly", () => {
  it("cancels an armed doubt retry timer when the session is rejected (sign-out/reset)", async () => {
    const accountStatus = jest.fn().mockResolvedValueOnce({ status: "active" }).mockRejectedValue(new Error("offline"));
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
    const oldProof = auth.currentAsked();
    await auth.checkAccount();
    auth.suspended(session.sessionToken, oldProof);
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    expect(timers.some((t) => !t.off && t.ms === 5_000)).toBe(true);
    await auth.sessionRejected(session.sessionToken);
    expect(timers.filter((t) => t.ms === 5_000).every((t) => t.off)).toBe(true);
  });
});

describe("F-T-048-580: immediate Back when the message form opens stays on the chat", () => {
  it("closes only the message report form, never calls onBack", async () => {
    const onBack = jest.fn();
    const friendship = { id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" };
    const api = { listMessages: async () => ({ items: [makeMessage("hello", "2026-12-24T00:00:00.000Z", FRIEND)] }), sendMessage: jest.fn() };
    const s = mount(React.createElement(ChatScreen, { api: api as never, me: ME, friendship, bus: new EventBus(), onBack, onBlocked: () => undefined }));
    try {
      await s.pass();
      const reportMsg = s.find("Report message", (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words === "Report message");
      (reportMsg.props.onClick as (e: object) => void)(clickEvent);
      await s.pass();
      const backBtn = s.find("Back", (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words === "Back");
      (backBtn.props.onClick as (e: object) => void)(clickEvent);
      await s.pass();
      expect(onBack).not.toHaveBeenCalled();
      expect(s.text()).toContain("About this message:");
    } finally {
      s.unmount();
    }
  });
});

describe("F-T-052-457: second-finger microphone wait and stale pendingError after a cleared failure", () => {
  it("refuses Yes after finger 1 in guard + finger 2 after guard, waiting past microphone step", async () => {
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
    model.touchStart();
    clock.advance(1_100);
    model.touchStart();
    model.yes(card.id);
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    expect(yes).not.toHaveBeenCalled();
  });

  it("clears pendingError once a newer read succeeds so a later silent failure stays silent", async () => {
    const loud = deferred<string>();
    const ok = deferred<string>();
    const silentFail = deferred<string>();
    const store = new LoaderStore<string>(
      jest.fn().mockResolvedValueOnce("initial").mockReturnValueOnce(loud.promise).mockReturnValueOnce(ok.promise).mockReturnValueOnce(silentFail.promise),
    );
    store.reload();
    await Promise.resolve();
    await Promise.resolve();
    store.reload();
    store.reload();
    loud.reject(new ApiError("internal", 500));
    await Promise.resolve();
    await Promise.resolve();
    ok.resolve("fresh");
    await Promise.resolve();
    await Promise.resolve();
    store.reload({ silent: true });
    silentFail.reject(new ApiError("internal", 500));
    await Promise.resolve();
    await Promise.resolve();
    expect(store.getSnapshot().data).toBe("fresh");
    expect(store.getSnapshot().error).toBeNull();
  });
});
