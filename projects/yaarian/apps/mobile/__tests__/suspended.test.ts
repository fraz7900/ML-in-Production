/**
 * T-053 S2a: the app of a suspended person keeps the key, closes what runs, and asks the server how the account stands.
 * The app's own wiring (`appOwnerFor`) with the real client, controller and scope; only fetch and storage are fake.
 */
import { AppState } from "react-native";

import { AppRoot } from "../App";
import { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";
import { callRuntimeFor } from "../src/calls/callScope";
import { practiceRuntimeFor } from "../src/practice/practiceScope";
import { SuspendedScreen } from "../src/screens/SuspendedScreen";
import { appOwnerFor } from "../src/session/appOwner";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { SignedInApp } from "../src/SignedInApp";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, TOKEN, jsonResponse, makeRequest } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../src/calls/rollout", () => ({ ...(jest.requireActual("../src/calls/rollout") as object), PRACTICE_SCREENS_ENABLED: true }));
const socket: { onStatus: (status: string) => void; onStood?: () => void } = { onStatus: () => undefined };
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: typeof socket) => (Object.assign(socket, options), () => undefined),
}));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => ({ data: null, loading: true, error: null, errorCode: null, reload: () => undefined, set: () => undefined }),
  messageFor: () => "failed",
}));

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const KEY = "yaarian.session";
const SUSPENDED = { error: "suspended" };
const UNTIL = "2026-12-30T10:00:00.000Z";
const suspendedUntil = (until: string | null, reason = "spam") => ({ status: "suspended", until, reason });
const forbidden = () => jsonResponse(SUSPENDED, 403);

beforeEach(() => {
  jest.spyOn(AppState, "addEventListener").mockImplementation(() => ({ remove: () => undefined }) as never);
});
afterEach(() => jest.restoreAllMocks());

/** The running app, signed in. `status` answers the account's own route; everything else is refused while `barred`. */
async function phone() {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const server = { barred: false, status: (): Response | Promise<Response> => jsonResponse(suspendedUntil(null)) };
  const sent: string[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice(ORIGINS.http.length);
    sent.push(`${init.method} ${path}`);
    if (path === "/v1/account/status") return server.status();
    if (path === "/v1/session/renew") return jsonResponse({ expiresAt: "2099-01-01T00:00:00.000Z" });
    if (path === "/v1/session") return new Response(null, { status: 204 });
    return server.barred ? forbidden() : jsonResponse({ items: [] });
  }) as unknown as typeof fetch;
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  owner.screenShown();
  await flush();
  const { auth, scopes } = owner;
  const view = () => auth.getView();
  const asked = () => sent.filter((line) => line === "GET /v1/account/status").length;
  /** Any request of the session meets the refusal. */
  const refused = async () => {
    server.barred = true;
    const failure = await scopes.current()!.api.listFriends().catch((error: unknown) => error);
    await flush();
    return failure;
  };
  return { ...owner, storage, store, fetchImpl, server, sent, view, asked, refused };
}

const callOptions = { selfId: ME, environment: "test" as const };

describe("the client knows our 403 before any other reading", () => {
  const client = (body: unknown, onSuspended: jest.Mock, status = 403) =>
    new ApiClient({
      baseUrl: ORIGINS.http,
      getToken: () => TOKEN,
      onSuspended,
      fetchImpl: (async () => jsonResponse(body, status)) as unknown as typeof fetch,
    });
  const consent = { friendshipId: FRIENDSHIP, enabled: true };
  const METHODS: Record<string, (c: ApiClient) => Promise<unknown>> = {
    send: (c) => c.send({ method: "GET", path: "/v1/anything", response: null }),
    renewSession: (c) => c.renewSession(),
    deleteSession: (c) => c.deleteSession(),
    // The server never answers a deletion with this (T-052); the client reads the word as for every request.
    deleteAccount: (c) => c.deleteAccount(),
    getAccountStatus: (c) => c.getAccountStatus(),
    discover: (c) => c.discover({ languages: ["ur"] }),
    getMyProfile: (c) => c.getMyProfile(),
    getProfile: (c) => c.getProfile(FRIEND as never),
    saveMyProfile: (c) => c.saveMyProfile({ interests: [], languages: ["ur"] }),
    sendFriendRequest: (c) => c.sendFriendRequest({ to: FRIEND, introPromptId: "hi_connect" }),
    listFriendRequests: (c) => c.listFriendRequests(),
    actOnFriendRequest: (c) => c.actOnFriendRequest({ requestId: makeRequest().id, action: "accept" }),
    listFriends: (c) => c.listFriends(),
    listMessages: (c) => c.listMessages(FRIENDSHIP as never),
    sendMessage: (c) => c.sendMessage({ friendshipId: FRIENDSHIP, text: "hi" }),
    getCallConsent: (c) => c.getCallConsent(FRIENDSHIP as never),
    setCallConsent: (c) => c.setCallConsent(consent),
    getCallConsentOffer: (c) => c.getCallConsentOffer(FRIENDSHIP as never),
    setCallConsentOffer: (c) => c.setCallConsentOffer(consent),
    confirmCallConsent: (c) => c.confirmCallConsent(FRIENDSHIP as never, `cr1_${"a".repeat(341)}A` as never),
    getCallSettings: (c) => c.getCallSettings(),
    setCallSettings: (c) => c.setCallSettings({ receiveCalls: true, quietHours: null }),
    block: (c) => c.block({ accountId: FRIEND }),
    unfriend: (c) => c.unfriend(FRIENDSHIP as never, () => undefined),
    report: (c) => c.report({ targetAccountId: FRIEND as never, context: "profile", category: "spam_or_scam" }),
  };
  const WITHOUT_SIGN_IN = ["register", "getCatalog"];

  it("every method with a sign-in is in the table", () => {
    const own = Object.getOwnPropertyNames(ApiClient.prototype).filter((name) => !["constructor", "forSession", "request"].includes(name));
    expect(Object.keys(METHODS).concat(WITHOUT_SIGN_IN).sort()).toEqual(own.sort());
  });

  it.each(Object.entries(METHODS))("%s tells the owner and fails as suspended", async (_, run) => {
    const told = jest.fn();
    await expect(run(client(SUSPENDED, told))).rejects.toMatchObject({ code: "suspended", status: 403 });
    expect(told.mock.calls).toEqual([[TOKEN]]);
  });

  it.each([
    ["a proxy's page", "<html>Forbidden</html>"],
    ["our body with one field more", { ...SUSPENDED, message: "x" }],
    ["another word", { error: "not_adult" }],
  ])("a 403 with %s is not it", async (_, body) => {
    const told = jest.fn();
    await expect(client(body, told).listFriends()).rejects.toBeInstanceOf(ApiError);
    await expect(client(body, told).deleteSession()).rejects.toMatchObject({ code: "invalid_response" });
    expect(told).not.toHaveBeenCalled();
  });

  it("neither a request without a sign-in nor the word on another status is", async () => {
    const told = jest.fn();
    await expect(client(SUSPENDED, told).getCatalog()).rejects.toBeInstanceOf(ApiError);
    await expect(client(SUSPENDED, told, 409).listFriends()).rejects.toBeInstanceOf(ApiError);
    expect(told).not.toHaveBeenCalled();
  });

  it("a reason that this app does not know reads as rules", async () => {
    await expect(client(suspendedUntil(UNTIL, "later_word"), jest.fn(), 200).getAccountStatus()).resolves.toEqual(suspendedUntil(UNTIL, "rules"));
    await expect(client({ status: "banned", reason: "later_word" }, jest.fn(), 200).getAccountStatus()).resolves.toEqual({ status: "banned", reason: "rules" });
  });
});

describe("what happens then", () => {
  it("the key stays, and the call and the practice are closed before the caller hears anything", async () => {
    const t = await phone();
    const scope = t.scopes.current()!;
    const calls = callRuntimeFor(scope, callOptions)!;
    const destroyed = jest.spyOn(calls.controller, "destroy");
    calls.controller.start(FRIENDSHIP, FRIEND); // a call under way
    expect(practiceRuntimeFor(scope, { selfId: ME, calls })).not.toBeNull();
    t.server.barred = true;
    const seen = await scope.api.listFriends().catch(() => [destroyed.mock.calls.length, callRuntimeFor(scope, callOptions), t.view().barred !== null]);
    expect(seen).toEqual([1, null, true]);
    expect(practiceRuntimeFor(scope, { selfId: ME, calls })).toBeNull();
    await flush();
    expect([t.view().state.kind, t.storage.data.has(KEY), t.view().barred]).toEqual(["signedIn", true, { status: suspendedUntil(null), unanswered: false }]);
  });

  it("a report that waits, or that a screen was saying, stays in the box; the next call is a new one", async () => {
    const t = await phone();
    const scope = t.scopes.current()!;
    const box = safetyOutboxFor(scope)!;
    const calls = callRuntimeFor(scope, callOptions)!;
    const report = (context: "chat" | "profile") => ({ kind: "report" as const, report: { targetAccountId: FRIEND as never, context, category: "harassment" as const, text: context } });
    box.keep(report("chat"), "sam");
    box.show(report("profile"), "sam", 0, "profile");
    await t.refused();
    expect(box.getSnapshot()[0]!.requests).toEqual([report("chat"), report("profile")]);
    expect(safetyOutboxFor(scope)).toBe(box);
    t.server.status = () => jsonResponse({ status: "active" });
    await t.auth.checkAccount();
    expect(t.view().barred).toBeNull();
    expect(safetyOutboxFor(scope)).toBe(box);
    expect(callRuntimeFor(scope, callOptions)).not.toBe(calls);
    expect(callRuntimeFor(scope, callOptions)).not.toBeNull();
  });

  it("prolonged, then banned: the server's last word is shown", async () => {
    const t = await phone();
    t.server.status = () => jsonResponse(suspendedUntil(UNTIL));
    await t.refused();
    t.server.status = () => jsonResponse(suspendedUntil("2027-01-30T10:00:00.000Z", "rules"));
    await t.auth.checkAccount();
    expect(t.view().barred!.status).toEqual(suspendedUntil("2027-01-30T10:00:00.000Z", "rules"));
    t.server.status = () => jsonResponse({ status: "banned", reason: "rules" });
    await t.auth.checkAccount();
    expect(t.view().barred!.status).toEqual({ status: "banned", reason: "rules" });
  });

  it("an end that has passed by the phone's clock opens nothing", async () => {
    const t = await phone();
    t.server.status = () => jsonResponse(suspendedUntil("2020-01-01T00:00:00.000Z"));
    await t.refused();
    expect(t.view().barred).not.toBeNull();
  });

  const NO_ANSWER: [string, () => Response | Promise<Response>][] = [
    ["an older server's 404", () => jsonResponse({ error: "not_found" }, 404)],
    ["no connection", () => Promise.reject(new Error("offline"))],
  ];

  it.each(NO_ANSWER)("%s changes nothing: barred stays with the last answer, and an open app stays open", async (_, noAnswer) => {
    const t = await phone();
    t.server.status = noAnswer;
    await t.auth.checkAccount(); // as after a closed socket
    expect([t.view().barred, t.scopes.current()!.state]).toEqual([null, "open"]);
    await t.refused();
    expect(t.view().barred).toEqual({ status: null, unanswered: true });
    t.server.status = () => jsonResponse(suspendedUntil(UNTIL));
    await t.auth.checkAccount();
    t.server.status = noAnswer;
    await t.auth.checkAccount();
    expect(t.view().barred).toEqual({ status: suspendedUntil(UNTIL), unanswered: true });
  });

  it("an open app whose question is answered 'suspended' closes too", async () => {
    const t = await phone();
    const calls = callRuntimeFor(t.scopes.current()!, callOptions)!;
    const destroyed = jest.spyOn(calls.controller, "destroy");
    t.server.status = () => jsonResponse(suspendedUntil(UNTIL));
    await t.auth.checkAccount();
    expect([destroyed.mock.calls.length, t.view().barred!.status]).toEqual([1, suspendedUntil(UNTIL)]);
  });

  it("an older answer does not undo a newer one", async () => {
    const t = await phone();
    const late = deferred<Response>();
    t.server.status = () => late.promise;
    const first = t.auth.checkAccount();
    t.server.status = () => jsonResponse(suspendedUntil(UNTIL));
    await t.refused();
    late.resolve(jsonResponse({ status: "active" }));
    await first;
    expect(t.view().barred!.status).toEqual(suspendedUntil(UNTIL));
  });

  it("our 401 on the question ends the sign-in", async () => {
    const t = await phone();
    t.server.status = () => jsonResponse({ error: "unauthorized" }, 401);
    await t.refused();
    await t.auth.settled();
    expect([t.view().state.kind, t.view().barred, t.storage.data.has(KEY)]).toEqual(["signedOut", null, false]);
  });

  it("a return to the app asks again; signing out works from there and erases the key", async () => {
    const t = await phone();
    await t.refused();
    const before = t.asked();
    t.auth.onForeground();
    await flush();
    expect(t.asked()).toBe(before + 1);
    await t.auth.signOut();
    expect([t.view().state.kind, t.view().barred, t.storage.data.has(KEY)]).toEqual(["signedOut", null, false]);
    expect(t.sent).toContain("DELETE /v1/session");
  });

  it("a renewal looks again", async () => {
    const t = await phone();
    await t.refused();
    const before = t.asked();
    jest.spyOn(performance, "now").mockReturnValue(performance.now() + 2 * 60 * 60 * 1000);
    jest.spyOn(Date, "now").mockReturnValue(Date.now() + 2 * 60 * 60 * 1000);
    t.auth.checkSignIn(sessionOf("A").sessionToken); // a renewal, whether due or not
    await flush();
    expect(t.asked()).toBe(before + 1);
  });
});

describe("what is shown, and the socket", () => {
  type Element = { type: unknown; props: { children?: unknown; text?: string; onRefused?: () => void; onStood?: () => void } };

  it("instead of the app the one screen, and nothing of the app", async () => {
    const t = await phone();
    const root = mountShimmed(AppRoot as unknown as (p: object) => Element, { origins: ORIGINS, store: t.store, fetchImpl: t.fetchImpl });
    expect(root.render().type).toBe(SignedInApp);
    await t.refused();
    const screen = root.render();
    expect(screen.type).toBe(SuspendedScreen);
    const buttons = screen.props as unknown as { onCheck: () => void; onSignOut: () => void };
    const before = t.asked();
    buttons.onCheck();
    await flush();
    expect(t.asked()).toBe(before + 1);
    buttons.onSignOut();
    await t.auth.settled();
    await flush();
    expect([t.view().state.kind, t.storage.data.has(KEY)]).toEqual(["signedOut", false]);
  });

  it("the screen's `Check again` ends when the question has, not at once (F-T-053-161)", async () => {
    const t = await phone();
    const root = mountShimmed(AppRoot as unknown as (p: object) => Element, { origins: ORIGINS, store: t.store, fetchImpl: t.fetchImpl });
    root.render();
    await t.refused();
    const answer = deferred<Response>();
    t.server.status = () => answer.promise;
    let ended = false;
    const asked = (root.render().props as unknown as { onCheck: () => Promise<void> }).onCheck().then(() => (ended = true));
    await flush();
    expect(ended).toBe(false);
    answer.resolve(jsonResponse(suspendedUntil(null)));
    await asked;
    expect(ended).toBe(true);
  });

  it("each loss of a socket that stood is told at once, and the failed tries after it not one by one", () => {
    const onRefused = jest.fn();
    const quiet = () => new Promise<never>(() => undefined);
    const api = { forSession: () => api, listFriends: quiet, getCatalog: quiet, getMyProfile: quiet } as never;
    mountShimmed(SignedInApp, { api, session: sessionOf("A"), wsOrigin: ORIGINS.ws, onSignOut: () => undefined, onRefused }).render();
    for (const status of ["connecting", "closed", "connecting", "open"]) socket.onStatus(status);
    socket.onStood!();
    expect(onRefused).not.toHaveBeenCalled();
    for (const status of ["closed", "connecting", "closed", "connecting", "closed"]) socket.onStatus(status);
    expect(onRefused).toHaveBeenCalledTimes(1);
    socket.onStatus("open");
    socket.onStood!();
    socket.onStatus("closed");
    expect(onRefused).toHaveBeenCalledTimes(2);
  });

  it("the app's socket closing asks the server", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0); // the question goes at once (A7g: under the one rule)
    const t = await phone();
    const root = mountShimmed(AppRoot as unknown as (p: object) => Element, { origins: ORIGINS, store: t.store, fetchImpl: t.fetchImpl });
    const before = t.asked();
    root.render().props.onRefused!();
    await flush();
    expect([t.asked(), t.view().barred !== null]).toEqual([before + 1, true]);
  });

  it("the app's socket having stood ends the watch (A7g)", async () => {
    const stood = jest.spyOn(AuthController.prototype, "connectionOpened");
    const t = await phone();
    const root = mountShimmed(AppRoot as unknown as (p: object) => Element, { origins: ORIGINS, store: t.store, fetchImpl: t.fetchImpl });
    root.render().props.onStood!();
    expect(stood).toHaveBeenCalledTimes(1);
  });
});

describe("F-T-053-137: only an answer makes an older question's answer count for nothing", () => {
  const active = () => jsonResponse({ status: "active" });
  const trouble = () => jsonResponse({ error: "internal" }, 503);

  /** Barred, with two questions out, each answered when the test says so. */
  async function twoQuestions() {
    const t = await phone();
    await t.refused();
    const answers = [deferred<Response>(), deferred<Response>()] as const;
    const queue = [...answers];
    t.server.status = () => queue.shift()!.promise;
    const asked = [t.auth.checkAccount(), t.auth.checkAccount()] as const;
    const settle = async (which: 0 | 1, response: Response) => {
      answers[which].resolve(response);
      await asked[which];
    };
    return { ...t, settle };
  }

  it("the first says active and the second fails, in either order: the app opens", async () => {
    for (const firstComes of [true, false]) {
      const t = await twoQuestions();
      if (firstComes) await t.settle(0, active());
      await t.settle(1, trouble());
      if (!firstComes) await t.settle(0, active());
      expect([firstComes, t.view().barred]).toEqual([firstComes, null]);
    }
  });

  it("an older question that fails after the newer answer says nothing (F-T-053-161)", async () => {
    const t = await twoQuestions();
    await t.settle(1, jsonResponse(suspendedUntil(UNTIL)));
    await t.settle(0, trouble());
    expect(t.view().barred).toEqual({ status: suspendedUntil(UNTIL), unanswered: false });
  });

  it("a newer answer wins over an older one, whatever comes first", async () => {
    for (const olderFirst of [true, false]) {
      const t = await twoQuestions();
      if (olderFirst) await t.settle(0, active());
      await t.settle(1, jsonResponse(suspendedUntil(UNTIL)));
      if (!olderFirst) await t.settle(0, active());
      expect([olderFirst, t.view().barred?.status]).toEqual([olderFirst, suspendedUntil(UNTIL)]);
    }
  });

  it("an answer from before the 403 opens nothing, also when the question after it fails", async () => {
    const t = await phone();
    const late = deferred<Response>();
    t.server.status = () => late.promise;
    const first = t.auth.checkAccount();
    t.server.status = trouble;
    await t.refused();
    late.resolve(active());
    await first;
    expect(t.view().barred).toEqual({ status: null, unanswered: true });
  });
});

describe("F-T-053-138: faults that no test saw", () => {
  it("the one screen stands while the first question has no answer yet", async () => {
    const t = await phone();
    const root = mountShimmed(AppRoot as unknown as (p: object) => { type: unknown }, { origins: ORIGINS, store: t.store, fetchImpl: t.fetchImpl });
    root.render();
    t.server.status = () => new Promise<Response>(() => undefined);
    await t.refused();
    expect([t.view().barred!.status, root.render().type]).toEqual([null, SuspendedScreen]);
  });

  it("an answer about a sign-in that is gone bars nothing", async () => {
    const t = await phone();
    const late = deferred<Response>();
    t.server.status = () => late.promise;
    const question = t.auth.checkAccount();
    await t.auth.signOut();
    late.resolve(jsonResponse(suspendedUntil(UNTIL)));
    await question;
    expect([t.view().state.kind, t.view().barred]).toEqual(["signedOut", null]);
  });

  it("a late 403 of an earlier account bars nobody", async () => {
    const t = await phone();
    t.auth.suspended("s".repeat(43));
    expect([t.view().barred, t.scopes.current()!.state, t.asked()]).toEqual([null, "open", 0]);
  });

  it("a question that is never answered ends by itself", async () => {
    const t = await phone();
    await t.refused();
    jest.useFakeTimers();
    t.server.status = () => new Promise<Response>(() => undefined);
    let ended = false;
    void t.auth.checkAccount().then(() => (ended = true));
    await jest.advanceTimersByTimeAsync(10_000);
    expect([ended, t.view().barred!.unanswered]).toEqual([true, true]);
    jest.useRealTimers();
  });

  it("a 403 whose body never ends fails the request after the limit", async () => {
    jest.useFakeTimers();
    const told = jest.fn();
    const endless = { status: 403, ok: false, text: () => new Promise(() => undefined) };
    const api = new ApiClient({ baseUrl: ORIGINS.http, getToken: () => TOKEN, onSuspended: told, fetchImpl: (async () => endless) as unknown as typeof fetch });
    let failed: unknown = null;
    void api.listFriends().catch((error: unknown) => (failed = error));
    await jest.advanceTimersByTimeAsync(9_999);
    expect(failed).toBeNull();
    await jest.advanceTimersByTimeAsync(1);
    expect([failed instanceof ApiError, told.mock.calls.length]).toEqual([true, 0]);
    jest.useRealTimers();
  });
});
