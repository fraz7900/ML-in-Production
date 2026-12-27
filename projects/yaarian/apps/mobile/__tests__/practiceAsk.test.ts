// T-041 S7 P8: asking from a profile, and my own state.
import * as React from "react";
import { AccessibilityInfo } from "react-native";

import { CallController } from "../src/calls/CallController";
import { practiceRuntimeFor } from "../src/practice/practiceScope";
import type { OwnStateWord } from "../src/practice/ownState";
import { DiscoveryScreen } from "../src/screens/DiscoveryScreen";
import { SettingsHome } from "../src/screens/NotYet";
import { ProfileScreen } from "../src/screens/ProfileScreen";
import { SessionScope } from "../src/sync/sessionScope";
import { PracticePart, PracticeStateLine } from "../src/ui/PracticePart";
import { askPart, createAsking, sharedLanguages, type PracticeDoor } from "../src/viewmodel/practiceAsk";
import { DISCOVERY_LABELS } from "../src/viewmodel/labels";
import * as texts from "../src/viewmodel/practiceTexts";
import { FRIEND, ME } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { EventBus } from "../src/events/bus";
import { settle } from "../test-support/callFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const PROFILE = { accountId: FRIEND, handle: "sana", languages: ["ur", "en"], interests: [] as string[] };
const OWN = { languages: ["en", "ur", "pa"], interests: [] as string[] };

interface Element { type: unknown; key: string | null; props: Record<string, unknown> }

function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const { type } = node;
  const props = node.props as Record<string, unknown>;
  if (typeof type === "function" && type.name === "ChoiceButton") return elements((type as (p: unknown) => unknown)(props));
  return [{ type, key: node.key, props }, ...elements(props.children)];
}

const strings = (tree: unknown): string[] =>
  elements(tree).flatMap(({ props }) => (typeof props.children === "string" ? [props.children] : []));

const allowed = (): Promise<boolean> => Promise.resolve(true);

function doorOf(state: OwnStateWord | null, microphone = allowed) {
  const ask = jest.fn(() => true);
  const door: PracticeDoor = { ask, microphone, own: { get: () => state, subscribe: () => () => undefined } };
  return { door, ask };
}

function part(state: OwnStateWord | null, profile = PROFILE, own: typeof OWN | null = OWN, microphone = allowed) {
  const { door, ask } = doorOf(state, microphone);
  const mount = mountShimmed(PracticePart, { door, profile: profile as never, own: own as never });
  const tree = () => elements(mount.render());
  const pressable = (role: string, label: string) =>
    tree().find(({ props }) => props.accessibilityRole === role && elements(props.children)[0]?.props.children === label);
  const press = (role: string, label: string) => (pressable(role, label)!.props.onPress as () => void)();
  const choose = (label: string) => press("radio", label);
  const askButton = () => pressable("button", texts.ASK_BUTTON)!;
  const checked = () =>
    tree().filter(({ props }) => (props.accessibilityState as { checked?: boolean } | undefined)?.checked === true)
      .map(({ props }) => elements(props.children)[0]!.props.children);
  return { mount, ask, tree, choose, press, pressable, askButton, checked, texts: () => strings(mount.render()) };
}

describe("when the part is there", () => {
  it.each([
    ["my state is unknown", null, PROFILE, OWN],
    ["we share no language", "ready", { ...PROFILE, languages: ["fr"] }, OWN],
    ["my own profile is unknown", "ready", PROFILE, null],
    ["barred and no shared language", "practice_off", { ...PROFILE, languages: ["fr"] }, OWN],
  ] as const)("is nothing while %s", (_, state, profile, own) => {
    expect(part(state, profile as typeof PROFILE, own as typeof OWN | null).mount.render()).toBeNull();
  });

  it.each([["practice_off", texts.PRACTICE_OFF_TEXT], ["email_not_confirmed", texts.EMAIL_NOT_CONFIRMED_TEXT]] as const)(
    "says only why not with %s", (state, sentence) => {
      expect(part(state).texts()).toEqual([texts.PART_TITLE, sentence]);
    });

  it("has the languages both have, in theirs' order", () => {
    expect(sharedLanguages(OWN as never, { languages: ["fr", "ur", "en"] } as never)).toEqual(["ur", "en"]);
  });

  it("is brought by the state when it becomes known", () => {
    let state: OwnStateWord | null = null;
    const door: PracticeDoor = { ask: jest.fn(), microphone: allowed, own: { get: () => state, subscribe: () => () => undefined } };
    const mount = mountShimmed(PracticePart, { door, profile: PROFILE as never, own: OWN as never });
    expect(mount.render()).toBeNull();
    state = "ready";
    expect(strings(mount.render())).toContain(texts.PART_TITLE);
  });
});

describe("choosing and asking", () => {
  it("shows the sentences only once a language is chosen, and both are needed", () => {
    const t = part("ready");
    expect(t.texts()).toEqual([texts.PART_TITLE, "Urdu", "English", texts.PART_HINT, texts.ASK_BUTTON]);
    expect(t.askButton().props.disabled).toBe(true);
    t.choose("Urdu");
    expect(t.texts()).toContain("Do you have a few minutes to practise Urdu?");
    expect(t.askButton().props.disabled).toBe(true);
    t.choose("Do you have a few minutes to practise Urdu?");
    expect([t.askButton().props.disabled, t.checked()]).toEqual([false, ["Urdu", "Do you have a few minutes to practise Urdu?"]]);
  });

  it("asks once, with the open profile's name, and then has nothing chosen", async () => {
    const t = part("ready");
    t.choose("English");
    t.choose("I am a beginner in English. Would you practise with me?");
    const tap = t.askButton().props.onPress as () => void;
    tap();
    tap();
    await settle();
    expect(t.ask.mock.calls).toEqual([[{ to: FRIEND, name: "sana", language: "en", promptId: "practice_beginner" }]]);
    expect([t.checked(), t.askButton().props.disabled]).toEqual([[], true]);
  });

  it("chooses a single shared language by itself, also after asking", async () => {
    const t = part("ready", { ...PROFILE, languages: ["ur"] });
    t.choose("Would you like to practise speaking Urdu together?");
    t.press("button", texts.ASK_BUTTON);
    await settle();
    expect(t.checked()).toEqual(["Urdu"]);
  });

  it("asks the phone's question first: nothing goes out without a yes, or after the profile was left", async () => {
    const choice = { to: FRIEND, name: "sana", language: "ur", promptId: "practice_short" } as never;
    const ask = jest.fn(() => true);
    await expect(createAsking({ ask, microphone: () => Promise.resolve(false) }).tap(choice)).resolves.toBe("denied");
    await expect(createAsking({ ask, microphone: () => Promise.reject(new Error("x")) }).tap(choice)).resolves.toBe("denied");
    let allow: (yes: boolean) => void = () => undefined;
    const asking = createAsking({ ask, microphone: () => new Promise<boolean>((done) => (allow = done)) });
    const leave = asking.start();
    const first = asking.tap(choice);
    await expect(asking.tap(choice)).resolves.toBe("nothing");
    leave();
    allow(true);
    await expect(first).resolves.toBe("nothing");
    expect(ask).not.toHaveBeenCalled();
  });

  it("without the microphone sends nothing, keeps the choices and says why, until an ask goes out", async () => {
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
    let may = false;
    const t = part("ready", PROFILE, OWN, () => Promise.resolve(may));
    t.choose("Urdu");
    t.choose("Do you have a few minutes to practise Urdu?");
    expect(t.texts()).not.toContain(texts.MICROPHONE_TEXT);
    t.press("button", texts.ASK_BUTTON);
    await settle();
    expect([t.ask.mock.calls.length, t.checked().length, announce.mock.calls]).toEqual([0, 2, [[texts.MICROPHONE_TEXT]]]);
    expect(t.texts()).toContain(texts.MICROPHONE_TEXT);
    may = true;
    t.press("button", texts.ASK_BUTTON);
    await settle();
    expect([t.ask.mock.calls.length, t.texts().includes(texts.MICROPHONE_TEXT), announce.mock.calls.length]).toEqual([1, false, 1]);
    announce.mockRestore();
  });

  it("F-T-041-2563: an ask that is not taken keeps the choices and says so", async () => {
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation(() => undefined);
    const t = part("ready");
    t.ask.mockReturnValueOnce(false);
    t.choose("Urdu");
    t.choose("Do you have a few minutes to practise Urdu?");
    t.press("button", texts.ASK_BUTTON);
    await settle();
    expect([t.ask.mock.calls.length, t.checked().length, announce.mock.calls]).toEqual([1, 2, [[texts.GENERIC_TEXT]]]);
    announce.mockRestore();
  });

  it("is read out as choices with their state, everything at least 48 high", () => {
    const t = part("ready", { ...PROFILE, languages: ["ur"] });
    const pressables = t.tree().filter(({ props }) => typeof props.onPress === "function");
    expect(pressables).toHaveLength(5);
    for (const { props } of pressables) expect((props.style as { minHeight?: number }[])[0]!.minHeight).toBeGreaterThanOrEqual(48);
    expect(t.tree().filter(({ props }) => props.accessibilityRole === "radio")).toHaveLength(4);
    expect(t.askButton().props.accessibilityState).toEqual({ disabled: true });
  });

  it("never says anything about whether the person can be reached", () => {
    const t = part("ready");
    t.choose("Urdu");
    expect(t.texts().join(" ")).not.toMatch(/now|online|offline|busy|available|someone else|seconds|minute left/i);
  });

  it("is not shown in the states of askPart that have no languages", () => {
    expect(askPart("ready", [], { language: "ur", promptId: null })).toEqual({ kind: "none" });
  });
});

describe("where it stands", () => {
  const profileScreen = (practice?: PracticeDoor | null) =>
    elements(mountShimmed(ProfileScreen, {
      api: { getProfile: () => new Promise(() => undefined) } as never, profile: PROFILE as never, own: OWN as never, onBack: jest.fn(), ...(practice === undefined ? {} : { practice }),
    }).render());

  it("is on a profile under its account's key, below the friend request", () => {
    const { door } = doorOf("ready");
    const tree = profileScreen(door);
    const at = tree.findIndex(({ type }) => type === PracticePart);
    expect([tree[at]!.key, tree[at]!.props]).toEqual([FRIEND, { door, profile: PROFILE, own: OWN }]);
    expect(tree.findIndex(({ props }) => props.label === "Send friend request")).toBeLessThan(at);
  });

  it("comes through the list of found people", () => {
    const { door } = doorOf("ready");
    const found = mountShimmed(DiscoveryScreen, {
      api: { discover: () => Promise.resolve({ items: [PROFILE], nextCursor: null }) } as never,
      catalog: { interests: [], languages: ["ur"] } as never, own: OWN as never, practice: door,
    });
    const tree = () => elements(found.render());
    (tree().find(({ props }) => props.label === "Urdu")!.props.onPress as () => void)();
    (tree().find(({ props }) => props.label === DISCOVERY_LABELS.search)!.props.onPress as () => void)();
    return settle().then(() => {
      (tree().find(({ props }) => props.accessibilityRole === "button" && strings(props.children).includes("sana"))!.props.onPress as () => void)();
      expect(tree()[0]).toMatchObject({ type: ProfileScreen, props: { practice: door } });
    });
  });

  it("has one line in Settings, and none while all is well or unknown", () => {
    const line = (state: OwnStateWord | null) => {
      const mount = mountShimmed(PracticeStateLine, { own: doorOf(state).door.own });
      return strings(mount.render());
    };
    expect([line("ready"), line(null), line("practice_off")]).toEqual([[], [], [texts.PRACTICE_OFF_TEXT]]);
    const own = { ...doorOf("email_not_confirmed").door.own, requestsOn: () => null, saving: () => false, setRequests: jest.fn(), refresh: jest.fn() };
    const settings = elements(mountShimmed(SettingsHome, { onSignOut: jest.fn(), practiceOwn: own }).render());
    expect(settings.find(({ type }) => type === PracticeStateLine)!.props.own).toBe(own);
  });

  it("with the switch off there is no door: no request goes out and no text exists", async () => {
    const send = jest.fn();
    const scope = new SessionScope({ api: { send } as never, bus: new EventBus() });
    const controller = {} as CallController;
    const practice = practiceRuntimeFor(scope, { selfId: ME, calls: { controller } as never });
    await settle();
    expect([practice, send.mock.calls]).toEqual([null, []]);
    const drawn = [
      ...profileScreen(practice),
      ...elements(mountShimmed(SettingsHome, { onSignOut: jest.fn() }).render()),
    ];
    expect(drawn.filter(({ type }) => type === PracticePart)).toEqual([]);
    expect(strings(mountShimmed(PracticeStateLine, { own: null }).render())).toEqual([]);
  });
});
