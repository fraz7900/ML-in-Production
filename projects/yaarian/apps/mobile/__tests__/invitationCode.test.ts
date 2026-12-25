/** T-051 H11: where the server asks for an invitation code, the app asks the person for it. */
import * as React from "react";
import { Switch } from "react-native";

import { AppRoot } from "../App";
import { ApiClient } from "../src/api/client";
import { RegisterScreen, type RegisterScreenProps } from "../src/screens/RegisterScreen";
import { appOwnerFor } from "../src/session/appOwner";
import { SessionStore } from "../src/session/sessionStore";
import { Button, Field, Notice } from "../src/ui/kit";
import { HANDLE_TAKEN_TEXT } from "../src/viewmodel/accountTexts";
import * as words from "../src/viewmodel/invitationTexts";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const TYPED = "abcd-efgh jkmn-pqrs";
const CODE = "ABCDEFGHJKMNPQRS"; // pragma: allowlist secret
const VALUE = "v".repeat(43);
const refusal = (status: number, error: string, headers: Record<string, string> = {}) => new Response(JSON.stringify({ error }), { status, headers });
const invitationRequired = () => refusal(403, "invitation_required");
const taken = () => refusal(409, "conflict");
const made = () => jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201);

interface Props {
  children?: unknown;
  label?: string;
  text?: string | null;
  value?: unknown;
  disabled?: boolean;
  onPress?: () => void;
  onChangeText?: (text: string) => void;
  onValueChange?: (on: boolean) => void;
  [name: string]: unknown;
}
function elements(node: unknown): { type: unknown; props: Props }[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Props;
  return [{ type: node.type, props }, ...elements(props.children)];
}

/** What the screen hands to `useSpoken` at each drawing; the hook itself is tested with the screens that use it. */
const mockSaid: (string | null)[] = [];
jest.mock("../src/ui/useSpoken", () => ({ useSpoken: (text: string | null) => void mockSaid.push(text) }));
beforeEach(() => mockSaid.splice(0));
afterEach(() => jest.restoreAllMocks());

/** The signed-out app with its registration screen, filled in. `replies` answer the registrations in turn. */
async function app(...replies: (() => Response | Promise<Response>)[]) {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  const sent: { code: string | null; close: string | null; body: string }[] = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    sent.push({ code: headers.get("Invitation-Code"), close: headers.get("Close-Account"), body: String(init.body) });
    return (replies.shift() ?? invitationRequired)();
  }) as unknown as typeof fetch;
  const origins = { http: "https://api.example.test", ws: "wss://api.example.test" };
  const store = new SessionStore(storage, () => INSTALL_ID);
  const root = mountShimmed(AppRoot as unknown as (p: object) => React.ReactElement<RegisterScreenProps>, {
    origins,
    store,
    fetchImpl,
  });
  root.render();
  await flush();
  const box = { props: root.render().props };
  const screen = mountShimmed((given: typeof box) => RegisterScreen(given.props), box);
  const shown = () => {
    box.props = root.render().props;
    return screen.render() as React.ReactElement<Props>;
  };
  const tree = () => elements(shown());
  const field = (label: string) => tree().find(({ type, props }) => type === Field && props.label === label)?.props;
  const codeField = () => field(words.INVITATION_LABEL);
  const texts = () => tree().filter(({ type, props }) => type === Notice && props.text !== null).map(({ props }) => props.text);
  const type = (code: string) => codeField()!.onChangeText!(code);
  const button = () => tree().find(({ type: kind, props }) => kind === Button && props.label === "Continue")!.props;
  const proceed = async () => {
    button().onPress!();
    await flush();
  };
  field("Choose a handle")!.onChangeText!("chai_lover");
  for (const index of [0, 1]) tree().filter(({ type: kind }) => kind === Switch)[index]!.props.onValueChange!(true);
  const { auth } = appOwnerFor(store, { origins, fetchImpl });
  return { auth, storage, sent, root, shown, tree, field, codeField, texts, type, button, proceed };
}

describe("the first try", () => {
  it("goes without a code, and no field is shown before the server asks", async () => {
    const t = await app(made);
    expect(t.codeField()).toBeUndefined();
    await t.proceed();
    expect(t.sent.map(({ code }) => code)).toEqual([null]);
    expect(t.root.render().props).not.toHaveProperty("invited");
  });

  it("after 403 invitation_required shows the field and the words, says them, and keeps what was typed", async () => {
    const t = await app(invitationRequired);
    await t.proceed();
    expect(t.codeField()).toMatchObject({ value: "" });
    expect(t.texts()).toContain(words.INVITATION_TEXT);
    expect(t.texts()).not.toContain(words.CODE_REFUSED_TEXT);
    expect(mockSaid).toContain(words.INVITATION_TEXT);
    expect(t.field("Choose a handle")!.value).toBe("chai_lover");
    expect(t.button().disabled).toBe(false);
  });

  it("a phone that has an account is asked about that, never for a code", async () => {
    const t = await app(() => refusal(409, "conflict", { "Existing-Account": VALUE }));
    await t.proceed();
    expect(t.root.render().props).toMatchObject({ invited: false });
  });
});

describe("the field", () => {
  it("takes capitals, and nothing corrects, suggests or saves what is typed", async () => {
    const t = await app(invitationRequired);
    await t.proceed();
    expect(t.codeField()).toMatchObject({
      capitals: true,
      spellCheck: false,
      autoComplete: "off",
      textContentType: "none",
      importantForAutofill: "no",
    });
    const drawn = (capitals: boolean) =>
      elements(Field({ label: "x", capitals })).find(({ props }) => props.accessibilityLabel === "x")!.props;
    expect(drawn(true)).toMatchObject({ autoCapitalize: "characters", autoCorrect: false });
    expect(drawn(false)).toMatchObject({ autoCapitalize: "none", autoCorrect: false });
  });

  // An empty field is no wrong code since T-051 H11b (`h11bPoints.test.ts`, 53).
  it.each(["ABCD-EFGH","ABCD-EFGH-JKMN-PQRU", `${CODE}A`])("'%s' is no code: it is not sent, and the person reads why", async (typed) => {
    const t = await app(invitationRequired);
    await t.proceed();
    t.type(typed);
    await t.proceed();
    expect(t.sent).toHaveLength(1);
    expect(t.auth.getView().error).toBeNull(); // the registration was not even tried
    expect(t.texts()).toContain(words.CODE_UNREADABLE_TEXT);
    expect(mockSaid).toContain(words.CODE_UNREADABLE_TEXT);
    expect(t.codeField()!.value).toBe(typed);
    t.type(`${typed}1`);
    expect(t.texts()).not.toContain(words.CODE_UNREADABLE_TEXT);
  });

  it("sends a typed code in its one form", async () => {
    const t = await app(invitationRequired, made);
    await t.proceed();
    t.type(TYPED);
    await t.proceed();
    expect(t.sent.map(({ code }) => code)).toEqual([null, CODE]);
  });

  it("says that a code does not work, without a guess why", async () => {
    const t = await app(invitationRequired, invitationRequired);
    await t.proceed();
    t.type(TYPED);
    await t.proceed();
    expect(t.texts()).toContain(words.CODE_REFUSED_TEXT);
    expect(mockSaid).toContain(words.CODE_REFUSED_TEXT);
    expect(t.codeField()!.value).toBe(TYPED);
  });

  it("the words, word for word", () => {
    expect({ ...words }).toEqual({
      INVITATION_LABEL: "Invitation code",
      INVITATION_TEXT: "Yaarian is open by invitation for now. Enter the code you were given.",
      CODE_UNREADABLE_TEXT: "That doesn't look like an invitation code. It has 16 letters and numbers.",
      CODE_REFUSED_TEXT: "This code doesn't work. Check it, or ask for a new one.",
      CODE_MISSING_TEXT: "Enter your invitation code.",
    });
  });
});

describe("the code goes with every further try", () => {
  it("after a taken handle, and with Close-Account", async () => {
    const t = await app(invitationRequired, taken, () => refusal(409, "conflict", { "Existing-Account": VALUE }), made);
    await t.proceed();
    t.type(TYPED);
    await t.proceed();
    expect(t.texts()).toContain(HANDLE_TAKEN_TEXT);
    await t.proceed();
    const question = t.shown().props as unknown as { onGo: () => void };
    question.onGo();
    await flush();
    expect(t.sent.map(({ code, close }) => [code, close])).toEqual([
      [null, null],
      [CODE, null],
      [CODE, null],
      [CODE, VALUE],
    ]);
  });

  it("is forgotten after the registration, and is never stored, in a body, in the app's state or logged", async () => {
    const logged = (["log", "info", "warn", "error", "debug"] as const).map((level) => jest.spyOn(console, level));
    const t = await app(invitationRequired, () => refusal(500, "internal"), made);
    await t.proceed();
    t.type(TYPED);
    await t.proceed();
    expect(JSON.stringify(t.root.render().props)).not.toContain(CODE);
    await t.proceed();
    await flush();
    expect(t.sent.map(({ code }) => code)).toEqual([null, CODE, CODE]);
    expect(t.sent.map(({ body }) => body).join()).not.toContain(CODE);
    expect([...t.storage.data.values()].join()).not.toContain(CODE);
    expect(JSON.stringify(logged.map((spy) => spy.mock.calls))).not.toContain(CODE);
    // Signed in: the screen is gone, and nothing of the invitation is left.
    expect(t.root.render().props).not.toHaveProperty("invited");
    expect(t.auth.getView().invited).toBe(false);
  });

  it("a second tap sends nothing twice", async () => {
    const answer = deferred<Response>();
    const t = await app(invitationRequired, () => answer.promise);
    await t.proceed();
    t.type(TYPED);
    const press = t.button().onPress!;
    press();
    press();
    await flush();
    expect(t.sent).toHaveLength(2);
    expect(t.button().disabled).toBe(true);
    answer.resolve(made());
    await flush();
  });

  it("an error of a refused registration carries no code", async () => {
    const api = new ApiClient({
      baseUrl: "https://api.example.test",
      getToken: () => null,
      fetchImpl: (async () => invitationRequired()) as unknown as typeof fetch,
    });
    const input = { installId: INSTALL_ID, clientVersion: "0.1.0", handle: "chai_lover", declaredAdult: true, acceptedTermsVersion: "2026-12-01" };
    const failure = await api.register(input, undefined, CODE).catch((error: unknown) => error as Error);
    expect(`${String(failure)} ${JSON.stringify(failure)} ${(failure as Error).stack}`).not.toContain(CODE);
    await expect(api.register(input, undefined, TYPED)).rejects.toBeDefined();
  });
});
