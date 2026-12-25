// Review only, S2a2: the real screen with React's own hooks and effects.
import * as React from "react";
import { AccessibilityInfo, Platform, StyleSheet } from "react-native";

import { SuspendedScreen } from "../../projects/yaarian/apps/mobile/src/screens/SuspendedScreen";
import type { Barred } from "../../projects/yaarian/apps/mobile/src/session/authController";
import { SIGN_OUT_WARNING } from "../../projects/yaarian/apps/mobile/src/viewmodel/suspendedTexts";
import { mount, turn, type Host } from "./mount";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const spam: Barred = { status: { status: "suspended", until: null, reason: "spam" }, unanswered: false };
const heard: string[] = [];

function screen(os: "ios" | "android") {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  jest.replaceProperty(Platform, "OS", os);
  heard.length = 0;
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void heard.push(text));
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation((text) => void heard.push(text));
  const calls = { check: 0, out: 0 };
  const element = (barred: Barred) =>
    React.createElement(SuspendedScreen, { barred, onCheck: () => void (calls.check += 1), onSignOut: () => void (calls.out += 1) });
  const t = mount(element(spam));
  /** What Android's screen reader hears by itself: the text of every live region. */
  const live = () => t.hosts().filter((h) => ["polite", "assertive"].includes(h.props.accessibilityLiveRegion ?? h.props["aria-live"])).map(t.words);
  return { ...t, calls, live, set: (barred: Barred) => t.render(element(barred)) };
}
const styleOf = (host: Host) => StyleSheet.flatten(typeof host.props.style === "function" ? host.props.style({ pressed: false }) : host.props.style) as Record<string, unknown>;
afterEach(() => jest.restoreAllMocks());

// F-T-053-151. Red at 054c3a05 for Android, green for iOS.
it.each(["ios", "android"] as const)("the sign-out warning is said before a second tap can sign out: %s", async (os) => {
  const t = screen(os);
  await turn();
  const before = t.live();
  heard.length = 0;
  t.tap("Sign out");
  await turn();
  expect(t.text()).toContain(SIGN_OUT_WARNING);
  expect(t.calls.out).toBe(0);
  const said = os === "ios" ? heard : t.live().filter((text) => !before.includes(text));
  expect(said).toEqual([SIGN_OUT_WARNING]);
});

it("the button that signs out is the very one that was tapped first, with the same label", async () => {
  const t = screen("android");
  await turn();
  const first = t.tap("Sign out").id;
  await turn();
  const second = t.button("Sign out")!;
  console.log("same view:", first === second.id, "| label then and now: Sign out | hint:", second.props.accessibilityHint, "| label prop:", second.props.accessibilityLabel);
  t.tap("Sign out");
  expect(t.calls.out).toBe(1);
});

it("a double tap goes through both steps", async () => {
  const t = screen("android");
  await turn();
  t.tap("Sign out");
  await Promise.resolve();
  await turn(); // some milliseconds
  t.tap("Sign out");
  console.log("signed out by a double tap:", t.calls.out);
});

it("Check again with the same answer: what is shown and said", async () => {
  const t = screen("ios");
  await turn();
  const text = t.text();
  heard.length = 0;
  t.tap("Check again");
  t.set({ ...spam });
  await turn();
  console.log("same answer:", { shownTheSame: t.text() === text, heard: [...heard], busy: t.button("Check again")!.props.accessibilityState });
});

it("every button at least 48 high, no fixed height, no line limit, everything in a scroll view", async () => {
  const t = screen("android");
  await turn();
  for (const step of [1, 2]) {
    for (const host of t.hosts().filter((h) => typeof (h.props.onClick ?? h.props.onPress) === "function")) {
      expect(styleOf(host).minHeight).toBeGreaterThanOrEqual(48);
      expect(styleOf(host).height).toBeUndefined();
    }
    expect(t.hosts().filter((h) => h.props.numberOfLines || h.props.allowFontScaling === false || h.props.maxFontSizeMultiplier)).toEqual([]);
    if (step === 1) { t.tap("Sign out"); await turn(); }
  }
  expect(t.hosts().some((h) => /ScrollView/.test(h.type))).toBe(true);
});
