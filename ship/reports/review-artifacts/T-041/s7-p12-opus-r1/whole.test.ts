// Review of T-041 S7 P8b, P11, P10b at 6edba0a5: the whole signed-in app, the real practice object, call controller and
// screens, on a stand-in server. A name that begins with OPEN is a case the code does not hold.
import * as React from "react";
import { AccessibilityInfo, BackHandler, Keyboard, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { PATHS } from "../src/api/endpoints";
import { ApiError } from "../src/api/errors";
import { callRuntimeFor } from "../src/calls/callScope";
import { EventBus } from "../src/events/bus";
import { practiceRuntimeFor } from "../src/practice/practiceScope";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { req } from "../test-support/askHarness";
import { callEvent, FRIEND, FRIENDSHIP, incoming, ringing } from "../test-support/callFakes";
import { ME } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";
import { buttons, flat, live, mount, reachable, styleOf, textOf, words, type Host } from "./mini";

const mockSwitch = { on: true };
jest.mock("react", () => (jest.requireActual("./mini") as typeof import("./mini")).miniReact(jest.requireActual("react")));
jest.mock("../src/calls/rollout", () =>
  Object.defineProperty({ ...jest.requireActual<object>("../src/calls/rollout") }, "PRACTICE_SCREENS_ENABLED", { get: () => mockSwitch.on }),
);
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
/** The phone's microphone question: "yes" at once unless a test holds it. */
const mockMicrophone: { ask: () => Promise<boolean> } = { ask: () => Promise.resolve(true) };
jest.mock("../src/practice/microphone", () => ({ createMicrophone: () => () => mockMicrophone.ask() }));

const OTHER = "acct_EEEEEEEEEEEEEEEEEEEEEE";
const CARD = req({ id: `treq_${"U".repeat(22)}`, requester: OTHER as never, recipient: ME });
const ASKS = "kite_runner asks for a practice call";
const LINK = "Report or block";

const os = Platform.OS;
let said: string[] = [];
let back: (() => boolean)[] = [];
beforeEach(() => {
  mockSwitch.on = true;
  mockMicrophone.ask = () => Promise.resolve(true);
  jest.useFakeTimers({ now: Date.parse("2026-12-16T12:00:00.000Z") });
  said = [];
  back = [];
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
  jest.spyOn(Keyboard, "dismiss").mockImplementation(() => undefined);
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
  };
  const sent: string[] = [];
  let answerBlock: (failure?: Error) => void = () => undefined;
  let answerReport: (failure?: Error) => void = () => undefined;
  const block = jest.fn((_body: object) => new Promise<void>((resolve, reject) => (answerBlock = (f) => (f ? reject(f) : resolve()))));
  const report = jest.fn((_body: object) => new Promise<void>((resolve, reject) => (answerReport = (f) => (f ? reject(f) : resolve()))));
  const api: any = {
    forSession: () => api, block, report,
    listFriends: () => Promise.resolve({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "sam", createdAt: "2026-12-01T00:00:00.000Z" }] }),
    getCatalog: () => Promise.resolve({ interests: ["music"], languages: ["ur", "en"] }),
    getMyProfile: () => Promise.resolve({ accountId: ME, handle: "me", interests: ["music"], languages: ["ur", "en"] }),
    getProfile: () => Promise.resolve({ handle: "kite_runner" }),
    listMessages: () => Promise.resolve({ items: [] }),
    listFriendRequests: () => Promise.resolve({ items: [] }),
    discover: () => Promise.resolve({ items: [{ accountId: OTHER, handle: "kite_runner", languages: ["ur"], interests: [] }], nextCursor: null }),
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
  const element = React.createElement(SignedInApp as any, { api, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope, environment: null });
  const m = mount(element, [View, Text, Pressable, ScrollView, TextInput]);
  m.render();
  await turns();
  const calls = callRuntimeFor(scope, { selfId: ME, environment: null })!;
  const practice = practiceRuntimeFor(scope, { selfId: ME, calls });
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
  const ring = () => publish(ringing(incoming({ now: Date.now } as never)) as never);
  const arrive = async () => { await publish({ type: "talk.request.received", request: CARD }); await pass(1500); };
  const settleBlock = async (f?: Error) => { answerBlock(f); await turns(); return draw(); };
  const settleReport = async (f?: Error) => { answerReport(f); await turns(); return draw(); };
  await draw();
  const seen = () => words(reachable(tree));
  const offered = () => buttons(reachable(tree));
  return { answers, sent, scope, calls, practice, draw, pass, publish, press, ring, arrive, block, report, settleBlock, settleReport, seen, offered, tree: () => tree };
}
type App = Awaited<ReturnType<typeof app>>;
const accepts = (t: App) => t.sent.filter((line) => line.endsWith("accept"));

describe.each(["ios", "android"] as const)("on %s", (platform) => {
  it("the panel: whose it is, what can be reached, nothing under it, Close brings the card back", async () => {
    const t = await app(platform);
    await t.arrive();
    expect(t.seen()).toContain(ASKS);
    await t.press(LINK);
    await t.pass(1_000);
    expect(t.seen()).toEqual(["kite_runner", "Report", "Block", "Close"]);
    expect(t.offered()).toEqual(["Report", "Block", "Close"]);
    expect(back).toHaveLength(1);
    expect(back[0]!()).toBe(true);
    await t.draw();
    expect(t.seen()).toContain(ASKS);
  });

  it("Block: goes out once; card, yes and join gone from the tap on; closes on the server's yes", async () => {
    const t = await app(platform);
    await t.arrive();
    await t.press(LINK);
    await t.pass(1_000);
    await t.press("Block");
    expect(t.block.mock.calls).toEqual([[{ accountId: OTHER }]]);
    await t.publish({ type: "talk.request.updated", request: CARD }); // a late word of the server: still pending
    await t.press("Close");
    expect(t.seen()).not.toContain(ASKS);
    await t.settleBlock();
    await t.publish({ type: "talk.request.received", request: { ...CARD, id: `treq_${"V".repeat(22)}` } });
    expect(t.seen()).not.toContain(ASKS);
    expect(accepts(t)).toEqual([]);
    expect(safetyOutboxFor(t.scope)!.getSnapshot()).toEqual([]);
  });

  it("a yes on its way, then the block from the panel of the same person cannot be reached: Connecting is on top", async () => {
    const t = await app(platform);
    await t.arrive();
    await t.press("Yes, start the call");
    expect(t.offered()).toEqual(["Cancel"]);
  });

  it("Block, then a friend rings, the app's request ends, the server refuses: it is said afterwards", async () => {
    const t = await app(platform);
    await t.arrive();
    await t.press(LINK);
    await t.pass(1_000);
    await t.press("Block");
    await t.ring();
    expect(t.seen()).toContain("sam is calling you");
    expect(t.offered()).not.toContain("Block kite_runner");
    said = [];
    await t.publish({ type: "talk.request.updated", request: { ...CARD, status: "closed" } });
    await t.settleBlock(new ApiError("internal", 500));
    expect(said).toEqual([]); // nothing over the friend's ring
    await t.publish(callEvent("call.cancelled") as never);
    await t.press("Close");
    expect(t.seen().join(" ")).toMatch(/We don't know if this person is blocked/);
    await t.press("Close");
    expect(t.seen().join(" ")).toMatch(/kite_runner/); // the box names them
    expect(safetyOutboxFor(t.scope)!.getSnapshot()).toHaveLength(1);
    expect(t.seen()).not.toContain(ASKS);
  });

  it("a report whose answer comes after Close: a failure lies in the box, never lost", async () => {
    const t = await app(platform);
    await t.arrive();
    await t.press(LINK);
    await t.pass(1_000);
    await t.press("Report");
    await t.press("Spam or scam");
    await t.press("Send report");
    await t.press("Close");
    await t.settleReport(new ApiError("internal", 500));
    expect(t.report).toHaveBeenCalledTimes(1);
    expect(safetyOutboxFor(t.scope)!.getSnapshot()).toHaveLength(1);
    expect(t.offered()).toContain("Try again");
  });

  it("nothing of a report or a block goes to a talk request of the asker", async () => {
    const t = await app(platform);
    await t.arrive();
    await t.press(LINK);
    await t.pass(1_000);
    await t.press("Report");
    await t.press("Harassment");
    await t.press("Send report");
    await t.settleReport();
    await t.press("Block");
    await t.settleBlock();
    expect(t.sent.filter((line) => !line.startsWith("GET"))).toEqual([]);
  });

  it("the chat below keeps its text and is out of reach", async () => {
    const t = await app(platform);
    await t.press("sam");
    const field = () => flat(t.tree()).find((h) => h.props.accessibilityLabel === "Message")!;
    field().props.onChangeText("half a sent");
    await t.draw();
    await t.arrive();
    await t.press(LINK);
    await t.pass(1_000);
    expect(t.offered()).toEqual(["Report", "Block", "Close"]);
    await t.press("Close");
    expect(field().props.value).toBe("half a sent");
  });
});

it("OPEN: the request's length ends while the panel is open and no event comes: Close draws no card that may be dead", async () => {
  const t = await app();
  await t.arrive(); // 1.5 s
  t.answers[`GET ${PATHS.talkRequest(CARD.id)}`] = () => ({ ...CARD, status: "closed" });
  await t.press(LINK);
  await t.pass(59_000); // 60.5 s of its 60 s are over; the machine reads it at 62 s
  await t.press("Close");
  const drawn = t.seen().includes(ASKS);
  await t.pass(3_000);
  process.stdout.write(`${JSON.stringify({ drawn, afterRead: t.seen().includes(ASKS) })}\n`);
  expect(drawn).toBe(false);
});

it("OPEN: everything on the panel that can be pressed is 48 high", async () => {
  const t = await app();
  await t.arrive();
  await t.press(LINK);
  await t.press("Report");
  const low = reachable(t.tree()).filter((h) => typeof h.props.onPress === "function" && !((styleOf(h).minHeight as number) >= 48)).map((h) => [textOf(h), styleOf(h).minHeight ?? null]);
  process.stdout.write(`${JSON.stringify(low)}\n`);
  expect(low).toEqual([]);
});

it("a yes that waits for the microphone question is dropped when the panel opens, also after Close", async () => {
  let allow: (yes: boolean) => void = () => undefined;
  mockMicrophone.ask = () => new Promise((done) => (allow = done));
  const t = await app();
  await t.arrive();
  await t.press("Yes, start the call");
  await t.press(LINK);
  allow(true);
  await turns();
  await t.draw();
  expect(accepts(t)).toEqual([]);
  await t.press("Close");
  expect([accepts(t).length, t.seen().includes(ASKS)]).toEqual([0, true]);
});

it("the block goes out though the session ends or the request ends right after the tap", async () => {
  const t = await app();
  await t.arrive();
  await t.press(LINK);
  await t.pass(1_000);
  await t.press("Block");
  await t.publish({ type: "talk.request.updated", request: { ...CARD, status: "closed" } });
  t.scope.close();
  await t.settleBlock();
  expect(t.block).toHaveBeenCalledTimes(1);
});

it("P8b: from a tap on a found profile to the waiting screen, and Cancel back to that profile", async () => {
  const t = await app();
  await t.press("Find friends");
  await t.press("ur");
  await t.press("Browse");
  const row = reachable(t.tree()).find((h) => typeof h.props.onPress === "function" && textOf(h).startsWith("kite_runner"))!;
  row.props.onPress();
  await t.draw();
  process.stdout.write(`${JSON.stringify(t.offered())}\n`);
  await t.press("Would you like to practise speaking Urdu together?");
  await t.press("Ask for a practice call");
  expect(t.sent).toContain(`POST ${PATHS.talkRequests}`);
  expect(t.seen()).toEqual(["Sending your request…", "Cancel"]);
  await t.press("Cancel");
  expect(t.seen()).toContain("kite_runner");
});

it("the second tap of a quick double tap on the link blocks nobody; a second panel waits its own second", async () => {
  const t = await app();
  await t.arrive();
  for (let round = 0; round < 2; round += 1) {
    await t.press(LINK);
    await t.press("Block"); // no time has passed since the panel came
    await t.pass(500);
    await t.press("Block");
    expect(t.block).toHaveBeenCalledTimes(0);
    await t.press("Close");
    await t.pass(1_500);
  }
  await t.press(LINK);
  await t.pass(1_000);
  await t.press("Block");
  expect(t.block).toHaveBeenCalledTimes(1);
});

it("the profile's own Block acts at the first tap, as before", async () => {
  const t = await app();
  await t.press("Find friends");
  await t.press("ur");
  await t.press("Browse");
  reachable(t.tree()).find((h) => typeof h.props.onPress === "function" && textOf(h).startsWith("kite_runner"))!.props.onPress();
  await t.draw();
  await t.press("Block");
  expect(t.block).toHaveBeenCalledTimes(1);
});

describe("P10c: covers one after the other and at once, on the drawn app", () => {
  const path = `GET ${PATHS.talkRequest(CARD.id)}`;
  const closed = (t: App) => { t.answers[path] = () => ({ ...CARD, status: "closed" }); };
  const cancelRing = (t: App) => t.publish(callEvent("call.cancelled") as never);

  it("panel, a friend's ring over it, the ring ends after the length, Close", async () => {
    const t = await app();
    await t.arrive();
    closed(t);
    await t.press(LINK);
    await t.pass(50_000);
    await t.ring();
    await t.pass(8_800);
    await cancelRing(t);
    t.answers[path] = () => new Promise(() => undefined); // the read under the panel hangs
    if (t.offered().includes("Close") && !t.offered().includes("Block")) await t.press("Close");
    if (t.offered().includes("Block")) await t.press("Close");
    expect(t.seen()).not.toContain(ASKS);
  });

  it("panel, app in the back and to the front, Close by Android's back button", async () => {
    const t = await app("android");
    await t.arrive();
    await t.press(LINK);
    await t.pass(59_000);
    t.answers[path] = () => new Promise(() => undefined);
    t.practice!.foreground();
    back.at(-1)!();
    await t.draw();
    expect(t.seen()).not.toContain(ASKS);
  });

  it("a request still in its time is drawn at once after Close, also a second time", async () => {
    const t = await app();
    await t.arrive();
    for (let round = 0; round < 2; round += 1) {
      await t.press(LINK);
      await t.pass(10_000);
      await t.press("Close");
      expect(t.seen()).toContain(ASKS);
      await t.pass(1_500);
    }
  });

  it("past its length but still open on the server: hidden for the read only, then drawn, and yes works", async () => {
    const t = await app();
    await t.arrive();
    t.answers[path] = () => CARD;
    await t.press(LINK);
    await t.pass(59_000);
    await t.press("Close");
    await t.pass(500);
    expect(t.seen()).toContain(ASKS);
    await t.pass(1_500);
    await t.press("Yes, start the call");
    expect(accepts(t)).toHaveLength(1);
  });

  it("the second person's card behind the panel's: the first ends, its own length passes, Close", async () => {
    const t = await app();
    const second = { ...CARD, id: `treq_${"W".repeat(22)}` };
    await t.arrive();
    await t.publish({ type: "talk.request.received", request: second });
    await t.press(LINK);
    await t.publish({ type: "talk.request.updated", request: { ...CARD, status: "closed" } });
    await t.pass(59_600);
    await t.press("Close");
    expect(t.seen()).not.toContain(ASKS);
  });

  it("a block that worked closes the panel; a card of another person afterwards is seen, not taken for covered", async () => {
    const t = await app();
    await t.arrive();
    await t.press(LINK);
    await t.pass(1_000);
    await t.press("Block");
    await t.settleBlock();
    expect(t.offered()).not.toContain("Close");
    await t.publish({ type: "talk.request.received", request: { ...CARD, id: `treq_${"X".repeat(22)}`, requester: FRIEND } });
    await t.pass(1_500);
    expect(t.seen()).toContain(ASKS);
  });
});

it("what is live on Android when the panel opens and when a report is taken", async () => {
  const t = await app("android");
  await t.arrive();
  await t.press(LINK);
  await t.press("Report");
  await t.press("Harassment");
  await t.press("Send report");
  await t.settleReport();
  expect(live(reachable(t.tree()))).toContain("Thanks, we received your report.");
});

it("switched off: no practice object, no read, no word, today's screens", async () => {
  mockSwitch.on = false;
  const t = await app();
  expect(t.practice).toBeNull();
  await t.publish({ type: "talk.request.received", request: CARD });
  await t.pass(3_000);
  expect(t.sent).toEqual([]);
  expect(said).toEqual([]);
  expect(t.offered()).toEqual(expect.arrayContaining(["Friends", "Find friends", "Requests", "Settings"]));
  for (const tab of ["Find friends", "Requests", "Settings", "Friends"]) {
    await t.press(tab);
    expect(t.seen().join(" ")).not.toMatch(/practice/i);
  }
});
