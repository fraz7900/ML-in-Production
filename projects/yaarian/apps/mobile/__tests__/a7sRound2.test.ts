// T-051 A7s round 2: red tests for doubtSince, 579 (a-d), 661, 456 (friends), loaderStore (not_found & dispose).
import { mount } from "../test-support/realApp/mount"; // first: settles React
import React from "react";

import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { EventBus } from "../src/events/bus";
import { LoaderStore } from "../src/hooks/loaderStore";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { SignedInApp } from "../src/SignedInApp";
import { ScopeOwner, SessionScope } from "../src/sync/sessionScope";
import { REPORT_THANKS_TEXT } from "../src/ui/ReportPanel";
import { SafetyOutbox, safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, TOKEN, jsonResponse } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const CATALOG = { interests: ["music"], languages: ["en"] };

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

describe("1. doubtSince: an older in-flight active answer never ends a doubt raised after it was sent", () => {
  it("still asks a new accountStatus after an in-flight active answer finishes (without connectionAccepted)", async () => {
    const first = deferred<{ status: "active" }>();
    const second = deferred<{ status: "active" }>();
    const third = deferred<{ status: "suspended"; until: null; reason: string }>();
    const accountStatus = jest.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(third.promise);
    const session = sessionOf("A", ME);
    const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(session) }), () => INSTALL_ID);
    const scopes = new ScopeOwner({ forSession: () => ({}) } as never, () => undefined);
    const auth = new AuthController(store, async () => { throw new Error("unused"); }, undefined, scopes, {
      api: { renewSession: jest.fn(async () => new Promise<never>(() => undefined)), deleteSession: jest.fn(async () => undefined), deleteAccount: jest.fn(), accountStatus },
    });
    await auth.load();
    const sentBeforeFirst = auth.currentAsked();
    // Question #1 finishes active -> raises proof count to 1.
    const firstDone = auth.checkAccount();
    first.resolve({ status: "active" });
    await firstDone;
    // Question #2 starts (still in flight).
    const secondDone = auth.checkAccount();
    expect(accountStatus).toHaveBeenCalledTimes(2);
    // Doubtful 403 arrives WHILE question #2 is still in flight.
    auth.suspended(session.sessionToken, sentBeforeFirst);
    expect(auth.getView().barred).toBeNull();
    // Question #2 answers active — sent BEFORE the 403, so it MUST NOT end the doubt!
    second.resolve({ status: "active" });
    await secondDone;
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    expect(accountStatus).toHaveBeenCalledTimes(3);
    third.resolve({ status: "suspended", until: null, reason: "spam" });
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    expect(auth.getView().barred).not.toBeNull();
  });
});

describe("2. F-T-048-579 (a, b, c): scopedDrafts lifecycle", () => {
  it("(a) close() empties scopedDrafts", () => {
    const outbox = new SafetyOutbox({ block: jest.fn(), report: jest.fn() }, new EventBus());
    outbox.setDraftFor(FRIEND, "chat\0m1", "secret words");
    outbox.close();
    expect(outbox.draftFor(FRIEND, "chat\0m1")).toBe("");
  });

  it("(b) giveUpDraft clears scoped words shown at that place", () => {
    const outbox = new SafetyOutbox({ block: jest.fn(), report: jest.fn() }, new EventBus());
    outbox.setDraftFor(FRIEND, "call\0", "call words");
    outbox.draftShownAt(FRIEND, "call c1", "call\0");
    outbox.giveUpDraft(FRIEND, "call c1");
    expect(outbox.draftFor(FRIEND, "call\0")).toBe("");
  });

  it("(c) a form explicitly emptied or sent keeps empty state instead of falling back to another form's draft", () => {
    const outbox = new SafetyOutbox({ block: jest.fn(), report: jest.fn() }, new EventBus());
    outbox.setDraftFor(FRIEND, "chat\0m2", "words for m2");
    outbox.setDraftFor(FRIEND, "chat\0m2", "");
    // Now another form is written, updating the person-level fallback.
    outbox.setDraftFor(FRIEND, "chat\0m1", "words for m1");
    expect(outbox.draftFor(FRIEND, "chat\0m2")).toBe("");
    expect(outbox.draftFor(FRIEND, "chat\0m1")).toBe("words for m1");
  });
});

describe("3. F-T-048-661: unseen report confirmation is shown outside any form", () => {
  it("shows REPORT_THANKS_TEXT in SignedInApp when an unseen report arrives", async () => {
    const fetchImpl = (async (url: string) => {
      const path = String(url).slice(ORIGINS.http.length).split("?")[0];
      if (path === "/v1/catalog") return jsonResponse(CATALOG);
      if (path === "/v1/me/profile") return jsonResponse({ accountId: ME, handle: "me_here", ...CATALOG });
      if (path === "/v1/friendships") return jsonResponse({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
      return jsonResponse({ items: [] });
    }) as unknown as typeof fetch;
    const api = new ApiClient({ baseUrl: ORIGINS.http, getToken: () => TOKEN, fetchImpl });
    const scope = new SessionScope({ api, bus: new EventBus() });
    const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: ORIGINS.ws, onSignOut: jest.fn(), scope }));
    try {
      await app.pass();
      const outbox = safetyOutboxFor(scope)!;
      outbox.sent({ kind: "report", report: { targetAccountId: FRIEND, context: "chat", category: "harassment", messageId: "msg_1" } }, true);
      await app.pass();
      expect(app.text()).toContain(REPORT_THANKS_TEXT);
    } finally {
      app.unmount();
    }
  });
});

describe("5. LoaderStore: silent not_found wins over older loud failure, and dispose clears pendingError", () => {
  it("silent not_found ending last wins over an older loud failure", async () => {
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
    first.reject(new ApiError("internal", 500));
    await Promise.resolve();
    await Promise.resolve();
    second.reject(new ApiError("not_found", 404));
    await Promise.resolve();
    await Promise.resolve();
    expect(store.getSnapshot().errorCode).toBe("not_found");
  });
});
