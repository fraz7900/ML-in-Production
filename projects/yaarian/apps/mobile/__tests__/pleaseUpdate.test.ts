/**
 * T-051 H12b: the app says its version with every request, and says "Please update Yaarian" when our server answers 403
 * `client_too_old`. The app's own wiring with the real client, controller and scope; only fetch and storage are fake.
 */
import * as React from "react";
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { AppRoot } from "../App";
import { ApiClient } from "../src/api/client";
import { callRuntimeFor } from "../src/calls/callScope";
import { APP_VERSION } from "../src/config";
import { practiceRuntimeFor } from "../src/practice/practiceScope";
import { RegisterScreen } from "../src/screens/RegisterScreen";
import { SignOutQuestion } from "../src/screens/SignOutQuestion";
import { SuspendedScreen } from "../src/screens/SuspendedScreen";
import { UpdateCover } from "../src/screens/UpdateCover";
import { appOwnerFor } from "../src/session/appOwner";
import { SessionStore } from "../src/session/sessionStore";
import { UpdateNotice } from "../src/session/updateNotice";
import { SignedInApp } from "../src/SignedInApp";
import { Button, Notice } from "../src/ui/kit";
import { PracticeLayer } from "../src/ui/PracticeLayer";
import { Underneath } from "../src/ui/Underneath";
import * as words from "../src/viewmodel/updateTexts";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse, makeRequest, TOKEN } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../src/calls/rollout", () => ({ ...(jest.requireActual("../src/calls/rollout") as object), PRACTICE_SCREENS_ENABLED: true }));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => ({ data: null, loading: true, error: null, errorCode: null, reload: () => undefined, set: () => undefined }),
  messageFor: (jest.requireActual("../src/hooks/loaderStore") as typeof import("../src/hooks/loaderStore")).messageFor,
}));

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const KEY = "yaarian.session";
const TOO_OLD = { error: "client_too_old" };
const CATALOG = "GET /v1/catalog";
const tooOld = () => jsonResponse(TOO_OLD, 403);
const aCatalog = () => jsonResponse({ interests: [], languages: [], introPrompts: [] });

interface Props {
  children?: unknown;
  label?: string;
  text?: string | null;
  title?: string;
  onPress?: () => void;
  onNotNow?: () => void;
  panel?: boolean;
  silenced?: boolean;
  update?: string;
  tooOld?: boolean;
  disabled?: boolean;
}
function elements(node: unknown): { type: unknown; props: Props }[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Props;
  return [{ type: node.type, props }, ...elements(props.children)];
}
const of = (tree: unknown, type: unknown) => elements(tree).filter((element) => element.type === type);

const front: (() => void)[] = [];
let said: jest.SpyInstance;
beforeEach(() => {
  front.length = 0;
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, handler: (state: string) => void) => {
    front.push(() => handler("active"));
    return { remove: () => undefined };
  }) as never);
  jest.replaceProperty(Platform, "OS", "ios");
  said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  said.mockClear();
});
afterEach(() => jest.restoreAllMocks());

type Sent = { line: string; headers: Record<string, string> };
const recording = (reply: () => Response) => {
  const sent: Sent[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    sent.push({ line: `${init.method} ${url.slice(ORIGINS.http.length)}`, headers: init.headers as Record<string, string> });
    return reply();
  }) as unknown as typeof fetch;
  return { sent, fetchImpl };
};

const consent = { friendshipId: FRIENDSHIP, enabled: true };
const registration = { installId: INSTALL_ID, clientVersion: APP_VERSION, handle: "chai_lover", declaredAdult: true, acceptedTermsVersion: "2026-12-01" };
const METHODS: Record<string, (c: ApiClient) => Promise<unknown>> = {
  send: (c) => c.send({ method: "GET", path: "/v1/anything", response: null, headers: { "client-version": "9.9.9" } }),
  register: (c) => c.register(registration),
  renewSession: (c) => c.renewSession(),
  deleteSession: (c) => c.deleteSession(),
  deleteAccount: (c) => c.deleteAccount(),
  getAccountStatus: (c) => c.getAccountStatus(),
  discover: (c) => c.discover({ languages: ["ur"] }),
  getCatalog: (c) => c.getCatalog(),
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

describe("every request says the app's version", () => {
  it("every method of the client is in the table", () => {
    const own = Object.getOwnPropertyNames(ApiClient.prototype).filter((name) => !["constructor", "forSession", "request"].includes(name));
    expect(Object.keys(METHODS).sort()).toEqual(own.sort());
  });

  it.each([
    ["signed in", TOKEN],
    ["signed out", null],
  ])("%s, and no caller can change it", async (_, token) => {
    for (const run of Object.values(METHODS)) {
      const { sent, fetchImpl } = recording(() => jsonResponse({}, 500));
      await run(new ApiClient({ baseUrl: ORIGINS.http, getToken: () => token, fetchImpl })).catch(() => undefined);
      for (const { headers } of sent) {
        const versions = Object.entries(headers).filter(([name]) => name.toLowerCase() === "client-version");
        expect(versions).toEqual([["Client-Version", APP_VERSION]]);
      }
      if (token !== null) expect(sent).toHaveLength(1);
    }
  });
});

describe("403 client_too_old", () => {
  const client = (body: unknown, status = 403, token: string | null = TOKEN) => {
    const told = jest.fn();
    const other = jest.fn();
    const fetchImpl = recording(() => jsonResponse(body, status)).fetchImpl;
    const api = new ApiClient({
      baseUrl: ORIGINS.http,
      getToken: () => token,
      fetchImpl,
      onTooOld: told,
      onSuspended: other,
      onUnauthorized: other,
      onForeignUnauthorized: other,
    });
    return { api, told, other };
  };

  it.each(Object.entries(METHODS))("%s tells the one place and fails as that", async (_, run) => {
    const { api, told, other } = client(TOO_OLD);
    await expect(run(api)).rejects.toMatchObject({ code: "client_too_old", status: 403 });
    expect(told).toHaveBeenCalledTimes(1);
    expect(other).not.toHaveBeenCalled();
  });

  it("is heard without a sign-in too, and by a session's own client", async () => {
    const { api, told } = client(TOO_OLD, 403, null);
    await expect(api.getCatalog()).rejects.toMatchObject({ code: "client_too_old" });
    await expect(api.forSession(TOKEN).listFriends()).rejects.toMatchObject({ code: "client_too_old" });
    expect(told).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["a proxy's page", "<html>Forbidden</html>", 403],
    ["our body with one field more", { ...TOO_OLD, message: "x" }, 403],
    ["the other word", { error: "invitation_required" }, 403],
    ["the word on another status", TOO_OLD, 400],
  ])("%s is not it", async (_, body, status) => {
    const { api, told } = client(body, status);
    await expect(api.listFriends()).rejects.toBeDefined();
    await expect(api.getCatalog()).rejects.toBeDefined();
    expect(told).not.toHaveBeenCalled();
  });

  it("the second word is a known code", async () => {
    await expect(client({ error: "invitation_required" }, 403, null).api.register(registration)).rejects.toMatchObject({
      code: "invitation_required",
      status: 403,
    });
  });
});

/** The running app. While `server.old`, everything is refused. */
async function phone(signedIn = true) {
  const storage = memoryStorage(
    signedIn ? { "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) } : { "yaarian.installId": INSTALL_ID },
  );
  const store = new SessionStore(storage, () => INSTALL_ID);
  const server = { old: false, catalog: (): Response | Promise<Response> => (server.old ? tooOld() : aCatalog()) };
  const sent: string[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice(ORIGINS.http.length);
    sent.push(`${init.method} ${path}`);
    if (path === "/v1/catalog") return server.catalog();
    if (server.old) return tooOld();
    if (path === "/v1/session/renew") return jsonResponse({ expiresAt: "2099-01-01T00:00:00.000Z" });
    return jsonResponse({ items: [] });
  }) as unknown as typeof fetch;
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const root = mountShimmed(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" });
  root.render();
  await flush();
  const app = () => root.render() as unknown as React.ReactElement<Record<string, unknown>>;
  const count = (line: string) => sent.filter((found) => found === line).length;
  const comeBack = async () => {
    front.forEach((handler) => handler());
    await flush();
  };
  const refused = async () => {
    server.old = true;
    const failure = await (signedIn ? owner.api.listFriends() : owner.api.getCatalog()).catch((error: unknown) => error);
    await flush();
    return failure;
  };
  return { ...owner, storage, store, server, sent, app, count, comeBack, refused };
}

/** The signed-in app as the root renders it now. */
function signedInScreen(app: () => React.ReactElement<Record<string, unknown>>) {
  const box = { props: app().props };
  const mount = mountShimmed((given: typeof box) => SignedInApp(given.props as never), box);
  return () => {
    box.props = app().props;
    return mount.render();
  };
}
const coverOf = (tree: unknown) => of(tree, UpdateCover)[0];
const beneath = (tree: unknown) => of(tree, Underneath)[0]!.props.panel;
const texts = (tree: unknown) => of(tree, Notice).map(({ props }) => props.text);

describe("the running app", () => {
  it("keeps the key, erases nothing, asks no renewal, and the box of reports goes on trying", async () => {
    const running = await phone();
    const saved = running.storage.data.get(KEY);
    const renewals = running.count("POST /v1/session/renew");
    const outbox = safetyOutboxFor(running.scopes.current()!)!;
    running.server.old = true;
    const request = { kind: "report", report: { targetAccountId: FRIEND, context: "profile", category: "spam_or_scam" } } as const;
    outbox.failed(request as never, await running.refused());
    await running.refused();
    expect(running.auth.getView().state.kind).toBe("signedIn");
    expect(running.storage.data.get(KEY)).toBe(saved);
    expect(running.storage.log.filter((line) => line.startsWith("delete"))).toEqual([]);
    expect(running.count("POST /v1/session/renew")).toBe(renewals);
    expect(running.update.getState()).toBe("shown");
    await expect(running.scopes.current()!.api.report(request.report as never)).rejects.toMatchObject({ code: "client_too_old" });
    expect(running.count("POST /v1/reports")).toBe(1);
  });

  it("shows the notice over the app, which is silent and out of reach, and says it", async () => {
    const running = await phone();
    const screen = signedInScreen(running.app);
    expect(coverOf(screen())).toBeUndefined();
    await running.refused();
    const tree = screen();
    expect(coverOf(tree)).toBeDefined();
    expect(beneath(tree)).toBe(true);

    const cover = mountShimmed(UpdateCover, { onNotNow: jest.fn() });
    cover.render();
    const shown = cover.render();
    expect(said.mock.calls.map(([text]) => text)).toEqual([`${words.UPDATE_TITLE}. ${words.UPDATE_TEXT}`]);
    expect(texts(shown)).toEqual([words.UPDATE_TEXT]);
    expect(of(shown, Button).map(({ props }) => props.label)).toEqual([words.NOT_NOW]);
  });

  it("the words, word for word", () => {
    expect({ ...words }).toEqual({
      UPDATE_TITLE: "Please update Yaarian",
      UPDATE_TEXT: "This version is too old and no longer works properly. Get the new version the same way you got this one.",
      NOT_NOW: "Not now",
      UPDATE_LINE: "Please update Yaarian.",
    });
  });

  it("'Not now' lifts it, one line stays, and a further refusal does not bring it back", async () => {
    const running = await phone();
    const screen = signedInScreen(running.app);
    await running.refused();
    coverOf(screen())!.props.onNotNow!();
    let tree = screen();
    expect(coverOf(tree)).toBeUndefined();
    expect(beneath(tree)).toBe(false);
    expect(texts(tree)).toContain(words.UPDATE_LINE);
    await running.refused();
    tree = screen();
    expect(coverOf(tree)).toBeUndefined();
    expect(texts(tree)).toContain(words.UPDATE_LINE);
  });

  it("at a return to the app it shows again and asks once; an ordinary answer takes it away", async () => {
    const running = await phone();
    const screen = signedInScreen(running.app);
    await running.refused();
    coverOf(screen())!.props.onNotNow!();
    const asked = running.count(CATALOG);
    await running.comeBack();
    expect(running.count(CATALOG)).toBe(asked + 1);
    expect(coverOf(screen())).toBeDefined();
    running.server.old = false;
    await running.comeBack();
    expect(running.count(CATALOG)).toBe(asked + 2);
    const tree = screen();
    expect(coverOf(tree)).toBeUndefined();
    expect(texts(tree)).not.toContain(words.UPDATE_LINE);
    await running.comeBack();
    expect(running.count(CATALOG)).toBe(asked + 2);
  });

  it.each([
    ["a call", (calls: object) => jest.spyOn(calls as { snapshot: () => unknown }, "snapshot").mockReturnValue({ phase: "ringing", overlay: true })],
  ])("waits for the end of %s", async (_, start) => {
    const running = await phone();
    const scope = running.scopes.current()!;
    const controller = callRuntimeFor(scope, { selfId: ME, environment: "test" })!.controller;
    const screen = signedInScreen(running.app);
    await running.refused();
    const call = start(controller);
    let tree = screen();
    expect(coverOf(tree)).toBeUndefined();
    expect(beneath(tree)).toBe(false);
    call.mockRestore();
    tree = screen();
    expect(coverOf(tree)).toBeDefined();
  });

  it.each([
    ["a practice screen", "asking"],
    ["a practice call that connects", "answering"],
  ])("waits for the end of %s", async (_, which) => {
    const running = await phone();
    const scope = running.scopes.current()!;
    const calls = callRuntimeFor(scope, { selfId: ME, environment: "test" });
    const practice = practiceRuntimeFor(scope, { selfId: ME, calls })!;
    const screen = signedInScreen(running.app);
    await running.refused();
    const busy =
      which === "asking"
        ? jest.spyOn(practice, "snapshot").mockReturnValue({ ...practice.snapshot(), phase: "waiting" } as never)
        : jest.spyOn(practice.answer, "snapshot").mockReturnValue({ ...practice.answer.snapshot(), connecting: true } as never);
    expect(coverOf(screen())).toBeUndefined();
    busy.mockRestore();
    expect(coverOf(screen())).toBeDefined();
  });

  it("silences the practice card beneath it", async () => {
    const running = await phone();
    const scope = running.scopes.current()!;
    const practice = practiceRuntimeFor(scope, { selfId: ME, calls: callRuntimeFor(scope, { selfId: ME, environment: "test" }) })!;
    const hidden = (silenced: boolean) => {
      const tree = mountShimmed(PracticeLayer, { practice, calls: null, silenced }).render() as React.ReactElement<Record<string, unknown>>;
      return [tree.props.accessibilityElementsHidden, tree.props.importantForAccessibility];
    };
    expect(hidden(false)).toEqual([false, "auto"]);
    expect(hidden(true)).toEqual([true, "no-hide-descendants"]);
  });

  it("the question about signing out, which the person opened, stays on top", async () => {
    const running = await phone();
    const screen = signedInScreen(running.app);
    await running.refused();
    coverOf(screen())!.props.onNotNow!();
    (running.app().props.onSignOut as () => void)();
    await running.comeBack();
    const tree = screen();
    expect(elements(tree).some(({ type }) => type === SignOutQuestion)).toBe(true);
    expect((running.app().props.cover as React.ReactElement).type).toBe(SignOutQuestion);
    expect(coverOf(tree)).toBeUndefined();
  });

  it("the suspended screen stands before it", async () => {
    const running = await phone();
    await running.refused();
    running.auth.suspended(running.auth.token()!);
    await flush();
    expect(running.app().type).toBe(SuspendedScreen);
  });
});

describe("signed out", () => {
  it("the registration screen says the same words above the form, and 'Continue' may be tried", async () => {
    const running = await phone(false);
    expect(running.app().type).toBe(RegisterScreen);
    expect(running.app().props.tooOld).toBe(false);
    await running.refused();
    expect(running.app().props.tooOld).toBe(true);
    const screen = mountShimmed(RegisterScreen, { busy: false, error: null, tooOld: true, onSubmit: async () => null });
    screen.render();
    const tree = screen.render();
    const all = texts(tree);
    expect(all.indexOf(words.UPDATE_TITLE)).toBe(0);
    expect(all.indexOf(words.UPDATE_TEXT)).toBe(1);
    expect(said.mock.calls.map(([text]) => text)).toContain(`${words.UPDATE_TITLE}. ${words.UPDATE_TEXT}`);
    expect(of(tree, Button).map(({ props }) => props.label)).toContain("Continue");
  });

  it("a refused registration says it at the button too", async () => {
    const running = await phone(false);
    running.server.old = true;
    await running.auth.register({ handle: "chai_lover", declaredAdult: true, acceptedTerms: true });
    expect(running.auth.getView().error).toBe(words.UPDATE_LINE);
    expect(running.update.getState()).toBe("shown");
  });

  it("an ordinary answer at a return takes it away", async () => {
    const running = await phone(false);
    await running.refused();
    running.server.old = false;
    await running.comeBack();
    expect(running.app().props.tooOld).toBe(false);
  });
});

describe("the notice itself", () => {
  it("asks nothing while nothing was refused", () => {
    const ask = jest.fn(async () => undefined);
    const notice = new UpdateNotice(ask);
    notice.front();
    expect(ask).not.toHaveBeenCalled();
    expect(notice.getState()).toBe("none");
  });

  it("stays where the question gets no answer", async () => {
    const notice = new UpdateNotice(async () => Promise.reject(new Error("offline")));
    notice.refused();
    notice.front();
    await flush();
    expect(notice.getState()).toBe("shown");
  });

  it("an older ordinary answer does not take away a newer refusal", async () => {
    const answer = deferred<void>();
    const notice = new UpdateNotice(() => answer.promise);
    notice.refused();
    notice.front();
    notice.refused();
    answer.resolve();
    await flush();
    expect(notice.getState()).toBe("shown");
  });

  it("tells its listeners of a change only, and 'Not now' means nothing without a notice", () => {
    const notice = new UpdateNotice(async () => undefined);
    const heard = jest.fn();
    const stop = notice.subscribe(heard);
    notice.notNow();
    expect(heard).not.toHaveBeenCalled();
    notice.refused();
    notice.refused();
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    notice.notNow();
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
