// Review of the joined practice trunk 05c11521: what the slices promise each other, in the whole drawn app on Android.
import * as React from "react";
import { AccessibilityInfo, BackHandler, Keyboard, Platform, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";

import { PATHS } from "../src/api/endpoints";
import { ApiError } from "../src/api/errors";
import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { practiceRuntimeFor } from "../src/practice/practiceScope";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { req } from "../test-support/askHarness";
import { ME } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";
import { buttons, flat, mount, reachable, textOf, words, type Host } from "./mini";

jest.mock("react", () => (jest.requireActual("./mini") as typeof import("./mini")).miniReact(jest.requireActual("react")));
jest.mock("../src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual<object>("../src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => true }),
);
const mockKey: { current: string | null } = { current: "11111111-1111-4111-8111-111111111111" };
jest.mock("../src/session/installId", () => ({ ...jest.requireActual<object>("../src/session/installId"), newRequestKey: () => mockKey.current }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
jest.mock("../src/practice/microphone", () => ({ createMicrophone: () => () => Promise.resolve(true) }));

const OTHER = "acct_EEEEEEEEEEEEEEEEEEEEEE";
const CARD = req({ id: `treq_${"U".repeat(22)}`, requester: OTHER as never, recipient: ME });
const MINE = req({ requester: ME, recipient: OTHER as never });
const ASKS = "kite_runner asks for a practice call";
const os = Platform.OS;
let said: string[] = [];
let back: (() => boolean)[] = [];
beforeEach(() => {
  mockKey.current = "11111111-1111-4111-8111-111111111111";
  Platform.OS = "android" as never;
  jest.useFakeTimers({ now: Date.parse("2026-12-16T12:00:00.000Z") });
  said = [];
  back = [];
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation((text) => void said.push(text));
  jest.spyOn(Keyboard, "dismiss").mockImplementation(() => undefined);
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_name, handler) => {
    back.push(handler as () => boolean);
    return { remove: () => void (back = back.filter((one) => one !== handler)) } as never;
  });
});
afterEach(() => { Platform.OS = os; jest.clearAllTimers(); jest.useRealTimers(); jest.restoreAllMocks(); });
const turns = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };

async function app() {
  const answers: Record<string, (body: any) => unknown> = {
    [`GET ${PATHS.talkRequests}`]: () => ({ items: [] }),
    [`GET ${PATHS.myPractice}`]: () => ({ state: "ready", requestsOn: true }),
  };
  const sent: string[] = [];
  const api: any = {
    forSession: () => api, block: jest.fn(() => Promise.resolve()), report: jest.fn(() => Promise.resolve()),
    listFriends: () => Promise.resolve({ items: [] }),
    getCatalog: () => Promise.resolve({ interests: ["music"], languages: ["ur", "en"] }),
    getMyProfile: () => Promise.resolve({ accountId: ME, handle: "me", interests: ["music"], languages: ["ur"] }),
    getProfile: () => Promise.resolve({ handle: "kite_runner" }),
    listFriendRequests: () => Promise.resolve({ items: [] }),
    discover: () => Promise.resolve({ items: [{ accountId: OTHER, handle: "kite_runner", languages: ["ur"], interests: [] }], nextCursor: null }),
    send: ({ method, path, body }: any) => {
      sent.push(`${method} ${path}${body?.action === undefined ? "" : ` ${body.action}`}`);
      const answer = answers[`${method} ${path}`];
      if (answer === undefined) return new Promise(() => undefined);
      try { return Promise.resolve(answer(body)); } catch (error) { return Promise.reject(error); }
    },
  };
  const bus = new EventBus();
  const scope = new SessionScope({ api, bus });
  const element = React.createElement(SignedInApp as any, { api, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope, environment: null });
  const m = mount(element, [View, Text, Pressable, ScrollView, TextInput, Switch]);
  m.render();
  await turns();
  const calls = callRuntimeFor(scope, { selfId: ME, environment: null })!;
  const practice = practiceRuntimeFor(scope, { selfId: ME, calls })!;
  let tree: Host[] = [];
  const draw = async () => { m.render(); await turns(); tree = m.render(); return tree; };
  const pass = async (ms: number) => { for (let t = 0; t < ms; t += 500) { jest.advanceTimersByTime(500); await turns(); m.render(); } return draw(); };
  const publish = async (event: object) => { bus.publish({ v: 1, eventId: "evt", ...event } as never); await turns(); return draw(); };
  const press = async (label: string) => {
    const found = reachable(tree).filter((h) => typeof h.props.onPress === "function" && textOf(h) === label);
    if (found.length !== 1) throw new Error(`${label}: ${found.length} in ${buttons(reachable(tree)).join(" | ")}`);
    found[0]!.props.onPress();
    await turns();
    return draw();
  };
  const goBack = async () => { const used = back.at(-1)?.() ?? false; await turns(); await draw(); return used; };
  const profile = async () => {
    await draw();
    await press("Find friends");
    await press("Urdu").catch(() => press("ur"));
    await press("Browse");
    reachable(tree).find((h) => typeof h.props.onPress === "function" && textOf(h).startsWith("kite_runner"))!.props.onPress();
    await turns();
    await draw();
  };
  await draw();
  return { answers, sent, scope, practice, pass, publish, press, goBack, profile, draw, seen: () => words(reachable(tree)), offered: () => buttons(reachable(tree)), tree: () => tree };
}
const SENTENCE = "Would you like to practise speaking Urdu together?";

it("a tap that is not taken (no key): said once, the choice stays, nothing goes out; the next tap works", async () => {
  const t = await app();
  await t.profile();
  await t.press(SENTENCE);
  mockKey.current = null;
  await t.press("Ask for a practice call");
  expect(t.sent.filter((line) => line.startsWith("POST"))).toEqual([]);
  process.stdout.write(`${JSON.stringify({ failedTap: said })}\n`);
  expect(said).toHaveLength(1);
  expect(t.seen()).toContain(said[0]);
  mockKey.current = "11111111-1111-4111-8111-111111111111";
  await t.press("Ask for a practice call");
  expect(t.sent.filter((line) => line.startsWith("POST"))).toHaveLength(1);
});

it("Back while waiting cancels; Back at an ending closes and cancels nothing", async () => {
  const t = await app();
  t.answers[`POST ${PATHS.talkRequests}`] = () => MINE;
  await t.profile();
  await t.press(SENTENCE);
  await t.press("Ask for a practice call");
  expect(await t.goBack()).toBe(true);
  expect(t.sent.filter((line) => line.endsWith(" cancel"))).toHaveLength(1);

  const u = await app();
  u.answers[`POST ${PATHS.talkRequests}`] = () => MINE;
  await u.profile();
  await u.press(SENTENCE);
  await u.press("Ask for a practice call");
  await u.publish({ type: "talk.request.updated", request: { ...MINE, status: "closed" } });
  expect(u.practice.snapshot().phase).toBe("noCall");
  expect(await u.goBack()).toBe(true);
  expect(u.sent.filter((line) => line.endsWith(" cancel"))).toEqual([]);
  expect(u.practice.snapshot().phase).toBe("none");
  expect(await u.goBack()).toBe(false);
});

it("the panel over my own ending: Back closes the panel, then the ending", async () => {
  const t = await app();
  t.answers[`POST ${PATHS.talkRequests}`] = () => MINE;
  await t.profile();
  await t.press(SENTENCE);
  await t.press("Ask for a practice call");
  await t.publish({ type: "talk.request.received", request: { ...CARD, requester: "acct_FFFFFFFFFFFFFFFFFFFFFF" } });
  await t.pass(1_500);
  await t.publish({ type: "talk.request.updated", request: { ...MINE, status: "closed" } });
  await t.press("Report or block");
  await t.goBack();
  expect([t.practice.snapshot().phase, t.seen().includes(ASKS)]).toEqual(["noCall", true]);
  await t.goBack();
  expect(t.practice.snapshot().phase).toBe("none");
});

it("Settings: the switch shows the server's position, saves the change, and says a failure", async () => {
  const t = await app();
  await t.press("Settings");
  const knob = () => flat(t.tree()).find((h) => typeof h.props.onValueChange === "function")!;
  expect(knob().props.value).toBe(true);
  t.answers[`PUT ${PATHS.myPractice}`] = () => ({ state: "ready", requestsOn: false });
  knob().props.onValueChange(false);
  await t.draw();
  expect(knob().props.value).toBe(false);
  t.answers[`PUT ${PATHS.myPractice}`] = () => { throw new ApiError("internal", 500); };
  knob().props.onValueChange(true);
  await t.draw();
  expect(knob().props.value).toBe(false);
});

it("2417 on the screen: a card put away comes back when I ask that person", async () => {
  const t = await app();
  await t.profile();
  await t.publish({ type: "talk.request.received", request: CARD });
  await t.pass(1_500);
  expect(t.seen()).toContain(ASKS);
  await t.press("Not now");
  expect(t.seen()).not.toContain(ASKS);
  t.answers[`POST ${PATHS.talkRequests}`] = () => { throw new ApiError("conflict", 409); };
  t.answers[`GET ${PATHS.talkRequests}`] = () => ({ items: [CARD] });
  await t.press(SENTENCE);
  await t.press("Ask for a practice call");
  await t.pass(500);
  expect([t.seen().includes(ASKS), t.practice.snapshot().phase]).toEqual([true, "none"]);
});
