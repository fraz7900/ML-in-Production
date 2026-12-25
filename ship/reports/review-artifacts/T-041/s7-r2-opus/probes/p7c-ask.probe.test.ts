// Review of T-041 S7 P8: the profile with the real practice object behind it, the switch on; what really goes out.
// A name that begins with OPEN is a case that the code at afc2f279 does not hold.
import * as React from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { PATHS } from "../../../projects/yaarian/apps/mobile/src/api/endpoints";
import { callRuntimeFor } from "../../../projects/yaarian/apps/mobile/src/calls/callScope";
import { EventBus } from "../../../projects/yaarian/apps/mobile/src/events/bus";
import { practiceRuntimeFor } from "../../../projects/yaarian/apps/mobile/src/practice/practiceScope";
import { ProfileScreen } from "../../../projects/yaarian/apps/mobile/src/screens/ProfileScreen";
import { SessionScope } from "../../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { req } from "../../../projects/yaarian/apps/mobile/test-support/askHarness";
import { FRIEND, ME } from "../../../projects/yaarian/apps/mobile/test-support/fixtures";
import { mount, reachable, styleOf, textOf, words, type Host } from "./mini";

jest.mock("react", () => (jest.requireActual("./mini") as typeof import("./mini")).miniReact(jest.requireActual("react")));
jest.mock("../../../projects/yaarian/apps/mobile/src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual<object>("../../../projects/yaarian/apps/mobile/src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => true }),
);
let mockKey: () => string = () => "11111111-1111-4111-8111-111111111111";
jest.mock("expo-crypto", () => ({ randomUUID: () => mockKey() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../../../projects/yaarian/apps/mobile/src/practice/microphone", () => ({ createMicrophone: () => () => Promise.resolve(true) }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));

beforeEach(() => { jest.useFakeTimers({ now: Date.parse("2026-12-16T12:00:00.000Z") }); mockKey = () => "11111111-1111-4111-8111-111111111111"; });
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });
const turns = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };
const BOTH = ["ur", "en"];

async function profile({ state = "ready" as string | null, theirs = BOTH, own = BOTH as string[] | null } = {}) {
  const sent: { line: string; body: any }[] = [];
  const api: any = {
    forSession: () => api,
    send: ({ method, path, body }: any) => {
      const line = `${method} ${path}`;
      sent.push({ line, body });
      if (line === `GET ${PATHS.talkRequests}`) return Promise.resolve({ items: [] });
      if (line === `GET ${PATHS.myPractice}`) return state === null ? Promise.reject(new Error("no")) : Promise.resolve({ state });
      if (line === `POST ${PATHS.talkRequests}`) return Promise.resolve(req());
      return new Promise(() => undefined);
    },
  };
  const scope = new SessionScope({ api, bus: new EventBus() });
  const calls = callRuntimeFor(scope, { selfId: ME, environment: null })!;
  const practice = practiceRuntimeFor(scope, { selfId: ME, calls })!;
  const card = { accountId: FRIEND, handle: "sana", languages: theirs, interests: ["music"] };
  const m = mount(React.createElement(ProfileScreen as any, { api, profile: card, own: own === null ? null : { languages: own, interests: ["music"] }, onBack: jest.fn(), practice }), [View, Text, Pressable, ScrollView, TextInput]);
  let tree: Host[] = [];
  const draw = async () => { m.render(); await turns(); tree = m.render(); };
  const find = (label: string) => reachable(tree).filter((h) => typeof h.props.onPress === "function" && textOf(h) === label);
  const press = async (label: string, times = 1) => {
    const [one] = find(label);
    if (one === undefined) throw new Error(`${label} is not there: ${words(reachable(tree)).join(" | ")}`);
    if (one.props.disabled !== true) for (let i = 0; i < times; i += 1) one.props.onPress();
    await turns();
    await draw();
  };
  await draw();
  await draw();
  return { sent, practice, press, find, draw, words: () => words(reachable(tree)), tree: () => tree, posts: () => sent.filter((s) => s.line.startsWith("POST")) };
}
const SENTENCE = "Do you have a few minutes to practise Urdu?";

it("nothing without both choices; two quick taps are one request to this person", async () => {
  const t = await profile();
  await t.press("Ask for a practice call");
  await t.press("Urdu");
  await t.press("Ask for a practice call");
  expect(t.posts()).toEqual([]);
  await t.press(SENTENCE);
  await t.press("Ask for a practice call", 3);
  await t.press("Ask for a practice call");
  expect(t.posts()).toHaveLength(1);
  expect(t.posts()[0]!.body).toMatchObject({ to: FRIEND, language: "ur", promptId: "practice_short" });
  expect(t.practice.snapshot()).toMatchObject({ phase: "waiting", name: "sana" });
  process.stdout.write(`${JSON.stringify(t.posts())}\n`);
});

it("another language after the sentence: the sentence names the new one and that is what is sent", async () => {
  const t = await profile();
  await t.press("Urdu");
  await t.press(SENTENCE);
  await t.press("English");
  expect(t.words()).toContain("Do you have a few minutes to practise English?");
  await t.press("Ask for a practice call");
  expect(t.posts()[0]!.body).toMatchObject({ language: "en", promptId: "practice_short" });
});

it.each([
  ["unknown", { state: null }, []],
  ["no shared language", { theirs: ["fr"] }, []],
  ["my profile unknown", { own: null }, []],
  ["off", { state: "practice_off" }, ["Practice call", "Practice calls are not available to you right now."]],
  ["email", { state: "email_not_confirmed" }, ["Practice call", "Confirm your email to ask for practice calls and to be asked."]],
])("%s", async (_name, options, expected) => {
  const t = await profile(options as never);
  const all = t.words();
  const at = all.indexOf("Practice call");
  expect(at === -1 ? [] : all.slice(at, at + 2)).toEqual(expected);
  expect(t.find("Ask for a practice call")).toHaveLength(0);
});

it("the choices are choices with a state, 48 high, and the two groups", async () => {
  const t = await profile();
  await t.press("Urdu");
  const radios = reachable(t.tree()).filter((h) => h.props.accessibilityRole === "radio");
  expect(radios.map((h) => [textOf(h), h.props.accessibilityState.checked, (styleOf(h).minHeight as number) >= 48]).slice(0, 2)).toEqual([["Urdu", true, true], ["English", false, true]]);
  const groups = reachable(t.tree()).filter((h) => h.props.accessibilityRole === "radiogroup");
  process.stdout.write(`${JSON.stringify(groups.map((g) => [g.children.length, g.props.accessibilityLabel ?? null]))}\n${JSON.stringify(t.words())}\n`);
});

it("OPEN: a tap that could not be taken says something", async () => {
  const t = await profile();
  mockKey = () => { throw new Error("no random"); };
  await t.press("Urdu");
  await t.press(SENTENCE);
  const before = t.words();
  await t.press("Ask for a practice call");
  expect(t.posts()).toEqual([]);
  expect([t.practice.snapshot().phase, t.words()]).not.toEqual(["none", before]);
});
