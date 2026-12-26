// T-048, T-052, T-054 A7u: red tests for 579, 662=692, 700=694, 640=631, 73=146, 147, 690, 691.
import { mount } from "../test-support/realApp/mount"; // first: settles React
import React from "react";

import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { EventBus } from "../src/events/bus";
import { DiscoveryScreen } from "../src/screens/DiscoveryScreen";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { SignedInApp } from "../src/SignedInApp";
import { ScopeOwner, SessionScope } from "../src/sync/sessionScope";
import { REPORT_THANKS_TEXT, SafetyPanel } from "../src/ui/ReportPanel";
import { SafetyOutbox, safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, TOKEN, jsonResponse, makeRequest } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const CATALOG = { interests: ["music"], languages: ["en"] };
const OWN = { accountId: ME, handle: "me_here", ...CATALOG };
const OTHER = "acct_HHHHHHHHHHHHHHHHHHHHHH" as const;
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

describe("579 (048): Close at a card or ended call keeps every other kept text of that person", () => {
  it("gives up only the card's own text and matching fallback, keeping m1 and m2", () => {
    const outbox = new SafetyOutbox({ block: jest.fn(), report: jest.fn() }, new EventBus());
    outbox.setDraftFor(FRIEND, "chat\0m1", "words for m1");
    outbox.setDraftFor(FRIEND, "chat\0m2", "words for m2");
    outbox.draftShownAt(FRIEND, "card req_1");
    outbox.giveUpDraft(FRIEND, "card req_1");
    expect(outbox.draftFor(FRIEND, "chat\0m1")).toBe("words for m1");
    expect(outbox.draftFor(FRIEND, "chat\0m2")).toBe("words for m2");
    expect(outbox.draft(FRIEND)).toBe("");
  });
});

describe("662=692 (048): status question from an older sign-in never swallows doubt on the new sign-in", () => {
  it("re-asks with the new sign-in's token when the old sign-in's question ends", async () => {
    const oldQ = deferred<{ status: "active" }>();
    const newQ = deferred<{ status: "suspended"; until: null; reason: string }>();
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
    expect(auth.currentAsked()).toBe(0);
    const beforeProof = auth.currentAsked();
    auth.connectionAccepted();
    auth.suspended(sB.sessionToken, beforeProof);
    // Old sign-in's question now finishes — must trigger a NEW question for sB!
    oldQ.resolve({ status: "active" });
    await oldAsk;
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    expect(accountStatus).toHaveBeenCalledTimes(2);
    expect(accountStatus.mock.calls[1]![0]).toBe(sB.sessionToken);
  });
});

describe("700=694 (048): signOut() ends the doubt and leaves no timer", () => {
  it("cancels the armed doubt retry timer on signOut()", async () => {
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
    await auth.signOut();
    expect(timers.filter((t) => t.ms === 5_000).every((t) => t.off)).toBe(true);
  });
});

describe("640=631 (052): a dropped page does not swallow a due refresh", () => {
  it("runs reread() when a dropped Show more page arrives with refreshDue set", async () => {
    const p1 = { items: [{ accountId: FRIEND, handle: "calm_fox", ...CATALOG }], nextCursor: "c1" };
    const browse2 = deferred<{ items: typeof p1.items; nextCursor: string | null }>();
    const more1 = deferred<{ items: typeof p1.items; nextCursor: string | null }>();
    const reads: ReturnType<typeof deferred<typeof p1>>[] = [];
    let call = 0;
    const api = {
      discover: () => {
        call += 1;
        if (call === 1) return Promise.resolve(p1);
        if (call === 2) return browse2.promise;
        if (call === 3) return more1.promise;
        const d = deferred<typeof p1>();
        reads.push(d);
        return d.promise;
      },
    };
    let setResyncs!: (fn: (n: number) => number) => void;
    function Host() {
      const [resyncs, set] = React.useState(0);
      setResyncs = set;
      return React.createElement(DiscoveryScreen, { api: api as never, catalog: CATALOG, own: OWN, resyncs });
    }
    const s = mount(React.createElement(Host));
    const press = async (label: string) => {
      const found = s.find(`button "${label}"`, (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words === label);
      (found.props.onClick as (e: object) => void)(clickEvent);
      await s.pass();
    };
    try {
      await s.pass();
      await press("Music");
      await press("Browse");
      await press("Browse");
      await press("Show more");
      setResyncs((n) => n + 1);
      await s.pass();
      // browse2 finishes first (moves listCursor to "c2", keeps pages=1), then more1 arrives with stale cursor "c1".
      browse2.resolve({ items: [{ accountId: OTHER, handle: "quiet_owl", ...CATALOG }], nextCursor: "c2" });
      await s.pass();
      more1.resolve({ items: [], nextCursor: null });
      await s.pass();
      expect(call).toBe(4);
    } finally {
      s.unmount();
    }
  });
});

describe("73=146 & 147 (054): remember at tap, forget on non-conflict failure, hide beneath incoming/accepted", () => {
  it("146: remembers immediately on tap and forgets on non-conflict failure", async () => {
    const send = deferred<void>();
    const api = {
      getProfile: async () => ({ accountId: FRIEND, handle: "calm_fox", ...CATALOG }),
      listFriendRequests: async () => ({ items: [] }),
      sendFriendRequest: () => send.promise,
    };
    const s1 = mount(React.createElement(ProfileScreen, { api: api as never, profile: { accountId: FRIEND, handle: "calm_fox", ...CATALOG }, own: OWN, onBack: () => undefined }));
    try {
      await s1.pass();
      const sendBtn = s1.find("Send hello", (one) => typeof one.type === "string" && typeof one.props.onClick === "function" && one.words.includes("Send"));
      (sendBtn.props.onClick as (e: object) => void)(clickEvent);
      await s1.pass();
      // Re-open profile while POST is still in flight: hello must NOT be offered!
      const s2 = mount(React.createElement(ProfileScreen, { api: api as never, profile: { accountId: FRIEND, handle: "calm_fox", ...CATALOG }, own: OWN, onBack: () => undefined }));
      try {
        await s2.pass();
        expect(s2.text()).not.toContain("Ask a question");
      } finally {
        s2.unmount();
      }
      // Reject with non-conflict error: must forget so hello returns.
      send.reject(new ApiError("internal", 500));
      await s1.pass();
      const s3 = mount(React.createElement(ProfileScreen, { api: api as never, profile: { accountId: FRIEND, handle: "calm_fox", ...CATALOG }, own: OWN, onBack: () => undefined }));
      try {
        await s3.pass();
        expect(s3.text()).toContain("Ask a question");
      } finally {
        s3.unmount();
      }
    } finally {
      s1.unmount();
    }
  });

  it("147: hides hello when the list shows an incoming pending request from that person", async () => {
    const incoming = makeRequest({ from: FRIEND, to: ME, status: "pending", introPromptId: "hi_connect" });
    const api = {
      getProfile: async () => ({ accountId: FRIEND, handle: "calm_fox", ...CATALOG }),
      listFriendRequests: async () => ({ items: [incoming] }),
      sendFriendRequest: jest.fn(),
    };
    const s = mount(React.createElement(ProfileScreen, { api: api as never, profile: { accountId: FRIEND, handle: "calm_fox", ...CATALOG }, own: OWN, onBack: () => undefined }));
    try {
      await s.pass();
      expect(s.text()).toContain("They've already asked you.");
      expect(s.text()).not.toContain("Ask a question");
    } finally {
      s.unmount();
    }
  });
});

describe("690 & 691 (048): late thanks shows once after another form closes and is live", () => {
  it("690 & 691: keeps late thanks queued while another form is open, shows it live once closed", async () => {
    const fetchImpl = (async (url: string) => {
      const path = String(url).slice(ORIGINS.http.length).split("?")[0];
      if (path === "/v1/catalog") return jsonResponse(CATALOG);
      if (path === "/v1/me/profile") return jsonResponse(OWN);
      if (path === "/v1/friendships") return jsonResponse({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
      return jsonResponse({ items: [] });
    }) as unknown as typeof fetch;
    const api = new ApiClient({ baseUrl: ORIGINS.http, getToken: () => TOKEN, fetchImpl });
    const scope = new SessionScope({ api, bus: new EventBus() });
    const app = mount(React.createElement(SignedInApp, { api, session: sessionOf("A", ME), wsOrigin: ORIGINS.ws, onSignOut: jest.fn(), scope }));
    const outbox = safetyOutboxFor(scope)!;
    const panel = mount(
      React.createElement(SafetyPanel, {
        api: { block: jest.fn(), report: jest.fn() } as never,
        target: { accountId: OTHER, context: "profile" },
        onBlocked: jest.fn(),
        outbox,
        openOnly: true,
      }),
    );
    try {
      await app.pass();
      await panel.pass();
      outbox.sent({ kind: "report", report: { targetAccountId: FRIEND, context: "chat", category: "harassment", messageId: "msg_1" } }, true);
      await app.pass();
      expect(app.text()).not.toContain(REPORT_THANKS_TEXT);
      panel.unmount();
      await app.pass();
      expect(app.text()).toContain(REPORT_THANKS_TEXT);
      const isLive = app.drawn().some((one) => one.props.accessibilityLiveRegion === "polite" && one.words.includes(REPORT_THANKS_TEXT));
      expect(isLive).toBe(true);
    } finally {
      app.unmount();
    }
  });
});
