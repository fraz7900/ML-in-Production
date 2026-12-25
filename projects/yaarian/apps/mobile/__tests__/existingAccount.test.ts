/** T-048 S5b: a phone that already has an account is asked before the old one is closed. */
import * as React from "react";
import { Switch } from "react-native";

import { AppRoot } from "../App";
import { ConfirmScreen } from "../src/screens/ConfirmScreen";
import { RegisterScreen, type RegisterScreenProps } from "../src/screens/RegisterScreen";
import { SessionStore } from "../src/session/sessionStore";
import { Button, Field } from "../src/ui/kit";
import * as words from "../src/viewmodel/accountTexts";
import { GENERIC_TEXT } from "../src/viewmodel/practiceTexts";
import { registerErrorText, type RegisterForm } from "../src/viewmodel/register";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const VALUE = "v".repeat(43);
const OTHER = "w".repeat(43);
const refusal = (status: number, error: string, headers: Record<string, string> = {}) => new Response(JSON.stringify({ error }), { status, headers });
const named = (value: string) => refusal(409, "conflict", { "Existing-Account": value });

/** The signed-out app; `reply` answers each registration. `closed` is what each one sent in `Close-Account`. */
async function app(reply: () => Response) {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  const closed: (string | null)[] = [];
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    closed.push(new Headers(init.headers).get("Close-Account"));
    return reply();
  }) as unknown as typeof fetch;
  const origins = { http: "https://api.example.test", ws: "wss://api.example.test" };
  const root = mountShimmed(AppRoot as unknown as (p: object) => React.ReactElement<RegisterScreenProps>, {
    origins,
    store: new SessionStore(storage, () => INSTALL_ID),
    fetchImpl,
  });
  root.render();
  await flush();
  const submit = (close?: string) => root.render().props.onSubmit(REGISTER_FORM, close);
  return { storage, closed, submit, screen: () => root.render() };
}

describe("what the app does with the server's answer", () => {
  it.each<[string, Response, string | null, string | null]>([
    ["a value", named(VALUE), VALUE, null],
    ["no value", refusal(409, "conflict"), null, words.HANDLE_TAKEN_TEXT],
    ["a value too short", named("v".repeat(42)), null, words.HANDLE_TAKEN_TEXT],
    ["a value with other signs", named(`${"v".repeat(42)}!`), null, words.HANDLE_TAKEN_TEXT],
    ["too many", refusal(429, "rate_limited"), null, words.TOO_MANY_TEXT],
    ["a refused phone", refusal(403, "suspended"), null, words.BARRED_PHONE_TEXT],
    // F-T-048-398: only our own 409 `conflict` leads to the question.
    ["a refused phone that names a value", refusal(403, "suspended", { "Existing-Account": VALUE }), null, words.BARRED_PHONE_TEXT],
    ["a proxy's 409 with a value", new Response("<html/>", { status: 409, headers: { "Existing-Account": VALUE } }), null, GENERIC_TEXT],
  ])("409 and others, %s", async (_name, reply, value, error) => {
    const t = await app(() => reply);
    await expect(t.submit()).resolves.toBe(value);
    expect(t.screen().props).toMatchObject({ busy: false, error });
  });

  it("sends the value only when told to, and keeps it nowhere", async () => {
    const replies = [named(VALUE), jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201)];
    const t = await app(() => replies.shift()!);
    await t.submit();
    await t.submit(VALUE);
    await flush();
    expect(t.closed).toEqual([null, VALUE]);
    expect([...t.storage.data.values()].join()).not.toContain(VALUE);
  });

  it("names an address for a refused phone only when there is one", () => {
    expect(registerErrorText("suspended", null)).toBe("You can't make a new account on this phone.");
    expect(registerErrorText("suspended", "help@example.test")).toBe(
      "You can't make a new account on this phone. If you think this is a mistake, write to help@example.test.",
    );
  });
});

interface Props { children?: unknown; label?: string; value?: unknown; onPress?: () => void; onChangeText?: (text: string) => void; onValueChange?: (on: boolean) => void }
function elements(node: unknown): { type: unknown; props: Props }[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Props;
  return [{ type: node.type, props }, ...elements(props.children)];
}

/** A filled registration screen whose server answers are `answers`, one for each registration. */
function filled(...answers: (string | null)[]) {
  const closes: (string | undefined)[] = [];
  const onSubmit = async (_form: RegisterForm, ...close: [string?]) => {
    closes.push(close[0]);
    return answers.shift() ?? null;
  };
  const mount = mountShimmed(RegisterScreen, { busy: false, error: null, onSubmit });
  const tree = () => elements(mount.render());
  tree().find(({ type }) => type === Field)!.props.onChangeText!("chai_lover");
  for (const index of [0, 1]) tree().filter(({ type }) => type === Switch)[index]!.props.onValueChange!(true);
  const proceed = async () => {
    tree().find(({ type, props }) => type === Button && props.label === "Continue")!.props.onPress!();
    await flush();
  };
  const question = () => {
    const shown = mount.render() as React.ReactElement<React.ComponentProps<typeof ConfirmScreen>>;
    return shown.type === ConfirmScreen ? shown.props : null;
  };
  const handle = () => tree().find(({ type }) => type === Field)!.props.value;
  const sent = () => closes;
  return { proceed, question, handle, sent };
}

describe("the question on the registration screen", () => {
  it("asks with the design's words, and `Go back` keeps what was typed and closes nothing", async () => {
    const t = filled(VALUE);
    await t.proceed();
    expect(t.question()).toMatchObject({
      text: "This phone already has an account. If you make a new one, the old account is closed for good, with its friends and chats. This can't be undone.",
      keepLabel: "Go back",
      goLabel: "Close it and make a new one",
    });
    t.question()!.onKeep();
    expect([t.question(), t.handle()]).toEqual([null, "chai_lover"]);
    await t.proceed();
    expect(t.sent()).toEqual([undefined, undefined]);
  });

  it("after the yes it sends the value, also with the next handle, and asks again for another account", async () => {
    const t = filled(VALUE, null, OTHER);
    await t.proceed();
    t.question()!.onGo();
    await flush();
    expect(t.question()).toBeNull();
    await t.proceed();
    expect(t.sent()).toEqual([undefined, VALUE, VALUE]);
    expect(t.question()).not.toBeNull();
  });

  it("a screen that comes anew knows no value", async () => {
    const first = filled(VALUE);
    await first.proceed();
    first.question()!.onGo();
    const next = filled();
    await next.proceed();
    expect(next.sent()).toEqual([undefined]);
  });
});
