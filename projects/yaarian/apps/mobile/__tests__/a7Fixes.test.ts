/**
 * T-051 A7a, F-T-051-236 to 239, 246, 247 and 256: what speaks under a cover, what a word may ask for, and the
 * "please update" notice and the invitation code.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { REPORT_TEXT_MAX_LENGTH } from "@yaarian/shared";
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { ApiClient } from "../src/api/client";
import { ApiError, wordOf, type ApiErrorCode } from "../src/api/errors";
import { RegisterScreen } from "../src/screens/RegisterScreen";
import { UpdateNotice } from "../src/session/updateNotice";
import { SignedInApp } from "../src/SignedInApp";
import { Field, Notice } from "../src/ui/kit";
import { ReportWords } from "../src/ui/ReportWords";
import { CoveredContext, Underneath } from "../src/ui/Underneath";
import { UpdateContext } from "../src/ui/updateContext";
import { usePracticeSpoken } from "../src/ui/usePracticeSpoken";
import { useSpoken } from "../src/ui/useSpoken";
import { UPDATE_LINE } from "../src/viewmodel/updateTexts";
import { jsonResponse, TOKEN } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));

type Element = { type: unknown; props: Record<string, unknown> };
const elements = (node: unknown): Element[] => {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (node === null || typeof node !== "object") return [];
  const element = node as Element;
  return [element, ...elements(element.props?.["children"])];
};

let front: (state: string) => void = () => undefined;
beforeEach(() => {
  Platform.OS = "ios";
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, heard: (state: string) => void) => {
    front = heard;
    return { remove: () => undefined };
  }) as never);
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe("236: nothing speaks from beneath a cover", () => {
  it("who was given the question before the cover came is told the present answer", () => {
    const props = { calls: null, panel: false, children: null };
    const screen = mountShimmed(Underneath as unknown as (p: object) => unknown, props);
    const asked = () => elements(screen.render()).find((element) => typeof element.props["value"] === "function")!.props["value"] as () => boolean;
    const early = asked();
    expect(early()).toBe(false);
    props.panel = true;
    screen.render();
    expect(early()).toBe(true);
  });

  it("everything that announces is known: a new one has to say how it keeps silent under a cover", () => {
    const sources = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? sources(path) : [path];
      });
    const announcing = sources(join(__dirname, "../src"))
      .filter((file) => /announceForAccessibility(WithOptions)?\(/.test(readFileSync(file, "utf8")))
      .map((file) => file.split("/src/")[1])
      .sort();
    expect(announcing).toEqual([
      "ui/PracticePart.tsx", // asks the context's question when the answer comes
      "ui/ReportPanel.tsx", // the same; also the box's and the practice card's panel
      "ui/ReportWords.tsx", // the same, while the person types
      "ui/usePracticeSpoken.ts", // the same, when the words are there
      "ui/useSpoken.ts", // the same: confirm screens and error lines of panels beneath go through it
    ]);
  });

  it("and everything that speaks through the two hooks is known, with what keeps it silent", () => {
    const sources = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? sources(path) : [path];
      });
    const speaking = sources(join(__dirname, "../src"))
      .filter((file) => /use(Practice)?Spoken\(/.test(readFileSync(file, "utf8")) && !/\/use(Practice)?Spoken\.ts$/.test(file))
      .map((file) => file.split("/src/")[1])
      .sort();
    // Outside every `Underneath` the hook's own question answers "not covered": such a speaker says how it keeps silent.
    expect(speaking).toEqual([
      "screens/ConfirmScreen.tsx", // beneath: the context; as a question of its own it lies on top
      "screens/DeleteScreen.tsx", // on top
      "screens/ProfileSetupScreen.tsx", // inside Underneath: context keeps it silent beneath a cover
      "screens/RegisterScreen.tsx", // the whole app
      "screens/SuspendedScreen.tsx", // the whole app; not drawn under the delete screen
      "screens/UpdateCover.tsx", // on top
      "ui/CallLayer.tsx", // outside every cover: by `unreachable`, tested with F-T-052-273
      "ui/PracticeCard.tsx", // given the layer's hook, which is told `covered`
      "ui/PracticeLayer.tsx", // the same hook, with `underCall`
      "ui/PracticeWait.tsx", // passes `covered` itself
      "ui/ReportPanel.tsx", // inside Underneath: context keeps it silent beneath a cover
      "ui/SaidError.tsx", // the context; outside every `Underneath` it is the screen on top
    ]);
  });

  // PracticePart and ReportPanel: their own tests of F-T-033-721 answer the question with "covered".
  it("the two hooks and the report's words say nothing with a cover on top, and speak without one", () => {
    const context = CoveredContext as unknown as { _currentValue: () => boolean };
    const bare = context._currentValue;
    const said = AccessibilityInfo.announceForAccessibilityWithOptions as jest.Mock;
    const plain = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
    const speakAll = (): void => {
      mountShimmed(() => useSpoken("A late answer."), {}).render();
      mountShimmed(() => usePracticeSpoken("A late card."), {}).render();
      const words = mountShimmed(ReportWords as unknown as (p: object) => unknown, { value: "", onChange: () => undefined }).render();
      const input = elements(words).find((element) => typeof element.props["onChangeText"] === "function")!;
      (input.props["onChangeText"] as (typed: string) => void)("x".repeat(REPORT_TEXT_MAX_LENGTH));
    };
    context._currentValue = () => true;
    speakAll();
    expect([...said.mock.calls, ...plain.mock.calls]).toEqual([]);
    context._currentValue = bare;
    speakAll();
    expect(said.mock.calls.length + plain.mock.calls.length).toBe(3);
  });
});

describe("246: a word asks for something only with its own status", () => {
  it.each<[ApiErrorCode, number]>([
    ["invitation_required", 403],
    ["client_too_old", 403],
    ["unauthorized", 401],
    ["day_limit", 429],
    ["person_limit", 429],
    ["email_not_confirmed", 409],
  ])("%s counts with %d alone", (code, status) => {
    expect(wordOf(new ApiError(code, status))).toBe(code);
    expect(wordOf(new ApiError(code, 500))).toBe("internal");
  });

  it.each([400, 409, 500, 503])("a reply %d that names the invitation or the old app asks for neither", async (status) => {
    for (const word of ["invitation_required", "client_too_old"]) {
      const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => TOKEN, fetchImpl: (async () => jsonResponse({ error: word }, status)) as never });
      await expect(api.listFriends()).rejects.toMatchObject({ code: "internal", status });
    }
  });
});

it("237: the catalog, which answers whether this app is still too old, is asked past every cache", async () => {
  const fetchImpl = jest.fn(async () => jsonResponse({ interests: ["music"], languages: ["en"] }));
  await new ApiClient({ baseUrl: "https://api.example.test", getToken: () => null, fetchImpl: fetchImpl as never }).getCatalog();
  expect(fetchImpl.mock.calls[0]).toMatchObject([
    "https://api.example.test/v1/catalog",
    { cache: "no-store", headers: { "Cache-Control": "no-cache, no-store" } },
  ]);
});

describe("238: when the notice goes, its line goes everywhere", () => {
  const drawn = (notice: UpdateNotice | null, text: string) => {
    (UpdateContext as unknown as { _currentValue: unknown })._currentValue = notice;
    const tree = mountShimmed(Notice as unknown as (p: object) => unknown, { text }).render();
    (UpdateContext as unknown as { _currentValue: unknown })._currentValue = null;
    return tree;
  };

  it("a line that a form or a message kept is not drawn after the server has stopped refusing", async () => {
    const notice = new UpdateNotice(async () => undefined);
    notice.refused();
    notice.notNow();
    expect(drawn(notice, UPDATE_LINE)).not.toBeNull();
    notice.front();
    await flush();
    expect(drawn(notice, UPDATE_LINE)).toBeNull();
    expect(drawn(notice, "No connection.")).not.toBeNull();
    expect(drawn(null, UPDATE_LINE)).not.toBeNull();
  });

  it("the registration form neither shows nor says it then", () => {
    const tree = mountShimmed(RegisterScreen as unknown as (p: object) => unknown, {
      busy: false,
      error: UPDATE_LINE,
      tooOld: false,
      onSubmit: async () => null,
    }).render();
    expect(elements(tree).filter((element) => element.props["text"] === UPDATE_LINE)).toEqual([]);
  });
});

it("239: a catalog that a new screen reads counts as the answer, unless a refusal came meanwhile", async () => {
  const notice = new UpdateNotice(async () => undefined);
  notice.refused();
  notice.notNow();
  await notice.counting(async () => notice.refused());
  expect(notice.getState()).toBe("lifted");
  const app = mountShimmed(SignedInApp as unknown as (p: object) => unknown, {
    api: { forSession: () => ({ listFriends: async () => ({ items: [] }), getCatalog: async () => ({}), getMyProfile: async () => ({}) }) },
    session: sessionOf("A"),
    wsOrigin: "wss://api.example.test",
    onSignOut: () => undefined,
    onDelete: () => undefined,
    follows: notice,
    update: "lifted",
  });
  const root = app.render() as Element;
  await flush();
  expect(notice.getState()).toBe("none");
  // The screens within follow it too (238): the shim runs no child, so the app's own root is asked.
  expect((root.type as (props: object) => Element)(root.props).props["value"]).toBe(notice);
});

it("256: what was refused is read again only when its own notice goes", async () => {
  const [mine, other] = [new UpdateNotice(async () => undefined), new UpdateNotice(async () => undefined)];
  const told = jest.fn();
  mine.onGone(told);
  other.refused();
  other.front();
  await flush();
  expect(told).not.toHaveBeenCalled();
  mine.refused();
  mine.front();
  await flush();
  expect(told).toHaveBeenCalledTimes(1);
});

it("247: while the app is not in front the code field shows no code, and it comes back with the app", () => {
  const screen = mountShimmed(RegisterScreen as unknown as (p: object) => unknown, {
    busy: false,
    error: null,
    invited: true,
    onSubmit: async () => null,
  });
  const field = () => elements(screen.render()).find((element) => element.type === Field && element.props["label"] !== "Choose a handle")!;
  (field().props["onChangeText"] as (typed: string) => void)("7K3M");
  expect(field().props["value"]).toBe("7K3M");
  for (const away of ["inactive", "background"]) {
    front(away);
    expect(field().props["value"]).toBe("");
    front("active");
    expect(field().props["value"]).toBe("7K3M");
  }
});
