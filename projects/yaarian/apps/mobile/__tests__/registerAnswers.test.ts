/**
 * T-048 A6b, F-T-048-447, 448 and 425, and F-T-053-361: what a registration's answer may say, how long it is waited
 * for, the sentence after an unconfirmed sign-out, and the first tap on the suspended screen.
 */
import { AppState } from "react-native";

import { AppRoot } from "../App";
import { ApiError } from "../src/api/errors";
import { SuspendedScreen } from "../src/screens/SuspendedScreen";
import { appOwnerFor } from "../src/session/appOwner";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import * as words from "../src/viewmodel/accountTexts";
import { errorText } from "../src/viewmodel/errorText";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const KEY = "yaarian.session";
const FORM = { handle: "chai_lover", declaredAdult: true, acceptedTerms: true };
type Element = { type: unknown; props: Record<string, unknown> };

beforeEach(() => {
  jest.spyOn(AppState, "addEventListener").mockImplementation(() => ({ remove: () => undefined }) as never);
});
afterEach(() => jest.restoreAllMocks());

async function signedOut(registerApi: () => Promise<unknown>) {
  const timers: { delayMs: number; run: () => void }[] = [];
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  const auth = new AuthController(new SessionStore(storage, () => INSTALL_ID), registerApi as never, undefined, undefined, {
    schedule: (run, delayMs) => {
      timers.push({ delayMs, run });
      return () => undefined;
    },
  });
  await auth.load();
  return { auth, timers, storage };
}

describe("447: advice needs the word and its status", () => {
  it.each<[string, number, string]>([
    ["conflict", 409, words.HANDLE_TAKEN_TEXT],
    ["suspended", 403, words.BARRED_PHONE_TEXT],
    ["rate_limited", 429, words.TOO_MANY_TEXT],
  ])("%s says it only with %d", async (code, status, sentence) => {
    let now = status;
    const t = await signedOut(async () => Promise.reject(new ApiError(code as never, now)));
    await t.auth.register(FORM);
    expect(t.auth.getView().error).toContain(sentence);
    now = 500;
    await t.auth.register(FORM);
    expect(t.auth.getView().error).toBe(errorText("internal"));
  });
});

describe("448: a registration that gets no answer ends", () => {
  it("after ten seconds, and the next try gets the account; the late first answer changes nothing", async () => {
    const first = deferred<unknown>();
    const made = (letter: string) => ({ ...sessionOf(letter), ageAssurance: "declared" });
    let tries = 0;
    const t = await signedOut(async () => ((tries += 1) === 1 ? first.promise : made("B")));
    const asked = t.auth.register(FORM);
    await flush();
    expect(t.auth.getView().busy).toBe(true);
    t.timers.find((timer) => timer.delayMs === 10_000)!.run();
    await asked;
    expect([t.auth.getView().busy, t.auth.getView().error]).toEqual([false, errorText("network")]);
    first.resolve(made("A"));
    await flush();
    expect([t.auth.getView().state.kind, t.storage.data.has(KEY)]).toEqual(["signedOut", false]);
    await t.auth.register(FORM);
    await t.auth.settled();
    expect(t.auth.token()).toBe(sessionOf("B").sessionToken);
  });
});

it("425: the sentence after an unconfirmed sign-out says that friends go on seeing the profile", () => {
  expect(words.SIGN_OUT_UNCONFIRMED_TEXT).toBe(
    "You're signed out on this phone, but our server didn't confirm it. If others could see your profile, friends still can, and others may find it for up to a year.",
  );
});

describe("361: the suspended screen's first tap counts", () => {
  const elements = (node: unknown): Element[] => {
    if (Array.isArray(node)) return node.flatMap(elements);
    if (node === null || typeof node !== "object") return [];
    const element = node as Element;
    return [element, ...elements(element.props?.["children"])];
  };
  const barred = { status: { status: "suspended" as const, until: null, reason: "spam" as const }, unanswered: false };

  function opened() {
    let at = 0;
    const onSignOut = jest.fn();
    const screen = mountShimmed(SuspendedScreen as unknown as (p: object) => unknown, {
      barred,
      onCheck: async () => undefined,
      onSignOut,
      now: () => at,
    });
    const press = (label: string) => elements(screen.render()).find((element) => element.props["label"] === label)!.props["onPress"] as () => void;
    press("Sign out")();
    at = 1000;
    const drawn = { yes: press("Yes, sign out"), cancel: press("Cancel") };
    return { ...drawn, onSignOut };
  }

  it("`Cancel`, then `Yes` of the same drawing: nothing is signed out", () => {
    const t = opened();
    t.cancel();
    t.yes();
    expect(t.onSignOut).not.toHaveBeenCalled();
  });

  it("`Yes` first signs out, once", () => {
    const t = opened();
    t.yes();
    t.yes();
    t.cancel();
    expect(t.onSignOut).toHaveBeenCalledTimes(1);
  });

  it("a `Yes` asked while suspended does nothing after the suspension was lifted", async () => {
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) });
    const store = new SessionStore(storage, () => INSTALL_ID);
    let status: object = { status: "suspended", until: null, reason: "spam" };
    const fetchImpl = (async (url: string) => {
      if (url.endsWith("/v1/account/status")) return jsonResponse(status);
      if (url.endsWith("/v1/session/renew")) return jsonResponse({ expiresAt: "2099-01-01T00:00:00.000Z" });
      return jsonResponse({ items: [] });
    }) as unknown as typeof fetch;
    const origins = { http: "https://api.example.test", ws: "wss://api.example.test" };
    const { auth, screenShown } = appOwnerFor(store, { origins, fetchImpl });
    const root = mountShimmed(AppRoot as unknown as (p: object) => Element, { origins, store, fetchImpl });
    root.render();
    screenShown();
    await flush();
    auth.suspended(auth.token()!);
    await flush();
    const signOut = (root.render().props as { onSignOut: () => void }).onSignOut;
    status = { status: "active" };
    await auth.checkAccount();
    signOut();
    await auth.settled();
    expect([auth.getView().state.kind, storage.data.has(KEY)]).toEqual(["signedIn", true]);
  });
});
