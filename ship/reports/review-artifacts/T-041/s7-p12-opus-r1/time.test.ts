// Review of T-041 S7 P11 at 6edba0a5: the drawn call screen with the real controller, the real `useSpoken`, both phones.
// A name that begins with OPEN is a case the code does not hold.
import * as React from "react";
import { AccessibilityInfo, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";

import type { PracticeCallApi, PracticeCallView } from "../src/calls/callApi";
import { CallController } from "../src/calls/CallController";
import { CallLayer } from "../src/ui/CallLayer";
import { CONNECTED_STATE, FakeApi, FakeClock, FakeMedia, elapse, endedEvent, settle } from "../test-support/callFakes";
import { CALL_ID, FRIEND, ME } from "../test-support/fixtures";
import { buttons, live, mount, reachable, styleOf, words, type Host } from "./mini";

jest.mock("react", () => (jest.requireActual("./mini") as typeof import("./mini")).miniReact(jest.requireActual("react")));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
const mockRuntime: { current: unknown } = { current: null };
jest.mock("../src/calls/callScope", () => ({ callRuntimeFor: () => mockRuntime.current }));

const REQUEST_ID = `treq_${"T".repeat(22)}`;
const MINUTE = 60_000;
const START = "2020-01-01T00:00:00.000Z";
const LENGTH = "This call ends by itself after 30 minutes.";
const TWO = "About two minutes left.";
const OVER = "The time for this call is over.";
const os = Platform.OS;
let said: string[] = [];
beforeEach(() => {
  said = [];
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
});
afterEach(() => { Platform.OS = os; jest.restoreAllMocks(); });

async function world(platform: "ios" | "android") {
  Platform.OS = platform as never;
  const log: string[] = [];
  const clock = new FakeClock();
  const media = new FakeMedia(log);
  const api = new FakeApi(log, { mode: "manual", now: clock.now });
  const never = () => new Promise<never>(() => undefined);
  const practiceApi: PracticeCallApi = { accept: never, get: never, end: never };
  /** The timers of a phone whose app lies in the back: kept, and run when it comes to the front (Android). */
  let paused = false;
  let held: (() => void)[] = [];
  const setTimer = (run: () => void, ms: number) => clock.setTimer(() => (paused ? void held.push(run) : run()), ms);
  const controller = new CallController({ api: api as never, practiceApi, selfId: ME, now: clock.now, setTimer, media, acceptEnabled: true, blockPeer: never });
  const call = { id: CALL_ID, kind: "practice", requestId: REQUEST_ID, caller: FRIEND, callee: ME, language: "ur", state: "accepted", createdAt: START, endsAt: new Date(Date.parse(START) + 30 * MINUTE).toISOString() } as PracticeCallView["call"];
  controller.joinPractice({ call, request: { id: REQUEST_ID, requester: FRIEND, recipient: ME }, peerName: "sam", onConnected: () => undefined, onOver: () => undefined });
  mockRuntime.current = { controller, peerName: () => "sam", acceptEnabled: true };
  const element = React.createElement(CallLayer as any, { scope: { owned: () => null }, api: {}, friends: [], selfId: ME, environment: null, appState: { addEventListener: () => ({ remove: () => undefined }) } });
  const m = mount(element, [View, Text, Pressable, ScrollView, TextInput]);
  let tree: Host[] = m.render();
  const draw = () => (tree = m.render());
  const handle = media.handle(CONNECTED_STATE);
  const connect = async () => { media.joins[0]!.resolve(handle); await settle(); draw(); };
  const back = () => { paused = true; };
  const front = () => { paused = false; for (const run of held) run(); held = []; draw(); };
  const seen = () => words(reachable(tree));
  return { clock, controller, handle, connect, draw, back, front, seen, tree: () => tree };
}

describe.each(["ios", "android"] as const)("on %s", (platform) => {
  it("length, two minutes, end: each said once", async () => {
    const t = await world(platform);
    expect(t.seen()).not.toContain(LENGTH);
    await t.connect();
    expect(t.seen()).toContain(LENGTH);
    await elapse(t.clock, 28 * MINUTE - 1);
    t.draw();
    expect(t.seen()).not.toContain(TWO);
    await elapse(t.clock, 1);
    t.draw();
    t.draw();
    expect([t.seen().includes(TWO), t.seen().includes(LENGTH)]).toEqual([true, false]);
    if (platform === "android") expect(live(reachable(t.tree()))).toContain(TWO);
    await elapse(t.clock, 2 * MINUTE);
    t.controller.handleEvent(endedEvent());
    t.draw();
    expect(t.seen()).toContain(OVER);
    if (platform === "android") expect(live(reachable(t.tree()))).toContain(OVER);
    else for (const text of [LENGTH, TWO, OVER]) expect(said.filter((one) => one === text)).toHaveLength(1);
    expect(buttons(reachable(t.tree()))).toContain("Close");
  });
});

it("OPEN (Android): timers rest while the app lies in the back; back at the front 10 s before the end it does not say two minutes", async () => {
  const t = await world("android");
  await t.connect();
  t.back();
  await elapse(t.clock, 30 * MINUTE - 10_000);
  t.front();
  process.stdout.write(`${JSON.stringify({ tenSecondsLeft: t.seen() })}\n`);
  expect(t.seen()).not.toContain(TWO);
});

it("OPEN: the server closes the room at the end of the time and the phone hears that before the event", async () => {
  const t = await world("ios");
  await t.connect();
  await elapse(t.clock, 30 * MINUTE);
  t.handle.change({ ...CONNECTED_STATE, roomConnected: false });
  await settle();
  t.controller.handleEvent(endedEvent()); // a moment later: it changes nothing any more
  t.draw();
  process.stdout.write(`${JSON.stringify({ roomFirst: t.seen() })}\n`);
  expect(t.seen()).toContain(OVER);
});

it("where End call lies: distance from the lower edge and whether the screen knows the safe area", async () => {
  const t = await world("android");
  await t.connect();
  const overlay = t.tree()[0]!;
  process.stdout.write(`${JSON.stringify({ host: overlay.name, style: styleOf(overlay) })}\n`);
});
