// Review of T-041 S7 P7b: the whole signed-in app, the real practice object, call controller and screens, the switch on.
// A name that begins with OPEN is a case that the code at 87280c21 does not hold.
import * as React from "react";
import { AccessibilityInfo, BackHandler, Keyboard, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { PATHS } from "../../../projects/yaarian/apps/mobile/src/api/endpoints";
import { ApiError } from "../../../projects/yaarian/apps/mobile/src/api/errors";
import { callRuntimeFor } from "../../../projects/yaarian/apps/mobile/src/calls/callScope";
import { EventBus } from "../../../projects/yaarian/apps/mobile/src/events/bus";
import { practiceRuntimeFor } from "../../../projects/yaarian/apps/mobile/src/practice/practiceScope";
import { SignedInApp } from "../../../projects/yaarian/apps/mobile/src/SignedInApp";
import { SessionScope } from "../../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { safetyOutboxFor } from "../../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import { CALL, req } from "../../../projects/yaarian/apps/mobile/test-support/askHarness";
import { FRIEND, FRIENDSHIP, incoming, ringing, callEvent } from "../../../projects/yaarian/apps/mobile/test-support/callFakes";
import { ME } from "../../../projects/yaarian/apps/mobile/test-support/fixtures";
import { sessionOf } from "../../../projects/yaarian/apps/mobile/test-support/storageFakes";
import { buttons, flat, live, mount, reachable, styleOf, textOf, words, type Host } from "./mini";

jest.mock("react", () => (jest.requireActual("./mini") as typeof import("./mini")).miniReact(jest.requireActual("react")));
jest.mock("../../../projects/yaarian/apps/mobile/src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual<object>("../../../projects/yaarian/apps/mobile/src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => true }),
);
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../../../projects/yaarian/apps/mobile/src/practice/microphone", () => ({ createMicrophone: () => () => Promise.resolve(true) }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
jest.mock("../../../projects/yaarian/apps/mobile/src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));

const OTHER = "acct_EEEEEEEEEEEEEEEEEEEEEE";
const MINE = req();
const CARD = req({ id: `treq_${"U".repeat(22)}`, requester: OTHER as never, recipient: ME });
const CHOICE = { to: FRIEND, name: "sam", language: "ur", promptId: "practice_short" } as const;
const WAITING = "Waiting for sam. They may not see this right now. You can cancel at any time.";
const ACCEPTED = {
  call: { id: CALL, kind: "practice", requestId: CARD.id, caller: OTHER, callee: ME, language: "ur", state: "accepted", createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z" },
  acceptedByThisSession: true,
};

const os = Platform.OS;
let said: string[] = [];
let back: (() => boolean)[] = [];
let keyboard = 0;
beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse("2026-12-16T12:00:00.000Z") });
  said = [];
  back = [];
  keyboard = 0;
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation((text) => void said.push(text));
  jest.spyOn(Keyboard, "dismiss").mockImplementation(() => void (keyboard += 1));
  jest.spyOn(BackHandler, "addEventListener").mockImplementation((_name, handler) => {
    back.push(handler as () => boolean);
    return { remove: () => void (back = back.filter((one) => one !== handler)) } as never;
  });
});
afterEach(() => {
  Platform.OS = os;
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const turns = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };

async function app(platform: "ios" | "android" = "ios") {
  Platform.OS = platform as never;
  const answers: Record<string, () => unknown> = {
    [`GET ${PATHS.talkRequests}`]: () => ({ items: [] }),
    [`GET ${PATHS.myPractice}`]: () => ({ state: "ready" }),
    [`POST ${PATHS.talkRequests}`]: () => MINE,
  };
  const sent: string[] = [];
  const api: any = {
    forSession: () => api,
    listFriends: () => Promise.resolve({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "sam", createdAt: "2026-12-01T00:00:00.000Z" }] }),
    getCatalog: () => Promise.resolve({ interests: ["music"], languages: ["ur", "en"] }),
    getMyProfile: () => Promise.resolve({ accountId: ME, handle: "me", interests: ["music"], languages: ["ur", "en"] }),
    getProfile: () => Promise.resolve({ handle: "kite_runner" }),
    listMessages: () => Promise.resolve({ items: [] }),
    send: ({ method, path, body }: any) => {
      const line = `${method} ${path}${body?.action === undefined ? "" : ` ${body.action}`}`;
      sent.push(line);
      const answer = answers[line];
      if (answer === undefined) return new Promise(() => undefined);
      try { return Promise.resolve(answer()); } catch (error) { return Promise.reject(error); }
    },
  };
  const bus = new EventBus();
  const scope = new SessionScope({ api, bus });
  const element = React.createElement(SignedInApp as any, { api, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope, notice: "not saved", environment: null });
  const m = mount(element, [View, Text, Pressable, ScrollView, TextInput]);
  m.render();
  await turns();
  const calls = callRuntimeFor(scope, { selfId: ME, environment: null })!;
  const practice = practiceRuntimeFor(scope, { selfId: ME, calls })!;
  let tree: Host[] = [];
  const draw = async () => { m.render(); await turns(); tree = m.render(); return tree; };
  const pass = async (ms: number) => { for (let t = 0; t < ms; t += 500) { jest.advanceTimersByTime(500); await turns(); m.render(); } };
  const publish = async (event: object) => { bus.publish({ v: 1, eventId: "evt", ...event } as never); await turns(); return draw(); };
  const press = async (label: string) => {
    const found = reachable(tree).filter((h) => typeof h.props.onPress === "function" && textOf(h) === label);
    if (found.length !== 1) throw new Error(`${label}: ${found.length} in ${buttons(reachable(tree)).join(" | ")}`);
    found[0]!.props.onPress();
    await turns();
    return draw();
  };
  const ring = () => publish(ringing(incoming({ now: Date.now } as never)) as never);
  await draw();
  return { answers, sent, bus, scope, calls, practice, draw, pass, publish, press, ring, tree: () => tree };
}
const seen = (tree: Host[]) => ({ words: words(reachable(tree)), buttons: buttons(reachable(tree)), live: live(reachable(tree)) });

it("the harness: tabs and a friend's ring, as today", async () => {
  const t = await app();
  expect(seen(t.tree()).buttons).toEqual(expect.arrayContaining(["Friends", "Find friends", "Requests", "Settings"]));
  await t.ring();
  expect(seen(t.tree()).words).toContain("sam is calling you");
  expect(seen(t.tree()).buttons).not.toContain("Settings");
  expect(said).toEqual(["sam is calling you"]);
});

it("the asker: sending, waiting, cancel; the text typed in a chat is still there", async () => {
  const t = await app("android");
  await t.press("sam");
  const field = () => flat(t.tree()).find((h) => h.props.accessibilityLabel === "Message")!;
  field().props.onChangeText("half a sent");
  await t.draw();
  t.answers[`POST ${PATHS.talkRequests}`] = undefined as never;
  t.practice.ask(CHOICE as never);
  await t.draw();
  expect(seen(t.tree())).toEqual({ words: ["Sending your request…", "Cancel"], buttons: ["Cancel"], live: [] });
  expect(said).toEqual(["Sending your request…"]);
  expect([back.length, keyboard, field().props.value]).toEqual([1, 1, "half a sent"]);
  expect(back[0]!()).toBe(true);
  await t.draw();
  expect([field().props.value, back.length, seen(t.tree()).buttons.includes("Send")]).toEqual(["half a sent", 0, true]);
});

it("the asker: the whole way on iOS, each text said once; the ring over the waiting; the ending", async () => {
  const t = await app();
  t.practice.ask(CHOICE as never);
  await t.draw();
  expect(seen(t.tree()).words).toEqual([WAITING, "Cancel"]);
  await t.draw();
  await t.ring();
  expect(back).toHaveLength(0);
  expect(seen(t.tree()).words).not.toContain(WAITING);
  await t.publish(callEvent("call.cancelled") as never);
  await t.press("Close");
  expect(seen(t.tree()).words).toEqual([WAITING, "Cancel"]);
  await t.publish({ type: "talk.request.updated", request: { ...MINE, status: "closed" } });
  expect(seen(t.tree())).toMatchObject({ words: ["No practice call this time. sam may be busy.", "Close"], buttons: ["Close"] });
  await t.press("Close");
  expect(seen(t.tree()).buttons).toContain("Settings");
  process.stdout.write(`${JSON.stringify(said)}\n`);
});

it("the failed Block box stays below a practice screen and can be used", async () => {
  const t = await app();
  safetyOutboxFor(t.scope)!.keep({ kind: "block", accountId: OTHER as never }, "ali", 0);
  t.practice.ask(CHOICE as never);
  await t.draw();
  expect(seen(t.tree()).buttons).toEqual(["Cancel", "Try again", "Close"]);
});

describe.each(["ios", "android"] as const)("a screen reader hears the asked person's side (%s)", (platform) => {
  const heard = (t: Awaited<ReturnType<typeof app>>) => (void t, said);
  const mark = platform === "android" ? "OPEN: " : "";
  it(`${mark}a card that arrives`, async () => {
    const t = await app(platform);
    await t.publish({ type: "talk.request.received", request: CARD });
    expect(words(reachable(t.tree()))).toContain("kite_runner asks for a practice call");
    expect(heard(t).join(" ")).toContain("kite_runner asks for a practice call");
  });
  it(`${mark}Connecting after the yes`, async () => {
    const t = await app(platform);
    await t.publish({ type: "talk.request.received", request: CARD });
    await t.pass(1500);
    await t.draw();
    await t.press("Yes, start the call");
    expect(words(reachable(t.tree()))).toContain("Connecting to kite_runner…");
    expect(heard(t).join(" ")).toContain("Connecting to kite_runner…");
  });
  it(`${mark}a yes that came too late`, async () => {
    const t = await app(platform);
    await t.publish({ type: "talk.request.received", request: CARD });
    await t.pass(1500);
    await t.draw();
    t.answers[`POST ${PATHS.talkRequestAction(CARD.id)} accept`] = () => { throw new ApiError("not_found", 404); };
    await t.press("Yes, start the call");
    expect(words(reachable(t.tree()))).toContain("This request is no longer open.");
    expect(heard(t).join(" ")).toContain("This request is no longer open.");
  });
});

it("OPEN: under a friend's ring the asked person's text is not said, but when it is seen", async () => {
  const t = await app("ios");
  await t.publish({ type: "talk.request.received", request: CARD });
  await t.pass(1500);
  await t.draw();
  await t.press("Yes, start the call");
  await t.ring(); // the friend rings while the yes is on its way
  t.practice.answer.snapshot();
  await t.pass(10_500); // no answer to the yes for 10 s
  await t.draw();
  const under = [...said];
  expect(words(reachable(t.tree()))).toContain("sam is calling you");
  await t.publish(callEvent("call.cancelled") as never);
  await t.press("Close");
  expect(words(reachable(t.tree()))).toContain("The call could not be set up.");
  process.stdout.write(`${JSON.stringify({ under, after: said.slice(under.length) })}\n`);
  expect([under.includes("The call could not be set up."), said.slice(under.length).includes("The call could not be set up.")]).toEqual([false, true]);
});

it("everything that can be pressed on the practice screens is 48 high", async () => {
  const t = await app();
  await t.publish({ type: "talk.request.received", request: CARD });
  const low = () => reachable(t.tree()).filter((h) => typeof h.props.onPress === "function" && !((styleOf(h).minHeight as number) >= 48)).map(textOf);
  process.stdout.write(`${JSON.stringify(low())}\n`);
  t.practice.ask(CHOICE as never);
  await t.draw();
  expect(low()).toEqual([]);
  // Order: the card lies over the waiting; what a reader finds first.
  process.stdout.write(`${JSON.stringify(seen(t.tree()))}\n`);
});
void ACCEPTED;

// ---- Round 2's own cases (P7c at 494108ec) ----
const CARD2 = req({ id: `treq_${"W".repeat(22)}`, requester: OTHER as never, recipient: ME, createdAt: "2026-12-16T12:00:01.000Z" as never });
const CARD_WORDS = "kite_runner asks for a practice call.";
const count = (text: string) => said.filter((one) => one === text).length;

describe.each(["ios", "android"] as const)("P7c on %s", (platform) => {
  it("the asker's whole way: each text once, no live region; under the ring nothing; seen again it is said again", async () => {
    const t = await app(platform);
    t.practice.ask(CHOICE as never);
    await t.draw();
    await t.draw();
    expect(seen(t.tree()).live).toEqual([]);
    expect(said.filter((one) => one === WAITING)).toHaveLength(1);
    const before = said.length;
    await t.ring();
    await t.draw();
    expect(said.slice(before)).toEqual(platform === "ios" ? ["sam is calling you"] : []);
    expect(seen(t.tree()).live).toEqual(expect.arrayContaining([expect.stringContaining("calling")]));
    await t.publish(callEvent("call.cancelled") as never);
    const beforeClose = said.length;
    await t.press("Close");
    await t.draw();
    expect(said.slice(beforeClose)).toEqual([WAITING]);
    await t.publish({ type: "talk.request.updated", request: { ...MINE, status: "closed" } });
    await t.draw();
    expect(count("No practice call this time. sam may be busy.")).toBe(1);
  });

  it("the ending that comes while a friend's call lies over it is said once, when it is seen", async () => {
    const t = await app(platform);
    t.practice.ask(CHOICE as never);
    await t.draw();
    await t.ring();
    await t.publish({ type: "talk.request.updated", request: { ...MINE, status: "closed" } });
    await t.draw();
    process.stdout.write(`DURING ${platform} ${JSON.stringify(t.practice.snapshot())}\n`);
    expect(count("No practice call this time. sam may be busy.")).toBe(0);
    await t.publish(callEvent("call.cancelled") as never);
    process.stdout.write(`BEFORE CLOSE ${platform} ${JSON.stringify([t.practice.snapshot().phase, t.calls.controller.snapshot().phase])}\n`);
    await t.press("Close");
    await t.draw();
    process.stdout.write(`UNDER ${platform} ${JSON.stringify([t.practice.snapshot(), seen(t.tree()).words])}\n`);
    expect(count("No practice call this time. sam may be busy.")).toBe(1);
  });

  it("two requests of the same person: both cards are said, with the same words, each once", async () => {
    const t = await app(platform);
    await t.publish({ type: "talk.request.received", request: CARD });
    await t.publish({ type: "talk.request.received", request: CARD2 });
    await t.pass(1500);
    await t.draw();
    expect(count(CARD_WORDS)).toBe(1);
    await t.press("Not now");
    await t.pass(1500);
    await t.draw();
    expect(seen(t.tree()).buttons).toContain("Not now");
    expect(count(CARD_WORDS)).toBe(2);
  });

  it("a card that comes during a friend's ring is said once, after it; a card said before the ring is not said again", async () => {
    const t = await app(platform);
    t.answers[`GET ${PATHS.talkRequests}`] = () => ({ items: [CARD] });
    t.answers[`GET ${PATHS.talkRequests}/${CARD.id}`] = () => CARD;
    await t.ring();
    await t.publish({ type: "talk.request.received", request: CARD });
    await t.draw();
    expect(count(CARD_WORDS)).toBe(0);
    await t.publish(callEvent("call.cancelled") as never);
    await t.press("Close");
    await t.pass(8000);
    await t.draw();
    process.stdout.write(`AFTER ${platform} ${JSON.stringify([t.practice.answer.snapshot(), t.sent.slice(-4), said])}\n`);
    expect([seen(t.tree()).buttons.includes("Not now"), count(CARD_WORDS)]).toEqual([true, 1]);
  });

  it("a card said before a friend's ring is not said again after it", async () => {
    const t = await app(platform);
    await t.publish({ type: "talk.request.received", request: CARD });
    await t.draw();
    t.answers[`GET ${PATHS.talkRequests}`] = () => ({ items: [CARD] });
    t.answers[`GET ${PATHS.talkRequests}/${CARD.id}`] = () => CARD;
    await t.ring();
    await t.publish(callEvent("call.cancelled") as never);
    await t.press("Close");
    await t.pass(8000);
    await t.draw();
    process.stdout.write(`AFTER ${platform} ${JSON.stringify([t.practice.answer.snapshot(), t.sent.slice(-4), said])}\n`);
    expect([seen(t.tree()).buttons.includes("Not now"), count(CARD_WORDS)]).toEqual([true, 1]);
  });

  it("the panel over the card: what is said when it opens and closes", async () => {
    const t = await app(platform);
    await t.publish({ type: "talk.request.received", request: CARD });
    await t.pass(1500);
    await t.draw();
    await t.press("Report or block");
    const before = said.length;
    expect(back.at(-1)?.()).toBe(true);
    await t.draw();
    await t.draw();
    process.stdout.write(`PANEL ${platform} ${JSON.stringify([said.slice(0, before), said.slice(before)])}\n`);
    expect(seen(t.tree()).buttons).toContain("Not now");
  });

  it("the practice call after the yes: what is said and what is a live region", async () => {
    const t = await app(platform);
    t.answers[`POST ${PATHS.talkRequestAction(CARD.id)} accept`] = () => ACCEPTED;
    await t.publish({ type: "talk.request.received", request: CARD });
    await t.pass(1500);
    await t.draw();
    await t.press("Yes, start the call");
    await t.draw();
    process.stdout.write(`YES ${platform} ${JSON.stringify([said, seen(t.tree()).live, seen(t.tree()).words])}\n`);
  });
});

// ---- An ending that comes under a friend's ring (screens design, section 9 point 2: "the ending shows once the ring was
// declined or ran out; if A accepted the ring, silent"). Older than P7c: `otherCallSlot` calls the ring's own ended screen "talking".
it.each(["call.cancelled", "call.expired"] as const)("OPEN: closed under a ring that then goes by %s: the ending shows", async (how) => {
  const t = await app("ios");
  t.practice.ask(CHOICE as never);
  await t.draw();
  await t.ring();
  await t.publish({ type: "talk.request.updated", request: { ...MINE, status: "closed" } });
  expect(t.practice.snapshot().phase).toBe("noCall");
  await t.publish(callEvent(how) as never);
  if (how !== "call.expired") await t.press("Close"); // an expired ring has no screen of its own
  expect(words(reachable(t.tree()))).toContain("No practice call this time. sam may be busy.");
});
