/** T-048 S5a: signing out is a decision. The two-step questions, what closes them, their words, D-351 and the year. */
import * as React from "react";
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { AppRoot } from "../App";
import { callRuntimeFor } from "../src/calls/callScope";
import { ConfirmScreen, type ConfirmScreenProps } from "../src/screens/ConfirmScreen";
import { RegisterScreen } from "../src/screens/RegisterScreen";
import { SignOutQuestion, type SignOutQuestionProps } from "../src/screens/SignOutQuestion";
import { SuspendedScreen } from "../src/screens/SuspendedScreen";
import { appOwnerFor } from "../src/session/appOwner";
import { SessionStore } from "../src/session/sessionStore";
import { SignedInApp } from "../src/SignedInApp";
import { Button, Notice, Screen } from "../src/ui/kit";
import { Underneath } from "../src/ui/Underneath";
import { CALL_TAP_GUARD_MS } from "../src/ui/useCallArrival";
import * as words from "../src/viewmodel/accountTexts";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
const socket: { onStatus: (status: string) => void } = { onStatus: () => undefined };
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: { onStatus: (status: string) => void }) => ((socket.onStatus = options.onStatus), () => undefined),
}));
/** What every load of the app has given; null while it is still loading. */
const mockLoaded: { data: unknown } = { data: null };
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => ({ data: mockLoaded.data, loading: mockLoaded.data === null, error: null, errorCode: null, reload: () => undefined, set: () => undefined }),
  messageFor: () => "failed",
}));

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const KEY = "yaarian.session";
const DELETE = "DELETE /v1/session";
const RENEW = "POST /v1/session/renew";
const DAY = 24 * 60 * 60 * 1000;

interface Props { children?: unknown; label?: string; text?: string | null; title?: string; live?: boolean; onPress?: () => void }
function elements(node: unknown): { type: unknown; props: Props }[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Props;
  return [{ type: node.type, props }, ...elements(props.children)];
}

let said: jest.SpyInstance;
beforeEach(() => {
  jest.spyOn(AppState, "addEventListener").mockImplementation(() => ({ remove: () => undefined }) as never);
  jest.replaceProperty(Platform, "OS", "ios");
  said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  said.mockClear();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("the words are those of the design, word for word", () => {
  expect({ ...words }).toEqual({
    REGISTER_ADVICE:
      "Only this phone can open your account. If you sign out, delete the app or lose the phone, you may not get back in, and we can't help you with that yet.",
    SIGN_OUT_TITLE: "Sign out for good?",
    SIGN_OUT_TEXT:
      "You can't get back into this account. Most people will no longer see your profile. Your friends, and people with an open friend request, still can. Friends can write to you, but you won't get it. Signing out doesn't delete your account. If you only want a break, just close the app, don't delete it.",
    STAY_SIGNED_IN: "Stay signed in",
    SIGN_OUT_FOR_GOOD: "Sign out for good",
    STORAGE_READ_TEXT:
      "This phone can't open your account right now. Unlock or restart the phone and try again first. If you go on, you lose the account with its friends and chats.",
    TRY_AGAIN: "Try again",
    MAKE_NEW_ACCOUNT: "Make a new account",
    GIVE_UP: "Give up this account",
    EXISTING_ACCOUNT_TITLE: "Close your old account?",
    EXISTING_ACCOUNT_TEXT:
      "This phone already has an account. If you make a new one, the old account is closed for good, with its friends and chats. This can't be undone.",
    GO_BACK: "Go back",
    CLOSE_AND_MAKE: "Close it and make a new one",
    HANDLE_TAKEN_TEXT: "That handle is taken. Please choose another one.",
    TOO_MANY_TEXT: "Too many new accounts or tries on this phone. Wait a few minutes. If that doesn't help, it can take up to 30 days.",
    BARRED_PHONE_TEXT: "You can't make a new account on this phone.",
    SESSION_ENDED_TEXT: "This phone can no longer open your account, and there is no way back into it yet. You may be able to make a new account.",
    STORAGE_SAVING_TEXT: "Saving your account on this phone…",
    STORAGE_SAVE_TEXT: "You're in, but this phone couldn't save your account. If you close the app, you may lose it for good.",
    STORAGE_CLEAR_TEXT: "You're signed out, but this phone couldn't forget your account. It may open again next time.",
    SIGN_OUT_UNCONFIRMED_TEXT: "You're signed out on this phone, but our server didn't confirm it. If others could see your profile, friends still can, and others may find it for up to a year.",
  });
});

it("the registration says that only this phone can open the account", () => {
  const screen = mountShimmed(RegisterScreen, { busy: false, error: null, onSubmit: async () => null }).render();
  expect(elements(screen).filter(({ type }) => type === Notice).map(({ props }) => props.text)).toContain(words.REGISTER_ADVICE);
});

describe("a question that cannot be undone", () => {
  function question() {
    const clock = { ms: 1_000_000 };
    const props: ConfirmScreenProps = {
      title: "Really?",
      text: "It is gone then.",
      keepLabel: "Keep it",
      onKeep: jest.fn(),
      goLabel: "Delete it",
      onGo: jest.fn(),
      now: () => clock.ms,
    };
    const mount = mountShimmed(ConfirmScreen, props);
    const tree = () => elements(mount.render());
    const buttons = () => tree().filter(({ type }) => type === Button).map(({ props: found }) => found.label);
    const press = (label: string) => tree().find(({ type, props: found }) => type === Button && found.label === label)!.props.onPress!();
    const notice = () => tree().find(({ type }) => type === Notice)!.props;
    return { clock, props, tree, buttons, press, notice };
  }

  it("has a title, and the button that keeps comes first", () => {
    const t = question();
    expect(t.tree()[0]).toMatchObject({ type: Screen, props: { title: "Really?" } });
    expect(t.buttons()).toEqual(["Keep it", "Delete it"]);
  });

  it("is heard: on Android the words come into a live line that was there, on iOS they are said once", () => {
    const t = question();
    expect(t.notice()).toMatchObject({ live: true, text: null });
    expect(t.notice()).toMatchObject({ live: true, text: "It is gone then." });
    t.tree();
    expect(said.mock.calls.map(([text]) => text)).toEqual(["It is gone then."]);
  });

  it("the button that cannot be undone takes no tap for half a second; the other takes one at once", () => {
    const t = question();
    t.tree();
    t.press("Keep it");
    expect(t.props.onKeep).toHaveBeenCalledTimes(1);
    t.clock.ms += CALL_TAP_GUARD_MS - 1;
    t.press("Delete it");
    expect(t.props.onGo).not.toHaveBeenCalled();
    t.clock.ms += 1;
    t.press("Delete it");
    expect(t.props.onGo).toHaveBeenCalledTimes(1);
  });

  it("the phone's time set back leaves nothing dead: the guard counts elapsed time, which goes on", () => {
    const t = question();
    t.tree();
    jest.spyOn(Date, "now").mockReturnValue(0);
    t.clock.ms += CALL_TAP_GUARD_MS;
    t.press("Delete it");
    expect(t.props.onGo).toHaveBeenCalledTimes(1);
  });
});

describe("a call that comes in", () => {
  /** A call controller's part that the question reads. */
  function calls() {
    let shown: { phase: string; overlay: boolean; gen: number } = { phase: "idle", overlay: false, gen: 0 };
    const listeners = new Set<() => void>();
    return {
      controller: { snapshot: () => shown, subscribe: (listener: () => void) => (listeners.add(listener), () => listeners.delete(listener)) },
      becomes: (next: typeof shown) => {
        shown = next;
        for (const listener of listeners) listener();
      },
      listeners,
    };
  }
  const ask = (controller: unknown) => {
    const onStay = jest.fn();
    const props = { calls: controller, onStay, onSignOut: jest.fn() } as unknown as SignOutQuestionProps;
    const mount = mountShimmed(SignOutQuestion, props);
    mount.render();
    return { onStay, mount };
  };

  it("closes the question, so that the call is seen and can be taken", () => {
    const t = calls();
    const { onStay } = ask(t.controller);
    t.becomes({ phase: "idle", overlay: false, gen: 0 });
    expect(onStay).not.toHaveBeenCalled();
    t.becomes({ phase: "ringing", overlay: true, gen: 1 });
    expect(onStay).toHaveBeenCalledTimes(1);
  });

  it("a call that was on the screen already closes it at once (F-T-048-381); it is no longer listened to when it is gone", () => {
    const t = calls();
    t.becomes({ phase: "ringing", overlay: true, gen: 1 });
    const { onStay, mount } = ask(t.controller);
    expect(onStay).toHaveBeenCalledTimes(1);
    mount.unmount();
    expect(t.listeners.size).toBe(0);
  });

  it("a call that was there, then gone, closes nothing; a new one closes (F-T-048-382)", () => {
    const t = calls();
    t.becomes({ phase: "active", overlay: true, gen: 1 });
    const { onStay } = ask(t.controller);
    onStay.mockClear();
    t.becomes({ phase: "idle", overlay: false, gen: 1 });
    expect(onStay).not.toHaveBeenCalled();
    t.becomes({ phase: "ringing", overlay: true, gen: 2 });
    expect(onStay).toHaveBeenCalledTimes(1);
  });

  it("asks with the sign-out's words", () => {
    const element = mountShimmed(SignOutQuestion, { calls: null, onStay: jest.fn(), onSignOut: jest.fn() } as SignOutQuestionProps).render();
    expect(element.type).toBe(ConfirmScreen);
    expect(element.props).toMatchObject({ title: words.SIGN_OUT_TITLE, text: words.SIGN_OUT_TEXT, keepLabel: words.STAY_SIGNED_IN, goLabel: words.SIGN_OUT_FOR_GOOD });
  });
});

interface Root {
  type: unknown;
  props: {
    children?: unknown;
    cover?: React.ReactElement<SignOutQuestionProps> | null;
    onSignOut?: () => void;
    onRefused?: () => Promise<boolean>;
    keepLabel?: string;
    onKeep?: () => void;
    goLabel?: string;
    onGo?: () => void;
    text?: string;
  };
}

/** The running app with a stored sign-in; `status` is what the server says to everything but a sign-out. */
async function phone(options: { broken?: boolean } = {}) {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) });
  const read = storage.getItem;
  const fail = { read: options.broken === true };
  storage.getItem = async (key: string) => {
    if (fail.read) throw new Error("locked");
    return read(key);
  };
  const store = new SessionStore(storage, () => INSTALL_ID);
  const server = { revoked: false, barred: false, lifted: false, renewal: null as null | (() => Response | Promise<Response>) };
  const sent: string[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice(ORIGINS.http.length);
    sent.push(`${init.method} ${path}`);
    if (server.revoked) return jsonResponse({ error: "unauthorized" }, 401);
    if (path === "/v1/session/renew" && server.renewal !== null) return server.renewal();
    if (path === "/v1/session/renew") return jsonResponse({ expiresAt: new Date(Date.now() + 365 * DAY).toISOString() });
    if (path === "/v1/session") return new Response(null, { status: 204 });
    if (path === "/v1/account/status") return jsonResponse(server.lifted ? { status: "active" } : { status: "suspended", until: null, reason: "spam" });
    return server.barred ? jsonResponse({ error: "suspended" }, 403) : jsonResponse({ items: [] });
  }) as unknown as typeof fetch;
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const root = mountShimmed(AppRoot as unknown as (p: object) => Root, { origins: ORIGINS, store, fetchImpl });
  root.render();
  owner.screenShown();
  await flush();
  const show = () => root.render();
  const count = (line: string) => sent.filter((entry) => entry === line).length;
  const button = (label: string): (() => void) => elements(show()).find(({ type, props }) => type === Button && props.label === label)!.props.onPress!;
  return { ...owner, storage, server, sent, fail, show, count, button };
}

describe("signing out in the app", () => {
  it("the button on a screen only asks; nothing is sent and the sign-in stays", async () => {
    const t = await phone();
    expect(t.show()).toMatchObject({ type: SignedInApp, props: { cover: null } });
    t.show().props.onSignOut!();
    await flush();
    expect(t.show().props.cover!.type).toBe(SignOutQuestion);
    expect([t.count(DELETE), t.storage.data.has(KEY), t.auth.getView().state.kind]).toEqual([0, true, "signedIn"]);
  });

  it("`Stay signed in` closes the question", async () => {
    const t = await phone();
    t.show().props.onSignOut!();
    t.show().props.cover!.props.onStay();
    await flush();
    expect([t.show().props.cover, t.count(DELETE), t.storage.data.has(KEY)]).toEqual([null, 0, true]);
  });

  it("the second tap signs out", async () => {
    const t = await phone();
    t.show().props.onSignOut!();
    t.show().props.cover!.props.onSignOut();
    await t.auth.settled();
    await flush();
    expect([t.count(DELETE), t.storage.data.has(KEY), t.auth.getView().state.kind]).toEqual([1, false, "signedOut"]);
  });

  it("the question asks the session's call controller about calls", async () => {
    const t = await phone();
    t.show().props.onSignOut!();
    const runtime = callRuntimeFor(t.scopes.current()!, { selfId: sessionOf("A").accountId, environment: null });
    expect(t.show().props.cover!.props.calls).toBe(runtime!.controller);
  });

  it("a button that was tapped before, or a second tap, signs nobody out", async () => {
    const t = await phone();
    t.show().props.onSignOut!();
    const late = t.show().props.cover!.props.onSignOut;
    t.show().props.cover!.props.onStay();
    late();
    await flush();
    expect([t.count(DELETE), t.storage.data.has(KEY)]).toEqual([0, true]);
  });

  it("our 401 closes the question, and a late tap does nothing", async () => {
    const t = await phone();
    t.show().props.onSignOut!();
    const late = t.show().props.cover!.props.onSignOut;
    await t.auth.sessionRejected(sessionOf("A").sessionToken);
    late();
    await flush();
    expect([t.show().type, t.count(DELETE), t.auth.getView().error]).toEqual([RegisterScreen, 0, words.SESSION_ENDED_TEXT]);
  });

  it("a suspension closes it for good, and a late tap does nothing", async () => {
    const t = await phone();
    t.show().props.onSignOut!();
    const late = t.show().props.cover!.props.onSignOut;
    t.auth.suspended(sessionOf("A").sessionToken);
    await flush();
    expect(t.show().type).toBe(SuspendedScreen);
    late();
    await flush();
    expect([t.count(DELETE), t.storage.data.has(KEY)]).toEqual([0, true]);
    t.server.lifted = true;
    await t.auth.checkAccount();
    expect(t.show()).toMatchObject({ type: SignedInApp, props: { cover: null } });
  });

  it("the suspended screen signs out after its own two steps, without this question", async () => {
    const t = await phone();
    t.auth.suspended(sessionOf("A").sessionToken);
    await flush();
    const screen = t.show() as unknown as { type: unknown; props: { onSignOut: () => void } };
    expect(screen.type).toBe(SuspendedScreen);
    screen.props.onSignOut();
    await t.auth.settled();
    await flush();
    expect(t.auth.getView().state.kind).toBe("signedOut");
  });
});

describe("a saved account that cannot be read", () => {
  it("is given up in two steps only", async () => {
    const t = await phone({ broken: true });
    expect(t.show().type).toBe(Screen);
    expect(elements(t.show()).filter(({ type }) => type === Notice).map(({ props }) => props.text)).toContain(words.STORAGE_READ_TEXT);
    t.button(words.MAKE_NEW_ACCOUNT)();
    await flush();
    expect(t.show()).toMatchObject({
      type: ConfirmScreen,
      props: { text: words.STORAGE_READ_TEXT, keepLabel: words.TRY_AGAIN, goLabel: words.GIVE_UP },
    });
    expect([t.auth.getView().state.kind, t.storage.data.has(KEY)]).toEqual(["storageError", true]);
    t.show().props.onGo!();
    await t.auth.settled();
    await flush();
    expect([t.auth.getView().state.kind, t.storage.data.has(KEY)]).toEqual(["signedOut", false]);
  });

  it("`Try again` in the question reads again, and a late `Give up` does nothing", async () => {
    const t = await phone({ broken: true });
    t.button(words.MAKE_NEW_ACCOUNT)();
    const question = t.show().props;
    t.fail.read = false;
    question.onKeep!();
    await flush();
    question.onGo!();
    await flush();
    expect([t.auth.getView().state.kind, t.storage.data.has(KEY), t.show().type]).toEqual(["signedIn", true, SignedInApp]);
  });

  it("an account that is read again meanwhile closes the question", async () => {
    const t = await phone({ broken: true });
    t.button(words.MAKE_NEW_ACCOUNT)();
    t.fail.read = false;
    await t.retryLoad();
    await flush();
    expect(t.show()).toMatchObject({ type: SignedInApp, props: { cover: null } });
    t.fail.read = true;
  });
});

describe("what lies under the question", () => {
  const drawn = (cover: React.ReactElement | null) => {
    const api = { forSession: () => api } as never;
    const tree = elements(mountShimmed(SignedInApp, { api, session: sessionOf("A"), wsOrigin: ORIGINS.ws, onSignOut: () => undefined, cover }).render());
    return { under: tree.find(({ type }) => type === Underneath), tree };
  };

  it("is hidden while the question is there, and not otherwise", () => {
    expect(drawn(null).under!.props).toMatchObject({ panel: false });
    const cover = React.createElement(Notice, { text: "the question" });
    const open = drawn(cover);
    expect(open.under!.props).toMatchObject({ panel: true });
    expect(open.tree.filter(({ props }) => props.text === "the question")).toHaveLength(1);
  });

  it("also on the tabs, once the app has loaded", () => {
    mockLoaded.data = { items: [] };
    try {
      const open = drawn(React.createElement(Notice, { text: "the question" }));
      expect(open.tree.filter(({ props }) => props.label === "Requests")).toHaveLength(1);
      expect(open.under!.props).toMatchObject({ panel: true });
      expect(open.tree.filter(({ props }) => props.text === "the question")).toHaveLength(1);
    } finally {
      mockLoaded.data = null;
    }
  });
});

describe("D-351: an event connection that fails three times asks for one renewal", () => {
  const mounted = () => {
    const onRefused = jest.fn();
    const api = { forSession: () => api } as never;
    mountShimmed(SignedInApp, { api, session: sessionOf("A"), wsOrigin: ORIGINS.ws, onSignOut: () => undefined, onRefused }).render();
    const run = (...statuses: string[]) => statuses.forEach((status) => socket.onStatus(status));
    const fail = (times: number) => Array.from({ length: times }, () => run("connecting", "closed"));
    return { onRefused, run, fail };
  };

  it("after the third, not before, and not on every further one", () => {
    const t = mounted();
    t.fail(2);
    expect(t.onRefused).not.toHaveBeenCalled();
    t.fail(1);
    expect(t.onRefused).toHaveBeenCalledTimes(1);
    t.fail(5);
    expect(t.onRefused).toHaveBeenCalledTimes(1);
  });

  it("counts anew after a connection, and the end of a connection is no failure", () => {
    const t = mounted();
    t.fail(2);
    t.run("connecting", "open", "closed");
    t.fail(2);
    expect(t.onRefused).not.toHaveBeenCalled();
    t.fail(1);
    expect(t.onRefused).toHaveBeenCalledTimes(1);
  });

  it("asks once more after three further failures when the renewal got no answer", async () => {
    const t = mounted();
    t.onRefused.mockResolvedValue(false);
    t.fail(3);
    t.fail(2); // while the renewal is still out
    await flush();
    t.fail(2);
    expect(t.onRefused).toHaveBeenCalledTimes(1);
    t.fail(1);
    expect(t.onRefused).toHaveBeenCalledTimes(2);
  });

  it("asks no more when the renewal was answered", async () => {
    const t = mounted();
    t.onRefused.mockResolvedValue(true);
    t.fail(3);
    await flush();
    t.fail(6);
    expect(t.onRefused).toHaveBeenCalledTimes(1);
  });

  it.each<[string, boolean, () => Response]>([
    ["a success", true, () => jsonResponse({ expiresAt: new Date(Date.now() + 365 * DAY).toISOString() })],
    ["our 401", true, () => jsonResponse({ error: "unauthorized" }, 401)],
    ["a server error", false, () => new Response(null, { status: 503 })],
    ["a 401 that is not ours", false, () => new Response("<html/>", { status: 401 })],
  ])("tells whether the renewal was answered: %s", async (_name, answered, reply) => {
    const t = await phone();
    t.server.renewal = reply;
    await expect(t.show().props.onRefused!()).resolves.toBe(answered);
  });

  it("while a renewal is out one more follows it, never two at once, and a success keeps the hour", async () => {
    const t = await phone();
    const reply = deferred<Response>();
    t.server.renewal = () => reply.promise;
    const first = t.show().props.onRefused!();
    const second = t.show().props.onRefused!();
    expect(t.count(RENEW)).toBe(2);
    reply.resolve(new Response(null, { status: 503 }));
    await expect(Promise.all([first, second])).resolves.toEqual([false, false]);
    expect(t.count(RENEW)).toBe(3); // the second call's own, sent after the first had ended (F-T-048-441)

    const late = deferred<Response>();
    t.server.renewal = () => late.promise;
    const third = t.show().props.onRefused!();
    late.resolve(jsonResponse({ expiresAt: new Date(Date.now() + 5 * DAY).toISOString() }));
    await expect(third).resolves.toBe(true);
    await flush();
    t.auth.onForeground(); // due, but the hour applies after a success
    await flush();
    expect(t.count(RENEW)).toBe(4);
  });

  it("renews also within the hour, and our 401 ends the sign-in", async () => {
    const t = await phone();
    t.server.lifted = true; // an account in good standing: the check also asks for the status (F-T-053-352)
    expect(t.count(RENEW)).toBe(1); // the start's
    t.show().props.onRefused!();
    await flush();
    expect(t.count(RENEW)).toBe(2);
    t.server.revoked = true;
    t.show().props.onRefused!();
    await flush();
    expect([t.auth.getView().state.kind, t.auth.getView().error, t.storage.data.has(KEY)]).toEqual(["signedOut", words.SESSION_ENDED_TEXT, false]);
  });

  it("an earlier account's socket asks nothing", async () => {
    const t = await phone();
    t.auth.renewNow("s".repeat(43));
    await flush();
    expect(t.count(RENEW)).toBe(1);
  });
});

describe("a sign-in lasts a year", () => {
  it.each([
    [364 * DAY, 0],
    [364 * DAY - 1, 1],
    [366 * DAY, 0],
    [366 * DAY + 1, 1],
    [30 * DAY, 1],
  ])("with %d ms left the app renews %d time(s) more", async (left, more) => {
    jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
    const t = await phone();
    jest.advanceTimersByTime(2 * 60 * 60 * 1000); // past the hour of the start's renewal
    const { session } = t.auth.getView().state as { session: { expiresAt: string } };
    jest.setSystemTime(Date.parse(session.expiresAt) - left);
    const before = t.count(RENEW);
    t.auth.onForeground();
    await flush();
    expect(t.count(RENEW) - before).toBe(more);
  });
});
