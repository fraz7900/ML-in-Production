// Review only, S2a3: the real screen, React's own hooks and effects, a clock and answers of my own.
import * as React from "react";
import { AccessibilityInfo, Platform } from "react-native";

import { SuspendedScreen } from "../../projects/yaarian/apps/mobile/src/screens/SuspendedScreen";
import type { Barred } from "../../projects/yaarian/apps/mobile/src/session/authController";
import { SIGN_OUT_WARNING } from "../../projects/yaarian/apps/mobile/src/viewmodel/suspendedTexts";
import { mount, turn, type Host } from "./mount";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const spam: Barred = { status: { status: "suspended", until: null, reason: "spam" }, unanswered: false };
const rules: Barred = { status: { status: "suspended", until: null, reason: "rules" }, unanswered: false };
const SPAM = "Your account is suspended.\nReason: advertising or unwanted messages.";
const RULES = "Your account is suspended.\nReason: our rules were broken.";
const heard: string[] = [];

function screen(os: "ios" | "android", first: Barred = spam) {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  jest.replaceProperty(Platform, "OS", os);
  heard.length = 0;
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void heard.push(text));
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation((text) => void heard.push(text));
  const calls = { check: 0, out: 0 };
  const clock = { ms: 5_000_000 };
  const answers: { ok: () => void; fail: (error: Error) => void }[] = [];
  const onCheck = () => { calls.check += 1; return new Promise<void>((ok, fail) => void answers.push({ ok, fail })); };
  const element = (barred: Barred) =>
    React.createElement(SuspendedScreen, { barred, onCheck, onSignOut: () => void (calls.out += 1), now: () => clock.ms });
  const t = mount(element(first));
  const isLive = (h: Host) => ["polite", "assertive"].includes(h.props.accessibilityLiveRegion);
  const live = () => t.hosts().filter(isLive).map((h) => ({ id: h.id, words: t.words(h) }));
  // Pressable hands its press to the view as onClick; the button's own role marks it.
  const labels = () => t.hosts().filter((h) => typeof (h.props.onClick ?? h.props.onPress) === "function").map((h) => t.words(h).trim());
  const busy = () => t.button("Check again")?.props.accessibilityState;
  return { ...t, calls, clock, answers, live, labels, busy, set: (barred: Barred) => t.render(element(barred)), gone: () => t.render(null) };
}
afterEach(() => jest.restoreAllMocks());

it("151 android: the words come into a live view that was there before, and leave it at Cancel, again and again", async () => {
  const t = screen("android");
  await turn();
  const [state, warning] = t.live();
  expect([t.live().length, state!.words, warning!.words]).toEqual([2, SPAM, ""]);
  for (let n = 0; n < 3; n += 1) {
    t.tap("Sign out"); await turn();
    expect(t.live()).toEqual([state, { id: warning!.id, words: SIGN_OUT_WARNING }]);
    t.tap("Cancel"); await turn();
    expect(t.live()).toEqual([state, warning]);
  }
  expect(heard).toEqual([]);
});

it("151 ios: said once at each coming, never at Cancel", async () => {
  const t = screen("ios");
  await turn();
  heard.length = 0;
  for (let n = 1; n <= 2; n += 1) {
    t.tap("Sign out"); await turn(); await turn();
    t.tap("Cancel"); await turn();
    expect(heard).toEqual(Array(n).fill(SIGN_OUT_WARNING));
  }
});

it("no button of one step is a view of the other", async () => {
  const t = screen("android");
  await turn();
  const ids = () => t.labels().map((label) => t.button(label)!.id);
  const first = ids();
  t.tap("Sign out"); await turn();
  expect(t.labels()).toEqual(["Yes, sign out", "Cancel"]);
  const second = ids();
  t.tap("Cancel"); await turn();
  expect([...first, ...second, ...ids()].length).toBe(new Set([...first, ...second, ...ids()]).size);
});

it("random taps: no sign-out unless the warning has been drawn for half a second", async () => {
  let seed = 7;
  const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  let outs = 0;
  let early = 0;
  for (let round = 0; round < 40; round += 1) {
    const t = screen(round % 2 ? "ios" : "android");
    await turn();
    let drawnAt: number | null = null;
    for (let step = 0; step < 25; step += 1) {
      t.clock.ms += [0, 1, 80, 200, 499, 500, 900][random(7)]!;
      const before = t.calls.out;
      const labels = t.labels();
      const label = labels[random(labels.length)]!;
      t.tap(label);
      if (t.calls.out > before) {
        outs += 1;
        expect(drawnAt === null ? -1 : t.clock.ms - drawnAt).toBeGreaterThanOrEqual(500);
      } else if (label === "Yes, sign out") early += 1;
      if (random(4) === 0) t.answers.shift()?.ok();
      if (random(4) === 0) t.set(random(2) ? { ...spam } : rules);
      await new Promise((resolve) => setTimeout(resolve, 0));
      const drawn = t.live().some(({ words }) => words === SIGN_OUT_WARNING);
      drawnAt = drawn ? (drawnAt ?? t.clock.ms) : null;
    }
    t.gone();
  }
  console.log("random taps:", { outs, early });
  expect([outs > 20, early > 20]).toEqual([true, true]); // both were really reached
});

it("a double tap before React has drawn, and one just after: neither signs out; the clock back or forward leaves it alive", async () => {
  const t = screen("android");
  await turn();
  t.tap("Sign out");
  t.tap("Sign out"); // the same button once more, not drawn anew yet
  await turn();
  t.clock.ms += 300;
  t.tap("Yes, sign out");
  expect(t.calls.out).toBe(0);
  t.clock.ms += 86_400_000;
  t.tap("Yes, sign out");
  expect(t.calls.out).toBe(1);
  t.clock.ms -= 2 * 86_400_000;
  t.tap("Yes, sign out");
  expect(t.calls.out).toBe(2); // the controller ignores a second sign-out
});

it("the double tap whose second tap falls on the clock's own step back goes through", async () => {
  const t = screen("android");
  await turn();
  t.tap("Sign out"); await turn();
  t.clock.ms -= 1;
  t.tap("Yes, sign out");
  console.log("clock back by 1 ms inside the half second: signed out", t.calls.out);
});

it("153: busy ends with an answer, a failure, and does no harm when the screen is gone", async () => {
  for (const end of ["ok", "fail", "gone"] as const) {
    const t = screen("ios");
    await turn();
    t.tap("Check again"); await turn();
    expect(t.busy()).toEqual({ disabled: true, busy: true });
    heard.length = 0;
    if (end === "gone") { t.gone(); await turn(); t.answers.shift()!.ok(); await turn(); expect([heard, t.errors]).toEqual([[], []]); continue; }
    // A question without an answer ends as every other one: the controller swallows the failure and says "unanswered".
    if (end === "fail") t.set({ ...spam, unanswered: true });
    t.answers.shift()!.ok();
    await turn(); await turn();
    expect([end, t.busy(), heard]).toEqual([end, { disabled: false, busy: false }, [end === "ok" ? SPAM : `${SPAM}\nWe can't load the details right now.`]]);
    t.tap("Check again"); await turn();
    expect(t.calls.check).toBe(2);
  }
});

it("153: what is said for each way the answer can come", async () => {
  const cases: [string, (t: ReturnType<typeof screen>) => Promise<void>, string[]][] = [
    ["the same", async (t) => { t.set({ ...spam }); }, [SPAM]],
    ["another", async (t) => { t.set(rules); }, [RULES]],
    ["another, while the warning stands", async (t) => { t.tap("Sign out"); await turn(); t.set(rules); }, [SIGN_OUT_WARNING, RULES]],
    ["the same, while the warning stands", async (t) => { t.tap("Sign out"); await turn(); t.set({ ...spam }); }, [SIGN_OUT_WARNING, SPAM]],
  ];
  for (const [name, change, wanted] of cases) {
    const t = screen("ios");
    await turn();
    heard.length = 0;
    t.tap("Check again"); await turn();
    await change(t);
    t.answers.shift()!.ok();
    await turn(); await turn();
    expect([name, [...heard]]).toEqual([name, wanted]);
    t.set({ ...(name.startsWith("the same") ? spam : rules) }); // drawn again, nobody tapped
    await turn();
    expect([name, heard.length]).toEqual([name, wanted.length]);
  }
});

it("153: a tap while Loading, first without and then with an answer", async () => {
  const t = screen("ios", { status: null, unanswered: false });
  await turn();
  t.tap("Check again"); await turn();
  t.answers.shift()!.ok(); await turn();
  expect(heard).toEqual([]);
  t.tap("Check again"); await turn();
  t.set(spam); t.answers.shift()!.ok(); await turn(); await turn();
  expect(heard).toEqual([SPAM]);
});
