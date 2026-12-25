/** T-053 S2a2: the one screen of a suspended or banned person, its words, its two buttons and what is said aloud. */
import * as React from "react";
import { AccessibilityInfo, Platform } from "react-native";

import { SuspendedScreen, type SuspendedScreenProps } from "../src/screens/SuspendedScreen";
import type { Barred } from "../src/session/authController";
import { Button, Notice, Screen } from "../src/ui/kit";
import { mountShimmed } from "../test-support/reactShim";

// Effects follow their dependencies here, so that "said again after a change, not at each drawing" is what is tested.
jest.mock("react", () => {
  const hooks = (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(
    jest.requireActual("react"),
  ) as unknown as typeof import("react");
  const useEffect = (effect: () => unknown, deps: readonly unknown[]) => {
    const last = hooks.useRef<readonly unknown[] | null>(null);
    if (last.current !== null && deps.every((value, index) => value === last.current![index])) return;
    last.current = deps;
    effect();
  };
  return { ...hooks, useEffect };
});
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

interface Props { children?: unknown; label?: string; text?: string | null; live?: boolean; onPress?: () => void }
function elements(node: unknown): { type: unknown; props: Props }[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Props;
  return [{ type: node.type, props }, ...elements(props.children)];
}

const UNTIL = "2026-12-30T10:00:00.000Z";
const WHEN = new Date(UNTIL).toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" });
const suspended = (until: string | null, reason: string): Barred => ({ status: { status: "suspended", until, reason } as never, unanswered: false });
const NO_DETAILS = "Your account is suspended. We can't load the details right now.";
const WARNING = "If you sign out, you may not get back into this account.";

let said: jest.SpyInstance;
beforeEach(() => {
  jest.replaceProperty(Platform, "OS", "ios");
  said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  said.mockClear(); // the preset's own mock keeps its calls over a restore
});
afterEach(() => jest.restoreAllMocks());

function screen(barred: Barred) {
  const props: SuspendedScreenProps = { barred, onCheck: jest.fn(), onSignOut: jest.fn() };
  const mount = mountShimmed(SuspendedScreen, props);
  const tree = () => elements(mount.render());
  const texts = () => tree().filter(({ type }) => type === Notice).map(({ props: found }) => found.text).filter((text) => text !== null);
  const labels = () => tree().filter(({ type }) => type === Button).map(({ props: found }) => found.label);
  const press = (label: string) => tree().find(({ type, props: found }) => type === Button && found.label === label)!.props.onPress!();
  return { props, tree, texts, labels, press };
}

it.each<[string, Barred, string]>([
  ["an end and our rules", suspended(UNTIL, "rules"), `Your account is suspended until ${WHEN}.\nReason: our rules were broken.`],
  ["an end and insults", suspended(UNTIL, "harassment"), `Your account is suspended until ${WHEN}.\nReason: insults or harassment.`],
  ["an end and spam", suspended(UNTIL, "spam"), `Your account is suspended until ${WHEN}.\nReason: advertising or unwanted messages.`],
  ["an end and age", suspended(UNTIL, "adults_only"), `Your account is suspended until ${WHEN}.\nYaarian is for adults only.`],
  ["an end and a review", suspended(UNTIL, "review"), `Your account is suspended until ${WHEN}.`],
  ["no end and a review", suspended(null, "review"), "Your account is suspended while we look into something."],
  ["no end and our rules", suspended(null, "rules"), "Your account is suspended.\nReason: our rules were broken."],
  ["a ban", { status: { status: "banned", reason: "spam" }, unanswered: false }, "Your account can no longer be used, because it broke our rules."],
  ["no answer yet", { status: null, unanswered: false }, "Loading…"],
  ["no answer", { status: null, unanswered: true }, NO_DETAILS],
  ["no answer after one", { ...suspended(null, "review"), unanswered: true }, "Your account is suspended while we look into something.\nWe can't load the details right now."],
])("says it word for word: %s", (_, barred, words) => {
  const t = screen(barred);
  expect(t.texts()).toEqual([words]);
  expect(t.tree().find(({ type }) => type === Notice)!.props.live).toBe(true); // Android reads a changed text out
  expect(said.mock.calls.map(([text]) => text)).toEqual(words === "Loading…" ? [] : [words]);
});

it("scrolls as every screen does, and has its two buttons", () => {
  const t = screen(suspended(null, "rules"));
  expect(t.tree()[0]!.type).toBe(Screen);
  expect(t.labels()).toEqual(["Check again", "Sign out"]);
  t.press("Check again");
  expect(t.props.onCheck).toHaveBeenCalledTimes(1);
});

it("is said once, a changed state again, and the warning when it comes", () => {
  const t = screen(suspended(null, "review"));
  const heard = () => said.mock.calls.map(([text]) => text as string);
  t.tree();
  t.tree();
  expect(heard()).toHaveLength(1);
  t.props.barred = suspended(null, "review"); // "Check again" with the same answer
  t.tree();
  expect(heard()).toHaveLength(1);
  t.props.barred = suspended(UNTIL, "spam");
  t.tree();
  expect(heard()[1]).toContain(WHEN);
  t.press("Sign out");
  t.tree();
  expect(heard()[2]).toBe(WARNING);
  expect(heard()).toHaveLength(3);
});

it("signs out in two steps, with the warning between them", () => {
  const t = screen(suspended(null, "rules"));
  t.press("Sign out");
  expect(t.props.onSignOut).not.toHaveBeenCalled();
  expect(t.texts()).toContain(WARNING);
  expect(t.labels()).toEqual(["Sign out", "Cancel"]);
  t.press("Cancel");
  expect(t.texts()).not.toContain(WARNING);
  t.press("Sign out");
  t.press("Sign out");
  expect(t.props.onSignOut).toHaveBeenCalledTimes(1);
});
