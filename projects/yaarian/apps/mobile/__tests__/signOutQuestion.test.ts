/** T-048 S5a: the words about keeping one's account, and the year a sign-in lasts. */
import * as React from "react";
import { AppState } from "react-native";

import { AppRoot } from "../App";
import { RegisterScreen } from "../src/screens/RegisterScreen";
import { appOwnerFor } from "../src/session/appOwner";
import { SessionStore } from "../src/session/sessionStore";
import { Notice } from "../src/ui/kit";
import * as words from "../src/viewmodel/accountTexts";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const KEY = "yaarian.session";
const RENEW = "POST /v1/session/renew";
const DAY = 24 * 60 * 60 * 1000;

interface Props { children?: unknown; text?: string | null }
function elements(node: unknown): { type: unknown; props: Props }[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Props;
  return [{ type: node.type, props }, ...elements(props.children)];
}

beforeEach(() => {
  jest.spyOn(AppState, "addEventListener").mockImplementation(() => ({ remove: () => undefined }) as never);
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
    SESSION_ENDED_TEXT: "This phone can no longer open your account, and there is no way back into it yet. You may be able to make a new account.",
    STORAGE_SAVING_TEXT: "Saving your account on this phone…",
    STORAGE_SAVE_TEXT: "You're in, but this phone couldn't save your account. If you close the app, you may lose it for good.",
    STORAGE_CLEAR_TEXT: "You're signed out, but this phone couldn't forget your account. It may open again next time.",
    SIGN_OUT_UNCONFIRMED_TEXT: "You're signed out on this phone, but our server didn't confirm it. Other people may still see your profile, for up to a year.",
  });
});

it("the registration says that only this phone can open the account", () => {
  const screen = mountShimmed(RegisterScreen, { busy: false, error: null, onSubmit: () => undefined }).render();
  expect(elements(screen).filter(({ type }) => type === Notice).map(({ props }) => props.text)).toContain(words.REGISTER_ADVICE);
});

/** The running app with a stored sign-in; the server renews for a year. */
async function phone() {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const sent: string[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice(ORIGINS.http.length);
    sent.push(`${init.method} ${path}`);
    return jsonResponse({ expiresAt: new Date(Date.now() + 365 * DAY).toISOString() });
  }) as unknown as typeof fetch;
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  mountShimmed(AppRoot as unknown as (p: object) => unknown, { origins: ORIGINS, store, fetchImpl }).render();
  owner.screenShown();
  await flush();
  const count = (line: string) => sent.filter((entry) => entry === line).length;
  return { ...owner, count };
}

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
