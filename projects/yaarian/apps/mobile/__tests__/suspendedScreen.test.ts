/** T-053 S2a2: the one screen of a suspended or banned person, its words, its two buttons and what is said aloud. */
import * as React from "react";
import { AccessibilityInfo, Platform } from "react-native";

import { SuspendedScreen, type SuspendedScreenProps } from "../src/screens/SuspendedScreen";
import type { Barred } from "../src/session/authController";
import { Button, Notice, Screen } from "../src/ui/kit";
import { CALL_TAP_GUARD_MS } from "../src/ui/useCallArrival";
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

interface Props { children?: unknown; label?: string; text?: string | null; live?: boolean; busy?: boolean; disabled?: boolean; onPress?: () => void }
function elements(node: unknown): { type: unknown; key: string | null; props: Props }[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const props = node.props as Props;
  return [{ type: node.type, key: node.key, props }, ...elements(props.children)];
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
  let ms = 0; // a second goes by between any two readings: no tap here is a double tap
  const props: SuspendedScreenProps = { barred, onCheck: jest.fn(async () => undefined), onSignOut: jest.fn(), now: () => (ms += 1_000) };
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
  expect(t.labels()).toEqual(["Yes, sign out", "Cancel"]);
  t.press("Cancel");
  expect(t.texts()).not.toContain(WARNING);
  t.press("Sign out");
  t.press("Yes, sign out");
  expect(t.props.onSignOut).toHaveBeenCalledTimes(1);
});

/** As `screen`, with a clock of my own and a question that is answered when I say so. */
function timed(barred: Barred) {
  const clock = { ms: 1_000_000 };
  const answers: (() => void)[] = [];
  const onCheck = jest.fn(() => new Promise<void>((resolve) => void answers.push(resolve)));
  const props = { barred, onCheck, onSignOut: jest.fn(), now: () => clock.ms };
  const mount = mountShimmed(SuspendedScreen, props);
  const tree = () => elements(mount.render());
  const button = (label: string) => tree().find(({ type, props: found }) => type === Button && found.label === label)!;
  const press = (label: string) => button(label).props.onPress!();
  const liveTexts = () => tree().filter(({ type, props: found }) => type === Notice && found.live).map(({ props: found }) => found.text);
  const heard = () => said.mock.calls.map(([text]) => text as string);
  const answer = async () => {
    answers.shift()!();
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    tree();
  };
  tree();
  return { clock, props, tree, button, press, liveTexts, heard, answer };
}

describe("F-T-053-151: the warning is heard on Android before anything can sign out", () => {
  it("is put into a live region that was there before", () => {
    const t = timed(suspended(null, "rules"));
    expect(t.liveTexts()).toEqual(["Your account is suspended.\nReason: our rules were broken.", null]);
    t.press("Sign out");
    expect(t.liveTexts()[1]).toBe(WARNING);
    t.press("Cancel");
    expect(t.liveTexts()[1]).toBeNull();
  });

  it("is followed by another button, with another label, not the one that was tapped", () => {
    const t = timed(suspended(null, "rules"));
    const first = t.button("Sign out").key;
    t.press("Sign out");
    expect(t.tree().filter(({ type }) => type === Button).map(({ props }) => props.label)).toEqual(["Yes, sign out", "Cancel"]);
    expect(t.button("Yes, sign out").key).not.toBe(first);
    expect(t.button("Yes, sign out").key).not.toBeNull();
    // T-052 A7c: a touch that is dragged away must be told, or it keeps its start.
    expect((t.button("Yes, sign out").props as { onPressOut?: unknown }).onPressOut).toEqual(expect.any(Function));
  });
});

describe("F-T-053-152: a double tap does not go through both steps", () => {
  it("`Yes, sign out` takes no tap for half a second; after that it does", () => {
    const t = timed(suspended(null, "rules"));
    t.press("Sign out");
    t.clock.ms += CALL_TAP_GUARD_MS - 1;
    t.press("Yes, sign out");
    expect(t.props.onSignOut).not.toHaveBeenCalled();
    t.clock.ms += 1;
    t.press("Yes, sign out");
    expect(t.props.onSignOut).toHaveBeenCalledTimes(1);
  });

  it("counts the half second anew at every `Sign out`, also after a Cancel (F-T-053-161)", () => {
    const t = timed(suspended(null, "rules"));
    t.press("Sign out");
    t.press("Cancel");
    t.clock.ms += 60_000;
    t.press("Sign out");
    t.press("Yes, sign out");
    expect(t.props.onSignOut).not.toHaveBeenCalled();
  });

  it("`Cancel` takes one at once, and the phone's time set back leaves nothing dead: elapsed time goes on", () => {
    const t = timed(suspended(null, "rules"));
    t.press("Sign out");
    t.press("Cancel");
    t.press("Sign out");
    jest.spyOn(Date, "now").mockReturnValue(0);
    t.clock.ms += CALL_TAP_GUARD_MS;
    t.press("Yes, sign out");
    expect(t.props.onSignOut).toHaveBeenCalledTimes(1);
  });
});

describe("F-T-053-153: `Check again` shows and says that it works", () => {
  it("is busy while the question is out, and asks no second one", async () => {
    const t = timed(suspended(null, "rules"));
    t.press("Check again");
    expect(t.button("Check again").props).toMatchObject({ busy: true, disabled: true });
    t.press("Check again");
    expect(t.props.onCheck).toHaveBeenCalledTimes(1);
    await t.answer();
    expect(t.button("Check again").props).toMatchObject({ busy: false, disabled: false });
  });

  it("says the same state once more after a tap, and not without one", async () => {
    const t = timed(suspended(null, "rules"));
    t.props.barred = suspended(null, "rules"); // an answer that nobody tapped for
    t.tree();
    expect(t.heard()).toHaveLength(1);
    t.press("Check again");
    t.tree();
    expect(t.heard()).toHaveLength(1); // not at the tap: after the answer (F-T-053-161)
    await t.answer();
    expect(t.heard()).toEqual([t.heard()[0], t.heard()[0]]);
  });

  it("says a changed answer once, not twice", async () => {
    const t = timed(suspended(null, "rules"));
    t.press("Check again");
    t.props.barred = suspended(UNTIL, "spam");
    t.tree();
    await t.answer();
    expect(t.heard()).toHaveLength(2);
    expect(t.heard()[1]).toContain(WHEN);
  });
});

it("an empty live line is no stop for a screen reader and takes no room; with words it is one (F-T-053-151)", () => {
  const drawn = (text: string | null) => (Notice({ text, live: true }) as React.ReactElement<{ accessible?: boolean; style: unknown[] }>).props;
  expect(drawn(null).accessible).toBe(false);
  expect(drawn(null).style).toContainEqual({ position: "absolute", width: 1, height: 1 });
  expect(drawn(WARNING).accessible).toBeUndefined();
});

it("a ban for age says that the app is for adults, and nothing of broken rules", () => {
  const t = screen({ status: { status: "banned", reason: "adults_only" }, unanswered: false });
  expect(t.texts()).toEqual(["Your account can no longer be used. Yaarian is for adults only."]);
});
