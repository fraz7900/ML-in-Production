/** T-048 S5c: the small points of the review of S5a and S5b (F-T-048-371, 372, 373, 374, 381, 396, 397). */
import * as React from "react";
import { AppState, BackHandler, Switch } from "react-native";

import { AppRoot } from "../App";
import { callRuntimeFor } from "../src/calls/callScope";
import { practiceRuntimeFor } from "../src/practice/practiceScope";
import { ConfirmScreen } from "../src/screens/ConfirmScreen";
import { RegisterScreen, type RegisterScreenProps } from "../src/screens/RegisterScreen";
import { SignOutQuestion } from "../src/screens/SignOutQuestion";
import { UpdateCover } from "../src/screens/UpdateCover";
import { appOwnerFor } from "../src/session/appOwner";
import { SessionStore } from "../src/session/sessionStore";
import { SignedInApp } from "../src/SignedInApp";
import { Button, Field } from "../src/ui/kit";
import { PracticeLayer } from "../src/ui/PracticeLayer";
import { SafetyNotices } from "../src/ui/SafetyNotices";
import { Underneath } from "../src/ui/Underneath";
import { useLeaveQuestion } from "../src/ui/useLeaveQuestion";
import * as words from "../src/viewmodel/accountTexts";
import type { RegisterForm } from "../src/viewmodel/register";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../src/calls/rollout", () => ({ ...(jest.requireActual("../src/calls/rollout") as object), PRACTICE_SCREENS_ENABLED: true }));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
/** What every load of the app has given. */
const mockLoaded: { data: unknown; errorCode: string | null } = { data: null, errorCode: null };
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => ({ ...mockLoaded, loading: false, error: null, reload: () => undefined, set: () => undefined }),
  messageFor: () => "failed",
}));

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const KEY = "yaarian.session";
const VALUE = "v".repeat(43);

interface Props {
  children?: unknown;
  label?: string;
  value?: unknown;
  editable?: boolean;
  disabled?: boolean;
  panel?: boolean;
  silenced?: boolean;
  covered?: boolean;
  notices?: React.ReactElement<Props>;
  onPress?: () => void;
  onChangeText?: (text: string) => void;
  onValueChange?: (on: boolean) => void;
  [name: string]: unknown;
}
function elements(node: unknown): React.ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as React.ReactElement<Props>;
  return [element, ...elements(element.props.children), ...elements(element.props.notices)];
}
const of = (tree: unknown, type: unknown) => elements(tree).filter((element) => element.type === type);

let back: (() => boolean)[] = [];
beforeEach(() => {
  back = [];
  mockLoaded.data = null;
  mockLoaded.errorCode = null;
  jest.spyOn(AppState, "addEventListener").mockImplementation(() => ({ remove: () => undefined }) as never);
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_: string, handler: () => boolean) => {
    back.push(handler);
    return { remove: () => void (back = back.filter((item) => item !== handler)) };
  }) as never);
});
afterEach(() => jest.restoreAllMocks());

/** The running app with a stored sign-in. */
async function phone() {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const sent: string[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    sent.push(`${init.method} ${url.slice(ORIGINS.http.length)}`);
    return jsonResponse({ items: [] });
  }) as unknown as typeof fetch;
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const root = mountShimmed(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" });
  root.render();
  await flush();
  const app = () => root.render() as unknown as React.ReactElement<Record<string, unknown>>;
  const box = { props: app().props };
  const mount = mountShimmed((given: typeof box) => SignedInApp(given.props as never), box);
  const screen = () => {
    box.props = app().props;
    return mount.render() as React.ReactElement<Props>;
  };
  const scope = owner.scopes.current()!;
  const calls = callRuntimeFor(scope, { selfId: sessionOf("A").accountId, environment: "test" })!;
  const ringing = () => jest.spyOn(calls.controller, "snapshot").mockReturnValue({ ...calls.controller.snapshot(), phase: "ringing", overlay: true } as never);
  const signOut = () => (app().props.onSignOut as () => void)();
  const cover = () => app().props.cover as React.ReactElement<{ onSignOut: () => void; onStay: () => void }> | null;
  return { ...owner, storage, sent, app, screen, scope, calls, ringing, signOut, cover };
}

describe("381: a call that rings wins over the sign-out question", () => {
  it("does not open while the call's screen is shown", async () => {
    const running = await phone();
    const rings = running.ringing();
    running.signOut();
    expect(running.cover()).toBeNull();
    rings.mockRestore();
    running.signOut();
    expect(running.cover()!.type).toBe(SignOutQuestion);
  });
});

describe("371 and 372: under a question", () => {
  it("the box of a failed block and the card are out of reach and take no tap, and come back", async () => {
    mockLoaded.data = { items: [] };
    const running = await phone();
    safetyOutboxFor(running.scope);
    const reach = () => {
      const tree = running.screen();
      return [of(tree, SafetyNotices).map(({ props }) => props.covered), of(tree, PracticeLayer).map(({ props }) => props.silenced)];
    };
    expect(reach()).toEqual([[false], [false]]);
    running.signOut();
    expect(reach()).toEqual([[true], [true]]);
    running.cover()!.props.onStay();
    expect(reach()).toEqual([[false], [false]]);
  });

  it("the box, covered, is hidden from a screen reader and takes no tap", async () => {
    const running = await phone();
    const outbox = safetyOutboxFor(running.scope)!;
    const drawn = (covered: boolean) => mountShimmed(SafetyNotices, { outbox, covered }).render().props as Record<string, unknown>;
    expect(drawn(true)).toMatchObject({ accessibilityElementsHidden: true, importantForAccessibility: "no-hide-descendants", pointerEvents: "none" });
    expect(drawn(false)).toMatchObject({ accessibilityElementsHidden: false, importantForAccessibility: "auto", pointerEvents: "auto" });
  });

  it("the card's layer, silenced, takes no tap", async () => {
    const running = await phone();
    const practice = practiceRuntimeFor(running.scope, { selfId: sessionOf("A").accountId, calls: running.calls })!;
    const drawn = (silenced: boolean) =>
      (mountShimmed(PracticeLayer, { practice, calls: null, silenced }).render() as React.ReactElement<Props>).props.pointerEvents;
    expect([drawn(true), drawn(false)]).toEqual(["none", "box-none"]);
  });

  it.each<[string, () => void]>([
    ["waiting for the profile", () => undefined],
    ["setting up the profile", () => void (mockLoaded.errorCode = "not_found")],
    ["in the app", () => void (mockLoaded.data = { items: [] })],
  ])("the question has one fixed key, and what is beneath is out of reach: %s", async (_, state) => {
    state();
    const running = await phone();
    running.signOut();
    const tree = running.screen();
    const layers = (tree.props.children as unknown[]).filter((child) => React.isValidElement(child)) as React.ReactElement<Props>[];
    expect(layers[layers.length - 1]!.key).toBe("question");
    expect(of(tree, Underneath)[0]!.props.panel).toBe(true);
  });
});

describe("373: Android's back button does what the first button does", () => {
  const press = () => back[back.length - 1]?.();

  it("on a question, and only while it is there", () => {
    const onKeep = jest.fn();
    const onGo = jest.fn();
    const mount = mountShimmed(ConfirmScreen, { title: "t", text: "x", keepLabel: "keep", onKeep, goLabel: "go", onGo });
    mount.render();
    expect(press()).toBe(true);
    expect([onKeep.mock.calls.length, onGo.mock.calls.length]).toEqual([1, 0]);
    mount.unmount();
    expect(back).toEqual([]);
  });

  it("on the 'please update' cover, as 'Not now'", () => {
    const onNotNow = jest.fn();
    const mount = mountShimmed(UpdateCover, { onNotNow });
    mount.render();
    expect(press()).toBe(true);
    expect(onNotNow).toHaveBeenCalledTimes(1);
    mount.unmount();
    expect(back).toEqual([]);
  });

  it("the latest handler answers, not the one of the first drawing", () => {
    const first = jest.fn();
    const second = jest.fn();
    const box = { onNotNow: first };
    const mount = mountShimmed((given: typeof box) => UpdateCover({ onNotNow: given.onNotNow }), box);
    mount.render();
    box.onNotNow = second;
    mount.render();
    press();
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([0, 1]);
  });
});

describe("374: the question's own checks", () => {
  it("a tap after a suspension, before the next drawing, signs nobody out", async () => {
    const running = await phone();
    running.signOut();
    const late = running.cover()!.props.onSignOut;
    running.auth.suspended(running.auth.token()!);
    late();
    await flush();
    expect(running.sent).not.toContain("DELETE /v1/session");
    expect(running.storage.data.has(KEY)).toBe(true);
  });

  it("a question about one sign-in is gone under another", () => {
    const view = { current: { state: { kind: "signedIn", session: sessionOf("A") }, barred: null } };
    const mount = mountShimmed(() => useLeaveQuestion(view.current as never, () => view.current as never), {});
    mount.render().ask({ kind: "signOut", token: sessionOf("A").sessionToken });
    expect(mount.render().question).not.toBeNull();
    view.current = { state: { kind: "signedIn", session: sessionOf("B") }, barred: null };
    expect(mount.render().question).toBeNull();
  });
});

/** The registration screen; `answers` resolve its registrations in turn. */
function registration(...answers: (string | null)[]) {
  const sent: [RegisterForm, string?, string?][] = [];
  const box: RegisterScreenProps = {
    busy: false,
    error: null,
    onSubmit: async (...given) => {
      sent.push(given);
      return answers.shift() ?? null;
    },
  };
  const mount = mountShimmed((given: RegisterScreenProps) => RegisterScreen({ ...given }), box);
  const shown = () => mount.render() as React.ReactElement<Props>;
  const tree = () => elements(shown());
  const field = (label: string) => tree().find(({ type, props }) => type === Field && props.label === label)!.props;
  const switches = () => tree().filter(({ type }) => type === Switch);
  const fill = (handle: string) => {
    field("Choose a handle").onChangeText!(handle);
    for (const index of [0, 1]) switches()[index]!.props.onValueChange!(true);
  };
  const proceed = async () => {
    tree().find(({ type, props }) => type === Button && props.label === "Continue")!.props.onPress!();
    await flush();
  };
  const question = () => {
    const element = shown();
    return element.type === ConfirmScreen ? (element.props as unknown as { onKeep: () => void; onGo: () => void }) : null;
  };
  return { box, sent, field, switches, fill, proceed, question };
}

describe("396: after the yes, exactly the registration that was asked about goes out", () => {
  it("the form as it was sent, whatever was typed meanwhile", async () => {
    const t = registration(VALUE);
    t.fill("chai_lover");
    const change = t.field("Choose a handle").onChangeText!;
    await t.proceed();
    // A change that was on its way when the request went out.
    change("chai_l");
    t.question()!.onGo();
    await flush();
    expect(t.sent.map(([form, close]) => [form.handle, close])).toEqual([
      ["chai_lover", undefined],
      ["chai_lover", VALUE],
    ]);
  });

  it("with the invitation code that was sent", async () => {
    const t = registration(VALUE);
    t.box.invited = true;
    t.fill("chai_lover");
    t.field("Invitation code").onChangeText!("ABCD-EFGH-JKMN-PQRS");
    const change = t.field("Invitation code").onChangeText!;
    await t.proceed();
    change("x");
    t.question()!.onGo();
    await flush();
    expect(t.sent.map(([, , code]) => code)).toEqual(["ABCDEFGHJKMNPQRS", "ABCDEFGHJKMNPQRS"]);
  });

  it("while a request is out, nothing can be changed", () => {
    const t = registration();
    t.box.invited = true;
    const open = () => [
      t.field("Choose a handle").editable,
      t.field("Invitation code").editable,
      ...t.switches().map(({ props }) => !props.disabled),
    ];
    expect(open()).toEqual([true, true, true, true]);
    t.box.busy = true;
    expect(open()).toEqual([false, false, false, false]);
  });
});

describe("397: the first of the two buttons that is tapped counts", () => {
  it("'Close it' after 'Go back' of the same drawing sends nothing", async () => {
    const t = registration(VALUE);
    t.fill("chai_lover");
    await t.proceed();
    const { onKeep, onGo } = t.question()!;
    onKeep();
    onGo();
    await flush();
    expect(t.sent).toHaveLength(1);
    expect(t.question()).toBeNull();
    await t.proceed();
    expect(t.sent[1]![1]).toBeUndefined();
  });

  it("'Go back' after 'Close it' takes no yes back, and a second 'Close it' sends nothing", async () => {
    const t = registration(VALUE);
    t.fill("chai_lover");
    await t.proceed();
    const { onKeep, onGo } = t.question()!;
    onGo();
    onKeep();
    onGo();
    await flush();
    expect(t.sent.map(([, close]) => close)).toEqual([undefined, VALUE]);
  });
});

it("the words of the two questions are not changed", () => {
  expect([words.STAY_SIGNED_IN, words.GO_BACK, words.TRY_AGAIN]).toEqual(["Stay signed in", "Go back", "Try again"]);
});
