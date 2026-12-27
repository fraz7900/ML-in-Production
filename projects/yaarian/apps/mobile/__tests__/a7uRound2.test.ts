// T-048, T-052, T-054 A7u round 2: red tests for scoped questions counter, observable askedRequests,
// scope-owned clearAskedRequests, second Close on empty card, cleared ASKED_YOU_TEXT, and u7.
import { mount } from "../test-support/realApp/mount"; // first: settles React
import React from "react";

import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { EventBus } from "../src/events/bus";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { SignedInApp } from "../src/SignedInApp";
import { ScopeOwner, SessionScope } from "../src/sync/sessionScope";
import { rememberAsked, wasAsked } from "../src/viewmodel/askedRequests";
import { SafetyOutbox } from "../src/viewmodel/safetyOutbox";
import { FRIEND, INSTALL_ID, ME, TOKEN, jsonResponse, makeRequest } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const CATALOG = { interests: ["music"], languages: ["en"] };
const OWN = { accountId: ME, handle: "me_here", ...CATALOG };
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

describe("1. 662=692: status question counter is bound to the sign-in", () => {
  it("asks at once with the new sign-in's key even while the old sign-in's question never ends", async () => {
    const oldQ = deferred<{ status: "active" }>();
    const newQ = deferred<{ status: "active" }>();
    const accountStatus = jest.fn().mockReturnValueOnce(oldQ.promise).mockReturnValueOnce(newQ.promise);
    const sA = sessionOf("A", ME);
    const sB = sessionOf("B", ME);
    const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(sA) }), () => INSTALL_ID);
    const scopes = new ScopeOwner({ forSession: () => ({}) } as never, () => undefined);
    const auth = new AuthController(store, async () => ({ ...sB, ageAssurance: "declared" as const }), undefined, scopes, {
      api: { renewSession: jest.fn(async () => new Promise<never>(() => undefined)), deleteSession: jest.fn(async () => undefined), deleteAccount: jest.fn(), accountStatus },
    });
    await auth.load();
    const oldAsk = auth.checkAccount();
    expect(accountStatus).toHaveBeenCalledTimes(1);
    await auth.signOut();
    await store.save(sB);
    await auth.load();
    const beforeProof = auth.currentAsked();
    auth.connectionAccepted();
    auth.suspended(sB.sessionToken, beforeProof);
    // Must ask AT ONCE without waiting for oldQ to finish!
    expect(accountStatus).toHaveBeenCalledTimes(2);
    expect(accountStatus.mock.calls[1]![0]).toBe(sB.sessionToken);
    // When oldQ eventually resolves, it starts nothing extra.
    oldQ.resolve({ status: "active" });
    await oldAsk;
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    expect(accountStatus).toHaveBeenCalledTimes(2);
  });
});

describe("2. 73=146: every open profile observes failure of an in-flight hello", () => {
  it("restores hello on a second open profile when the in-flight send fails", async () => {
    const send = deferred<void>();
    const api = {
      getProfile: async () => ({ accountId: FRIEND, handle: "calm_fox", ...CATALOG }),
      listFriendRequests: async () => ({ items: [] }),
      sendFriendRequest: () => send.promise,
    };
    const s1 = mount(React.createElement(ProfileScreen, { api: api as never, profile: { accountId: FRIEND, handle: "calm_fox", ...CATALOG }, own: OWN, onBack: () => undefined }));
    const s2 = mount(React.createElement(ProfileScreen, { api: api as never, profile: { accountId: FRIEND, handle: "calm_fox", ...CATALOG }, own: OWN, onBack: () => undefined }));
    try {
      await s1.pass();
      await s2.pass();
      const sendBtn = s1.find("Send hello", (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words.includes("Send"));
      (sendBtn.props.onClick as (e: object) => void)(clickEvent);
      await s1.pass();
      await s2.pass();
      // (a) While s1 is sending: s1 stays on the disabled/busy offer (not "sent"); s2 offers nothing.
      expect(s1.text()).not.toContain("You've sent a request.");
      expect(s1.drawn().some((one) => (one.props.accessibilityState as { busy?: boolean } | undefined)?.busy === true || one.props.busy === true)).toBe(true);
      expect(s2.text()).not.toContain("Ask a question");
      // (b) After a non-conflict failure, both offer the hello again.
      send.reject(new ApiError("internal", 500));
      await s1.pass();
      await s2.pass();
      expect(s1.text()).toContain("Ask a question");
      expect(s2.text()).toContain("Ask a question");
    } finally {
      s1.unmount();
      s2.unmount();
    }
  });
});

describe("3. 73: askedRequests lives as long as the scope, not the drawn app", () => {
  it("keeps remembered request across SignedInApp remount in the same scope and clears on scope.close()", async () => {
    const fetchImpl = (async (url: string) => {
      const path = String(url).slice(ORIGINS.http.length).split("?")[0];
      if (path === "/v1/catalog") return jsonResponse(CATALOG);
      if (path === "/v1/me/profile") return jsonResponse(OWN);
      if (path === "/v1/friend-requests") return jsonResponse({ error: "internal" }, 500);
      return jsonResponse({ items: [] });
    }) as unknown as typeof fetch;
    const api = new ApiClient({ baseUrl: ORIGINS.http, getToken: () => TOKEN, fetchImpl });
    const scope = new SessionScope({ api, bus: new EventBus() });
    rememberAsked(api, FRIEND);
    const app1 = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: ORIGINS.ws, onSignOut: jest.fn(), scope }));
    await app1.pass();
    app1.unmount();
    expect(wasAsked(api, FRIEND)).toBe(true);
    scope.close();
    expect(wasAsked(api, FRIEND)).toBe(false);
  });
});

describe("4. 579: second Close on an empty card does not wipe another form's fallback", () => {
  it("keeps m1 words and fallback when card is closed empty after a prior Close", () => {
    const outbox = new SafetyOutbox({ block: jest.fn(), report: jest.fn() }, new EventBus());
    outbox.setDraftFor(FRIEND, "card\0", "old card words");
    outbox.draftShownAt(FRIEND, "card req_1", "card\0");
    outbox.giveUpDraft(FRIEND, "card req_1");
    outbox.setDraftFor(FRIEND, "chat\0m1", "words for m1");
    // Open and close the card again while card's own form is empty (no new draftShownAt).
    outbox.giveUpDraft(FRIEND, "card req_1");
    expect(outbox.draftFor(FRIEND, "chat\0m1")).toBe("words for m1");
    expect(outbox.draft(FRIEND)).toBe("words for m1");
  });
});

describe("5. 147: clears 'They've already asked you.' once their request is gone", () => {
  it("removes ASKED_YOU_TEXT when a later list no longer has the incoming request", async () => {
    let items: unknown[] = [makeRequest({ from: FRIEND, to: ME, status: "pending", introPromptId: "hi_connect" })];
    const api = {
      getProfile: async () => ({ accountId: FRIEND, handle: "calm_fox", ...CATALOG }),
      listFriendRequests: async () => ({ items }),
      sendFriendRequest: jest.fn(),
    };
    let setResyncs!: (n: number) => void;
    function Host() {
      const [resyncs, set] = React.useState(0);
      setResyncs = set;
      return React.createElement(ProfileScreen, { api: api as never, profile: { accountId: FRIEND, handle: "calm_fox", ...CATALOG }, own: OWN, onBack: () => undefined, resyncs });
    }
    const s = mount(React.createElement(Host));
    try {
      await s.pass();
      expect(s.text()).toContain("They've already asked you.");
      items = [];
      setResyncs(1);
      await s.pass();
      expect(s.text()).not.toContain("They've already asked you.");
      expect(s.text()).toContain("Ask a question");
    } finally {
      s.unmount();
    }
  });
});

describe("7. u7: a list started before send answered and resolving after does not wipe memory", () => {
  it("keeps remembered hello when an older pre-answer list resolves after send succeeds", async () => {
    const send = deferred<void>();
    const oldList = deferred<{ items: unknown[] }>();
    let listCall = 0;
    const api = {
      getProfile: async () => ({ accountId: FRIEND, handle: "calm_fox", ...CATALOG }),
      listFriendRequests: () => (listCall++ === 1 ? oldList.promise : Promise.resolve({ items: [] })),
      sendFriendRequest: () => send.promise,
    };
    const s1 = mount(React.createElement(ProfileScreen, { api: api as never, profile: { accountId: FRIEND, handle: "calm_fox", ...CATALOG }, own: OWN, onBack: () => undefined }));
    let s2: ReturnType<typeof mount> | null = null;
    try {
      await s1.pass();
      const sendBtn = s1.find("Send hello", (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words.includes("Send"));
      (sendBtn.props.onClick as (e: object) => void)(clickEvent);
      await s1.pass();
      // Open s2 while send is in flight: s2's listFriendRequests (call #2) starts BEFORE send answers.
      s2 = mount(React.createElement(ProfileScreen, { api: api as never, profile: { accountId: FRIEND, handle: "calm_fox", ...CATALOG }, own: OWN, onBack: () => undefined }));
      await s2.pass();
      expect(listCall).toBe(2);
      send.resolve();
      await s1.pass();
      // Now s2's older list started BEFORE send answered resolves with [] — must NOT wipe memory!
      oldList.resolve({ items: [] });
      await s2.pass();
      expect(wasAsked(api, FRIEND)).toBe(true);
      expect(s2.text()).not.toContain("Send friend request");
      expect(s2.text()).not.toContain("Ask a question");
    } finally {
      s2?.unmount();
      s1.unmount();
    }
  });
});
