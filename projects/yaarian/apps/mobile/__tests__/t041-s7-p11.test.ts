// T-041 S7 P11: the time of a practice call: its length at the beginning, two minutes before the end, and the end.
import * as React from "react";
import { ScrollView } from "react-native";

import type { PracticeCallApi, PracticeCallView } from "../src/calls/callApi";
import { CallController, NEARLY_OVER_MS, TWO_MINUTES_MS } from "../src/calls/CallController";
import { CallLayer } from "../src/ui/CallLayer";
import { Button, Notice } from "../src/ui/kit";
import { CallOverlay } from "../src/ui/CallOverlay";
import { callOverlayModel, type CallOverlayModel } from "../src/viewmodel/callUi";
import { CONNECTED_STATE, FakeApi, FakeClock, FakeMedia, elapse, endedEvent, settle } from "../test-support/callFakes";
import { CALL_ID, FRIEND, ME } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
const mockSaid: (string | null)[] = [];
jest.mock("../src/ui/useSpoken", () => ({ useSpoken: (text: string | null) => void mockSaid.push(text) }));
const mockRuntime: { current: unknown } = { current: null };
jest.mock("../src/calls/callScope", () => ({ callRuntimeFor: () => mockRuntime.current }));

const REQUEST_ID = `treq_${"T".repeat(22)}`;
const MINUTE = 60_000;
/** A call of `minutes`, dated long before the phone's clock: the two are never compared. */
const callOf = (minutes: number) =>
  ({
    id: CALL_ID, kind: "practice", requestId: REQUEST_ID, caller: FRIEND, callee: ME, language: "ur", state: "accepted",
    createdAt: "2020-01-01T00:00:00.000Z", endsAt: new Date(Date.parse("2020-01-01T00:00:00.000Z") + minutes * MINUTE).toISOString(),
  }) as PracticeCallView["call"];

async function world(minutes = 30) {
  const log: string[] = [];
  const clock = new FakeClock();
  const media = new FakeMedia(log);
  const api = new FakeApi(log, { mode: "manual", now: clock.now });
  const never = () => new Promise<never>(() => undefined);
  const practiceApi: PracticeCallApi = { accept: never, get: never, end: never };
  const controller = new CallController({ api: api as never, practiceApi, selfId: ME, now: clock.now, setTimer: clock.setTimer, media, acceptEnabled: true, blockPeer: never });
  const model = () => callOverlayModel(controller.snapshot(), { peerLabel: "sam", acceptEnabled: true });
  controller.joinPractice({ call: callOf(minutes), request: { id: REQUEST_ID, requester: FRIEND, recipient: ME }, peerName: "sam", onConnected: () => undefined, onOver: () => undefined });
  const connect = async () => {
    media.joins[0]!.resolve(media.handle(CONNECTED_STATE));
    await settle();
  };
  const hangUp = () => controller.hangUp(controller.snapshot().gen, controller.snapshot().callId);
  return { clock, controller, model, connect, hangUp };
}

const LENGTH = "This call ends by itself after 30 minutes.";
const TWO = "About two minutes left.";
const OVER = "The time for this call is over.";

describe("what is said of the time", () => {
  it("the length from the server's two times once we are in the room, nothing before", async () => {
    const t = await world(45);
    expect(t.model()!.time).toBeNull();
    await t.connect();
    expect(t.model()!.time).toBe("This call ends by itself after 45 minutes.");
  });

  it("two minutes before the end by what the app has seen, and the screen is told", async () => {
    const t = await world();
    await elapse(t.clock, 5_000);
    await t.connect();
    const changed = jest.fn();
    t.controller.subscribe(changed);
    await elapse(t.clock, 30 * MINUTE - TWO_MINUTES_MS - 5_001);
    expect([t.model()!.time, changed.mock.calls.length]).toEqual([LENGTH, 0]);
    await elapse(t.clock, 1);
    expect([t.model()!.time, changed.mock.calls.length, TWO_MINUTES_MS]).toEqual([TWO, 1, 2 * MINUTE]);
  });

  it("nothing about two minutes in a call that is no longer than that, or after it was ended", async () => {
    const short = await world(2);
    await short.connect();
    await elapse(short.clock, 1_000);
    expect(short.model()!.time).toBe("This call ends by itself after 2 minutes.");
    const left = await world();
    await left.connect();
    left.hangUp();
    const changed = jest.fn();
    left.controller.subscribe(changed);
    await elapse(left.clock, 30 * MINUTE);
    expect([changed.mock.calls.length, left.model()!.time]).toEqual([0, null]);
  });

  it.each([
    ["by the server with the length nearly used up", 30 * MINUTE - NEARLY_OVER_MS, OVER],
    ["by the server a moment before that", 30 * MINUTE - NEARLY_OVER_MS - 1, "The call ended."],
    ["by the server at minute 5, as when the other hangs up", 5 * MINUTE, "The call ended."],
  ])("ended %s", async (_name, after, text) => {
    const t = await world();
    await t.connect();
    await elapse(t.clock, after);
    t.controller.handleEvent(endedEvent());
    expect([t.model()!.status, t.model()!.time, NEARLY_OVER_MS]).toEqual([text, null, MINUTE]);
  });

  it("our own hang-up at the very end is not the time", async () => {
    const t = await world();
    await t.connect();
    await elapse(t.clock, 30 * MINUTE - 1_000);
    t.hangUp();
    expect(t.model()!.status).toBe("The call ended.");
  });
});

type Element = React.ReactElement<Record<string, unknown>>;
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!React.isValidElement(node)) return [];
  const element = node as Element;
  return [element, ...elements(element.props.children)];
}

describe("the call's screen", () => {
  const model: CallOverlayModel = { gen: 1, callId: CALL_ID, peerId: FRIEND, title: "sam", status: "On a call with sam", note: null, showSafety: false, actions: [{ key: "hangup", label: "End call", kind: "danger" }] };
  const tree = (shown: CallOverlayModel) => elements(CallOverlay({ model: shown, onAction: () => undefined, safety: "safety", notices: "the box" }));

  it("scrolls for a practice call, with End call outside the scrolling part and the time read out", () => {
    const practice = tree({ ...model, time: LENGTH });
    const scroll = practice.find((element) => element.type === ScrollView)!;
    expect(elements(scroll.props.children).filter((element) => element.type === Button)).toHaveLength(0);
    expect(practice.filter((element) => element.type === Button)).toHaveLength(1);
    expect(elements(scroll.props.children).find((element) => element.type === Notice && element.props.text === LENGTH)!.props.live).toBe(true);
    expect(scroll.props.children).toEqual(expect.arrayContaining(["safety", "the box"]));
  });

  // Until T-053 S9c a friend's call did not scroll. It does now, as a practice call does: the report form with its field
  // did not fit at large type or above a keyboard (F-T-053-45).
  it("scrolls the same way for a friend's call, with End call outside the scrolling part", () => {
    const friend = tree(model);
    const scroll = friend.find((element) => element.type === ScrollView)!;
    expect(elements(scroll.props.children).filter((element) => element.type === Button)).toHaveLength(0);
    expect(friend.filter((element) => element.type === Button)).toHaveLength(1);
    expect(scroll.props.children).toEqual(expect.arrayContaining(["safety", "the box"]));
  });
});

it("the call's screen hands the length and then the last two minutes to the one helper that says each once", async () => {
  const t = await world();
  mockRuntime.current = { controller: t.controller, peerName: () => "sam", acceptEnabled: true };
  const layer = mountShimmed(CallLayer, {
    scope: { owned: () => null }, api: {}, friends: [], selfId: ME, appState: { addEventListener: () => ({ remove: () => undefined }) },
  } as never);
  const heard = () => {
    mockSaid.length = 0;
    layer.render();
    return [...mockSaid]; // the status, then the time
  };
  await t.connect();
  expect(heard()[1]).toBe(LENGTH);
  await elapse(t.clock, 30 * MINUTE - TWO_MINUTES_MS);
  expect(heard()[1]).toBe(TWO);
  t.hangUp();
  expect(heard()).toEqual(["The call ended.", null]);
});
