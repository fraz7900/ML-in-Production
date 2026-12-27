/** T-052 E9b: "Delete your account?", its three entrances, and what closes it. */
import * as React from "react";
import { AccessibilityInfo, AppState, BackHandler, Platform } from "react-native";

import { AppRoot } from "../App";
import { callRuntimeFor } from "../src/calls/callScope";
import { DeleteScreen, type DeleteScreenProps } from "../src/screens/DeleteScreen";
import { CallOverlay } from "../src/ui/CallOverlay";
import { SaidError } from "../src/ui/SaidError";
import { SettingsHome } from "../src/screens/NotYet";
import { RegisterScreen } from "../src/screens/RegisterScreen";
import { SignOutQuestion } from "../src/screens/SignOutQuestion";
import { SuspendedScreen } from "../src/screens/SuspendedScreen";
import { appOwnerFor } from "../src/session/appOwner";
import { SessionStore } from "../src/session/sessionStore";
import { Button, Notice, Screen } from "../src/ui/kit";
import { CALL_TAP_GUARD_MS } from "../src/ui/useCallArrival";
import * as words from "../src/viewmodel/deletionTexts";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { renewAnyway } from "../test-support/renew";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => ({ data: null, loading: true, error: null, errorCode: null, reload: () => undefined, set: () => undefined }),
  messageFor: () => "failed",
}));

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const DELETE = "DELETE /v1/account";
const ERASE_BY = "2027-01-24T12:00:00.000Z";

interface Props {
  children?: unknown;
  label?: string;
  text?: string | null;
  title?: string;
  live?: boolean;
  disabled?: boolean;
  busy?: boolean;
  onPress?: () => void;
}
function elements(node: unknown): { type: unknown; props: Props }[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Props;
  return [{ type: node.type, props }, ...elements(props.children)];
}
const buttons = (tree: unknown) => elements(tree).filter(({ type }) => type === Button).map(({ props }) => props);
const texts = (tree: unknown) => elements(tree).filter(({ type, props }) => type === Notice && props.text !== null).map(({ props }) => props.text);

let said: jest.SpyInstance;
let back: (() => boolean)[] = [];
beforeEach(() => {
  back = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation(() => ({ remove: () => undefined }) as never);
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_: string, handler: () => boolean) => {
    back.push(handler);
    return { remove: () => void (back = back.filter((item) => item !== handler)) };
  }) as never);
  jest.replaceProperty(Platform, "OS", "ios");
  said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  said.mockClear();
});
afterEach(() => jest.restoreAllMocks());

/** A call controller's part that the screen reads. */
function fakeCalls(up = false) {
  let shown = { phase: up ? "ringing" : "idle", overlay: up, gen: up ? 1 : 0 };
  const listeners = new Set<() => void>();
  return {
    listeners,
    controller: { snapshot: () => shown, subscribe: (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener)) },
    ring: () => {
      shown = { phase: "ringing", overlay: true, gen: shown.gen + 1 };
      for (const listener of listeners) listener();
    },
  };
}

function screen(options: Partial<DeleteScreenProps> = {}) {
  const clock = { ms: 1_000_000 };
  const props = { calls: null, deletion: null, onKeep: jest.fn(), onDelete: jest.fn(), now: () => clock.ms, ...options } as DeleteScreenProps;
  const mount = mountShimmed(DeleteScreen, props);
  const tree = () => mount.render();
  tree();
  const press = (label: string) => buttons(tree()).find((found) => found.label === label)!.onPress!();
  return { clock, props, mount, tree, press };
}

describe("the screen", () => {
  it("has the title, each sentence as an element of its own, and what keeps the account first", () => {
    const t = screen();
    expect(t.tree()).toMatchObject({ type: Screen, props: { title: words.DELETE_TITLE } });
    expect(texts(t.tree())).toEqual([...words.DELETE_SENTENCES]);
    expect(buttons(t.tree()).map(({ label }) => label)).toEqual([words.KEEP_ACCOUNT, words.DELETE_FOR_GOOD]);
  });

  it("is heard: said once on iOS, and on Android the words come into live lines that were there", () => {
    const mount = mountShimmed(DeleteScreen, { calls: null, deletion: null, onKeep: jest.fn(), onDelete: jest.fn() } as DeleteScreenProps);
    const lines = (tree: unknown) => elements(tree).filter(({ type, props }) => type === Notice && props.live === true).map(({ props }) => props.text);
    expect(lines(mount.render()).filter((text) => text !== null)).toEqual([]);
    expect(lines(mount.render())).toEqual(expect.arrayContaining([...words.DELETE_SENTENCES]));
    mount.render();
    expect(said.mock.calls.map(([text]) => text)).toEqual([words.DELETE_SENTENCES.join("\n")]);
  });

  it("`Delete for good` takes no tap for half a second; `Keep my account` takes one at once", () => {
    const t = screen();
    t.press(words.KEEP_ACCOUNT);
    expect(t.props.onKeep).toHaveBeenCalledTimes(1);
    t.clock.ms += CALL_TAP_GUARD_MS - 1;
    t.press(words.DELETE_FOR_GOOD);
    expect(t.props.onDelete).not.toHaveBeenCalled();
    t.clock.ms += 1;
    t.press(words.DELETE_FOR_GOOD);
    expect(t.props.onDelete).toHaveBeenCalledTimes(1);
  });

  it("the phone's time set back leaves nothing dead: the guard counts elapsed time, which goes on", () => {
    const t = screen();
    jest.spyOn(Date, "now").mockReturnValue(0);
    t.clock.ms += CALL_TAP_GUARD_MS;
    t.press(words.DELETE_FOR_GOOD);
    expect(t.props.onDelete).toHaveBeenCalledTimes(1);
  });

  it("the back button keeps the account", () => {
    const t = screen();
    expect(back.map((handler) => handler())).toEqual([true]);
    expect([t.props.onKeep, t.props.onDelete].map((fn) => (fn as jest.Mock).mock.calls.length)).toEqual([1, 0]);
    t.mount.unmount();
    expect(back).toEqual([]);
  });

  it("while it waits it says so, takes no tap, and the back button does nothing", () => {
    const t = screen({ deletion: "sending" });
    expect(texts(t.tree())).toContain(words.DELETING_TEXT);
    expect(buttons(t.tree()).map(({ label, disabled, busy }) => [label, disabled, busy === true])).toEqual([
      [words.KEEP_ACCOUNT, true, false],
      [words.DELETE_FOR_GOOD, true, true],
    ]);
    expect(back.map((handler) => handler())).toEqual([true]);
    expect(t.props.onKeep).not.toHaveBeenCalled();
  });

  it("after no answer it says that nobody knows, and both buttons work", () => {
    const t = screen({ deletion: "unknown" });
    expect(texts(t.tree())).toContain(words.DELETE_UNKNOWN_TEXT);
    expect(buttons(t.tree()).map(({ disabled }) => disabled === true)).toEqual([false, false]);
    expect(said.mock.calls.map(([text]) => text)).toContain(words.DELETE_UNKNOWN_TEXT);
  });

  it("a call that comes in, or was there already, closes it, keeping what was said", () => {
    const calls = fakeCalls();
    const onCall = jest.fn();
    const t = screen({ calls: calls.controller as never, onCall });
    expect(onCall).not.toHaveBeenCalled();
    calls.ring();
    expect([onCall.mock.calls.length, (t.props.onKeep as jest.Mock).mock.calls.length]).toEqual([1, 0]);
    t.mount.unmount();
    expect(calls.listeners.size).toBe(0);

    const early = jest.fn();
    screen({ calls: fakeCalls(true).controller as never, onCall: early });
    expect(early).toHaveBeenCalledTimes(1);
  });

  it("while it waits a call closes nothing", () => {
    const calls = fakeCalls();
    const onCall = jest.fn();
    screen({ calls: calls.controller as never, onCall, deletion: "sending" });
    calls.ring();
    expect(onCall).not.toHaveBeenCalled();
  });
});

interface Root {
  type: unknown;
  props: Props & {
    cover?: React.ReactElement<Record<string, () => void> & { deletion?: unknown }> | null;
    onSignOut?: () => void;
    onDelete?: () => void;
    onKeep?: () => void;
    onCall?: () => void;
    deletion?: unknown;
    callsOut?: boolean;
    notice?: string | null;
    noticeTone?: string;
  };
}

/** The running app with a stored sign-in; `remove` answers the deletion. */
async function phone() {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(sessionOf("A")) });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const server = { remove: (() => jsonResponse({ eraseBy: ERASE_BY })) as () => Response | Promise<Response>, barred: false };
  const sent: string[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice(ORIGINS.http.length);
    sent.push(`${init.method} ${path}`);
    if (path === "/v1/account") return server.remove();
    if (path === "/v1/session/renew") return jsonResponse({ expiresAt: "2099-01-01T00:00:00.000Z" });
    if (path === "/v1/account/status") return jsonResponse(server.barred ? { status: "suspended", until: null, reason: "spam" } : { status: "active" });
    return jsonResponse({ items: [] });
  }) as unknown as typeof fetch;
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const root = mountShimmed(AppRoot as unknown as (p: object) => Root, { origins: ORIGINS, store, fetchImpl });
  root.render();
  owner.screenShown();
  await flush();
  const show = () => root.render();
  const count = (line: string) => sent.filter((entry) => entry === line).length;
  const settle = async () => {
    await flush();
    await owner.auth.settled();
    await flush();
  };
  /** The delete screen as the app shows it now, over the signed-in app or in place of the suspended screen. */
  const question = (): React.ReactElement<DeleteScreenProps> | null => {
    const found = elements(parts()).find(({ type }) => type === DeleteScreen);
    return (found as unknown as React.ReactElement<DeleteScreenProps> | undefined) ?? null;
  };
  /** What the app draws, side by side: what is beneath, and over it the delete screen when that is shown. */
  const parts = (): Root[] => {
    const tree = show();
    return tree.type === React.Fragment ? (tree.props.children as Root[]) : [tree];
  };
  /** A new screen of the same running app, as after the system took the old one down. */
  const rebuilt = () => {
    const again = mountShimmed(AppRoot as unknown as (p: object) => Root, { origins: ORIGINS, store, fetchImpl });
    again.render();
    return () => again.render();
  };
  const suspend = async () => {
    server.barred = true;
    owner.auth.suspended(sessionOf("A").sessionToken);
    await flush();
  };
  const ringing = () => {
    const runtime = callRuntimeFor(owner.scopes.current()!, { selfId: sessionOf("A").accountId, environment: null })!;
    jest.spyOn(runtime.controller, "snapshot").mockReturnValue({ phase: "ringing", overlay: true, gen: 1 } as never);
  };
  return { ...owner, storage, server, sent, count, show, settle, question, parts, rebuilt, suspend, ringing };
}

describe("E9c: a deletion that is out, or whose end is unknown", () => {
  async function out(barred = false) {
    const t = await phone();
    if (barred) await t.suspend();
    const reply = deferred<Response>();
    t.server.remove = () => reply.promise;
    (t.parts()[0]!.props.onDelete as () => void)();
    const shown = t.question()!.props;
    shown.onDelete();
    const fail = async () => {
      reply.resolve(new Response(null, { status: 503 }));
      await t.settle();
    };
    return { t, shown, fail };
  }

  it("131: `Keep my account` and back, tapped before React has drawn again, do nothing", async () => {
    const { t, shown, fail } = await out();
    shown.onKeep();
    shown.onCall!();
    expect([t.question()?.props.deletion, t.auth.getView().deletion]).toEqual(["sending", "sending"]);
    // Nothing was closed: a call that rings is still put on top after the failure.
    t.ringing();
    await fail();
    expect(t.question()).toBeNull();
  });

  it("121: the app tells the screen of a suspended person", async () => {
    const t = await phone();
    await t.suspend();
    (t.parts()[0]!.props.onDelete as () => void)();
    expect(t.question()!.props.barred).toBe(true);
  });

  it.each([false, true])("132: a screen built anew shows it, while it runs and after it (suspended: %s)", async (barred) => {
    const { t, fail } = await out(barred);
    const again = t.rebuilt();
    const found = () => elements(again().type === React.Fragment ? again().props.children : again()).find(({ type }) => type === DeleteScreen);
    expect((found()!.props as { deletion?: unknown }).deletion).toBe("sending");
    await fail();
    expect((found()!.props as { deletion?: unknown }).deletion).toBe("unknown");
  });

  it("134: a suspension that comes or goes leaves the screen at its place", async () => {
    const { t } = await out();
    const place = () => (t.show().props.children as unknown as React.ReactElement[])[1]!;
    const before = place().key;
    await t.suspend();
    expect([place().key, t.parts()[0], before]).toEqual([before, null, "delete"]);
    expect(t.question()).not.toBeNull();
  });

  it("after a call took the screen's place, a new request brings it back; both lines show", async () => {
    const { t, fail } = await out();
    t.ringing();
    await fail();
    expect(t.question()).toBeNull();
    t.storage.setItem = async () => {
      throw new Error("full");
    };
    renewAnyway(t.auth, sessionOf("A").sessionToken);
    await flush();
    expect(t.question()).toBeNull(); // still unknown or settled, but never over the call
    t.server.remove = () => new Promise<Response>(() => undefined);
    void t.auth.deleteAccount();
    // React draws again at once when a component sets its state while drawing; the stand-in needs to be asked.
    t.show();
    expect(t.question()?.props.deletion).toBe("sending");
  });

  it("271: suspended after the call took the screen's place, the person still reads that nobody knows", async () => {
    const { t, fail } = await out();
    t.ringing();
    await fail();
    await t.suspend();
    const shown = t.show() as unknown as React.ReactElement<{ unknown?: boolean }>;
    expect([shown.type, shown.props.unknown]).toEqual([SuspendedScreen, true]);
  });

  it("272: `Not now` on one screen closes the question on another of the same app", async () => {
    const { t, fail } = await out();
    const again = t.rebuilt();
    const other = () => elements(again().type === React.Fragment ? again().props.children : again()).find(({ type }) => type === DeleteScreen);
    await fail();
    expect(other()).toBeDefined();
    t.question()!.props.onKeep();
    expect(other()).toBeUndefined();
  });

  it("253: while the phone is still clearing, the screen says what the server said, and no form is there", async () => {
    const t = await phone();
    jest.spyOn(t.auth, "getView").mockReturnValue({ ...t.auth.getView(), state: { kind: "signingOut", failed: false }, error: "erased by then" });
    expect(elements(t.show()).find(({ type }) => type === SaidError)!.props).toEqual({ text: "erased by then", good: true });
    expect(elements(t.show()).some(({ type }) => type === RegisterScreen)).toBe(false);
  });

  it("133: what is not known does not hide what the phone could not save", async () => {
    const t = await phone();
    t.server.remove = () => new Response(null, { status: 503 });
    const view = t.auth.getView;
    jest.spyOn(t.auth, "getView").mockImplementation(() => ({ ...view(), notice: "not saved" }));
    await t.auth.deleteAccount();
    await t.settle();
    expect((t.rebuilt()().props.children as Root[])[0]!.props.notice).toBe(`${words.DELETE_UNKNOWN_TEXT}\nnot saved`);
  });

  it("141: a call that is up when the request ends is on top at once, whoever asked", () => {
    const onCall = jest.fn();
    const box = { calls: fakeCalls(true).controller, deletion: "sending", onKeep: jest.fn(), onDelete: jest.fn(), onCall };
    const mount = mountShimmed(DeleteScreen, box as unknown as DeleteScreenProps, { followDeps: true });
    mount.render();
    expect(onCall).not.toHaveBeenCalled();
    box.deletion = "unknown";
    mount.render();
    expect(onCall).toHaveBeenCalledTimes(1);
  });

  it("134: a suspension that comes or goes does not have iOS read all of it again", () => {
    const box = { calls: null, deletion: "sending", barred: false, onKeep: jest.fn(), onDelete: jest.fn() };
    const mount = mountShimmed(DeleteScreen, box as unknown as DeleteScreenProps, { followDeps: true });
    mount.render();
    for (const barred of [true, false]) {
      box.barred = barred;
      mount.render();
    }
    expect(said.mock.calls.map(([text]) => text).filter((text) => text.includes(words.DELETE_SENTENCES[0]!))).toHaveLength(1);
  });

  it("191: on a screen that is already open, iOS says that the request is out and then that nobody knows, once each", () => {
    const box = { calls: null, deletion: null as string | null, onKeep: jest.fn(), onDelete: jest.fn() };
    const mount = mountShimmed(DeleteScreen, box as unknown as DeleteScreenProps, { followDeps: true });
    mount.render();
    for (const deletion of ["sending", "unknown"]) {
      box.deletion = deletion;
      mount.render();
      mount.render();
    }
    expect(said.mock.calls.map(([text]) => text)).toEqual([words.DELETE_SENTENCES.join("\n"), words.DELETING_TEXT, words.DELETE_UNKNOWN_TEXT]);
  });

  it("145: the app beneath the delete screen is under a cover, while the request is out and after it", async () => {
    const { t, fail } = await out();
    expect(t.parts()[0]!.props.cover).not.toBeNull();
    await fail();
    expect(t.parts()[0]!.props.cover).not.toBeNull();
  });

  it("135: the hidden call is out of reach while the request is out, and only then", async () => {
    const { t, fail } = await out();
    expect(t.parts()[0]!.props.callsOut).toBe(true);
    await fail();
    expect(t.parts()[0]!.props.callsOut).toBe(false);
    const model = { title: "sam", status: "Ringing", note: null, actions: [], showSafety: false } as never;
    const overlay = (unreachable: boolean) => mountShimmed(CallOverlay, { model, onAction: () => undefined, safety: null, unreachable }).render().props as Record<string, unknown>;
    expect(overlay(true)).toMatchObject({ accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants", accessibilityViewIsModal: false });
    expect(overlay(false)).toMatchObject({ accessibilityElementsHidden: false, accessibilityViewIsModal: true });
  });

  it("121: a suspended person reads nothing of an invitation code, and after a failure the first button says `Not now`", () => {
    const own = screen({ barred: true, deletion: "unknown" });
    expect(texts(own.tree()).filter((text) => words.DELETE_SENTENCES.includes(text!))).toEqual(words.DELETE_SENTENCES.slice(0, -1));
    expect(buttons(own.tree())[0]!.label).toBe(words.NOT_NOW_INSTEAD);
    expect(texts(screen().tree())).toContain(words.DELETE_SENTENCES.at(-1));
  });

  it("115: the sentence about a phone that could not forget comes into a live line and is said, on iOS", () => {
    const mount = mountShimmed(SaidError, { text: words.DELETED_UNERASED_TEXT });
    const line = () => mount.render().props as Props;
    expect(line()).toMatchObject({ live: true, text: null });
    expect(line().text).toBe(words.DELETED_UNERASED_TEXT);
    expect(said.mock.calls.map(([text]) => text)).toEqual([words.DELETED_UNERASED_TEXT]);
  });

  it("115: the screen of a phone that could not forget uses that line", async () => {
    const t = await phone();
    t.storage.deleteItem = async () => {
      throw new Error("locked");
    };
    (t.parts()[0]!.props.onDelete as () => void)();
    t.question()!.props.onDelete();
    await t.settle();
    expect(elements(t.show()).find(({ type }) => type === SaidError)!.props).toEqual({ text: words.DELETED_UNERASED_TEXT });
  });
});

describe("the three ways to the screen", () => {
  it("`Delete my account` is the last thing in Settings", () => {
    const onDelete = jest.fn();
    const found = buttons(mountShimmed(SettingsHome, { onSignOut: jest.fn(), onDelete }).render());
    expect(found.map(({ label }) => label)).toEqual(["Sign out on this phone", words.DELETE_ENTRY]);
    found.at(-1)!.onPress!();
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("Settings in the app asks; nothing is sent yet", async () => {
    const t = await phone();
    t.show().props.onDelete!();
    expect(t.question()).not.toBeNull();
    await flush();
    expect([t.count(DELETE), t.auth.getView().state.kind]).toEqual([0, "signedIn"]);
    t.question()!.props.onKeep();
    expect(t.question()).toBeNull();
  });

  it("`Delete it instead` on the sign-out question opens it in the question's place", async () => {
    const t = await phone();
    t.show().props.onSignOut!();
    expect(t.show().props.cover!.type).toBe(SignOutQuestion);
    t.show().props.cover!.props.onDelete!();
    expect(t.question()).not.toBeNull();
    expect([t.count("DELETE /v1/session"), t.count(DELETE)]).toEqual([0, 0]);
  });

  it("the sign-out question has it below its two buttons", () => {
    const element = mountShimmed(SignOutQuestion, { calls: null, onStay: jest.fn(), onSignOut: jest.fn(), onDelete: jest.fn() }).render();
    expect((element.props as { other?: { label: string } }).other?.label).toBe(words.DELETE_INSTEAD);
  });

  it("the suspended screen has it below everything else", async () => {
    const t = await phone();
    await t.suspend();
    const suspended = t.show() as unknown as React.ReactElement<Parameters<typeof SuspendedScreen>[0]>;
    expect(suspended.type).toBe(SuspendedScreen);
    const drawn = mountShimmed(SuspendedScreen, suspended.props);
    const last = () => buttons(drawn.render()).at(-1)!;
    expect(last().label).toBe(words.DELETE_ENTRY);
    buttons(drawn.render()).find(({ label }) => label === "Sign out")!.onPress!();
    expect(last().label).toBe(words.DELETE_ENTRY);
    last().onPress!();
    expect(t.question()).not.toBeNull();
  });
});

describe("the screen in the app", () => {
  it("`Delete for good` sends the one request; the screen stays and waits, then the account is gone", async () => {
    const t = await phone();
    const reply = deferred<Response>();
    t.server.remove = () => reply.promise;
    t.show().props.onDelete!();
    t.question()!.props.onDelete();
    t.question()!.props.onDelete();
    await flush();
    expect([t.count(DELETE), t.question()!.props.deletion]).toEqual([1, "sending"]);
    reply.resolve(jsonResponse({ eraseBy: ERASE_BY }));
    await t.settle();
    expect([t.auth.getView().state.kind, t.auth.getView().error]).toEqual(["signedOut", words.deletedText(ERASE_BY)]);
  });

  it("the same way from the suspended screen", async () => {
    const t = await phone();
    await t.suspend();
    (t.show().props.onDelete as () => void)();
    t.question()!.props.onDelete();
    await t.settle();
    expect([t.count(DELETE), t.auth.getView().state.kind]).toEqual([1, "signedOut"]);
  });

  it("our 401 closes it, and a late tap sends nothing", async () => {
    const t = await phone();
    t.show().props.onDelete!();
    const late = t.question()!.props.onDelete;
    await t.auth.sessionRejected(sessionOf("A").sessionToken);
    late();
    await flush();
    expect([t.question(), t.count(DELETE)]).toEqual([null, 0]);
  });

  it("a button that was tapped before sends nothing", async () => {
    const t = await phone();
    t.show().props.onDelete!();
    const late = t.question()!.props.onDelete;
    t.question()!.props.onKeep();
    late();
    await flush();
    expect(t.count(DELETE)).toBe(0);
  });

  it("a suspension before the tap closes it, and it does not come back", async () => {
    const t = await phone();
    t.show().props.onDelete!();
    await t.suspend();
    expect(t.show().type).toBe(SuspendedScreen);
    expect(t.question()).toBeNull();
  });

  it("a suspension after the tap leaves it: it waits, and then says what came of it", async () => {
    const t = await phone();
    const reply = deferred<Response>();
    t.server.remove = () => reply.promise;
    t.show().props.onDelete!();
    t.question()!.props.onDelete();
    await t.suspend();
    expect(t.question()!.props.deletion).toBe("sending");
    reply.resolve(new Response(null, { status: 503 }));
    await t.settle();
    expect(t.question()!.props.deletion).toBe("unknown");
  });

  it("`Keep my account` after no answer closes it and drops the sentence", async () => {
    const t = await phone();
    t.server.remove = () => new Response(null, { status: 503 });
    t.show().props.onDelete!();
    t.question()!.props.onDelete();
    await t.settle();
    expect(t.question()!.props.deletion).toBe("unknown");
    t.question()!.props.onKeep();
    expect([t.question(), t.auth.getView().deletion, t.show().props.notice]).toEqual([null, null, null]);
  });

  it("is not opened over a call's screen", async () => {
    const t = await phone();
    const open = t.show().props.onDelete!;
    t.ringing();
    open();
    expect(t.question()).toBeNull();
  });

  it("a call that rings while it waits is on top at once after a failure, and the app says that nobody knows", async () => {
    const t = await phone();
    const reply = deferred<Response>();
    t.server.remove = () => reply.promise;
    t.show().props.onDelete!();
    t.question()!.props.onDelete();
    t.ringing();
    expect(t.question()).not.toBeNull();
    reply.resolve(new Response(null, { status: 503 }));
    await t.settle();
    expect(t.question()).toBeNull();
    expect(t.show().props).toMatchObject({ notice: words.DELETE_UNKNOWN_TEXT, noticeTone: "error" });
  });

  it("a call that closes it before the tap leaves no sentence", async () => {
    const t = await phone();
    t.show().props.onDelete!();
    t.question()!.props.onCall!();
    expect([t.question(), t.show().props.notice]).toEqual([null, null]);
  });

  it("asks the session's call controller about calls", async () => {
    const t = await phone();
    t.show().props.onDelete!();
    const runtime = callRuntimeFor(t.scopes.current()!, { selfId: sessionOf("A").accountId, environment: null });
    expect(t.question()!.props.calls).toBe(runtime!.controller);
  });
});
