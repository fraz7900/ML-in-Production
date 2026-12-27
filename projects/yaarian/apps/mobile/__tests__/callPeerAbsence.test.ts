import type { Call } from "@yaarian/shared";

import { RoomTokenError } from "../src/calls/callApi";
import type { CallSnapshot, MediaState } from "../src/calls/callTypes";
import { CallOverlay } from "../src/ui/CallOverlay";
import { callOverlayModel } from "../src/viewmodel/callUi";
import { CONNECTED_STATE, blockEvent, callEvent, endedEvent, makeHarness, ringingOutgoing, settle, view, FRIEND, type FakeHandle, type Harness } from "../test-support/callFakes";

const PRESENT = CONNECTED_STATE;
const ABSENT: MediaState = { ...CONNECTED_STATE, peerPresent: false };

const ON_CALL = "On a call with Sana";
const NOT_YET = "Waiting for Sana…";
const GONE = "Sana is not connected. Waiting…";
const ENDED_ABSENT = "Sana is not connected. The call ended.";
const ENDED = "The call ended.";

const text = (snapshot: CallSnapshot): string | undefined => callOverlayModel(snapshot, { peerLabel: "Sana", acceptEnabled: true })?.status;
const status = (h: Harness) => text(h.controller.snapshot());

async function active(initial: MediaState): Promise<{ h: Harness; room: FakeHandle; call: Call; seen: (string | undefined)[] }> {
  const h = makeHarness();
  const seen: (string | undefined)[] = [];
  h.controller.subscribe((snapshot) => seen.push(text(snapshot)));
  const { call } = await ringingOutgoing(h);
  h.controller.handleEvent(callEvent("call.accepted"));
  await settle();
  const room = h.media.handle(initial);
  h.media.joins[0]!.resolve(room);
  await settle();
  return { h, room, call, seen };
}

const remoteEnd = (h: Harness) => h.controller.handleEvent(endedEvent());

describe("T-041 S4e: what the app says when the other person is not in the call", () => {
  test("somebody already there when we connect: on a call at once, never a waiting text, no timer", async () => {
    const { h, seen } = await active(PRESENT);
    expect(status(h)).toBe(ON_CALL);
    expect(seen).not.toContain(NOT_YET);
    expect(h.clock.pendingTimers()).toBe(0);
  });

  test("not there yet: waiting from the start, also without our publication, until they arrive", async () => {
    const { h, room, seen } = await active(ABSENT);
    expect(seen).not.toContain(ON_CALL); // not even in the first `active` snapshot
    room.change({ ...ABSENT, publication: null });
    h.clock.advance(25_000);
    expect(status(h)).toBe(NOT_YET);
    room.change(PRESENT);
    expect(status(h)).toBe(ON_CALL);
  });

  test("somebody who leaves while we are still subscribing is noticed", async () => {
    const h = makeHarness();
    await ringingOutgoing(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    await settle();
    const room = h.media.handle(PRESENT);
    h.controller.subscribe((snapshot) => (snapshot.phase === "active" && snapshot.peerAbsence === null ? room.setSilently(ABSENT) : undefined));
    h.media.joins[0]!.resolve(room);
    await settle();
    h.clock.advance(2_000);
    expect(status(h)).toBe(GONE);
  });

  test("gone for under 2 s changes nothing; at 2 s the text changes and subscribers are told; back again reads as before", async () => {
    const { h, room, seen } = await active(PRESENT);
    room.change(ABSENT);
    h.clock.advance(1_999);
    expect(status(h)).toBe(ON_CALL);
    room.change(PRESENT);
    room.change(ABSENT);
    h.clock.advance(1_000);
    expect(status(h)).toBe(ON_CALL); // the first absence's timer went with their return
    room.change(PRESENT);
    h.clock.advance(60_000);
    expect(seen).not.toContain(GONE);

    room.change(ABSENT);
    room.change({ ...ABSENT }); // a second notification (mute, publication) does not restart the 2 s
    h.clock.advance(1_000);
    room.change({ ...ABSENT });
    h.clock.advance(1_000);
    expect(seen.at(-1)).toBe(GONE);
    room.change(PRESENT);
    expect(status(h)).toBe(ON_CALL);
    room.change(ABSENT);
    expect(status(h)).toBe(ON_CALL); // a new 2 s
    h.clock.advance(2_000);
    expect(status(h)).toBe(GONE);
  });

  test.each([
    ["never there", ABSENT, 19_999, ENDED],
    ["never there", ABSENT, 20_000, ENDED_ABSENT],
    ["left", PRESENT, 19_999, ENDED],
    ["left", PRESENT, 20_000, ENDED_ABSENT],
  ] as const)("an end by itself, %s, after %s ms of %s reads %s", async (name, initial, waited, expected) => {
    const { h, room } = await active(initial);
    if (name === "left") room.change(ABSENT);
    h.clock.advance(waited);
    remoteEnd(h);
    expect(status(h)).toBe(expected);
    expect(h.clock.pendingTimers()).toBe(0);
  });

  test("an end learned from a read says the same", async () => {
    const { h, call } = await active(ABSENT);
    h.clock.advance(31_000);
    h.controller.refresh();
    h.api.last("get").resolve(view({ ...call, state: "ended" }));
    await settle();
    expect(status(h)).toBe(ENDED_ABSENT);
  });

  test("a later mute or publication notice does not restart the 20 s", async () => {
    const { h, room } = await active(ABSENT);
    h.clock.advance(15_000);
    room.change({ ...ABSENT, publication: null });
    h.clock.advance(5_000);
    remoteEnd(h);
    expect(status(h)).toBe(ENDED_ABSENT);
  });

  test("a return starts the 20 s again", async () => {
    const { h, room } = await active(PRESENT);
    room.change(ABSENT);
    h.clock.advance(15_000);
    room.change(PRESENT);
    room.change(ABSENT);
    h.clock.advance(10_000);
    remoteEnd(h);
    expect(status(h)).toBe(ENDED);
  });

  test("the other person's block or hang-up after 1 s reads exactly as an end with nobody gone", async () => {
    const { h, room } = await active(PRESENT);
    room.change(ABSENT); // both a block and a hang-up reach us as their leaving, then `call.ended`
    h.clock.advance(1_000);
    remoteEnd(h);
    expect(status(h)).toBe(ENDED);
    expect(h.clock.pendingTimers()).toBe(0);
  });

  test("our own end never names the absence: hang-up, our block, sign-out", async () => {
    const hung = await active(ABSENT);
    hung.h.clock.advance(60_000);
    hung.h.controller.hangUp(hung.h.controller.snapshot().gen, hung.h.controller.snapshot().callId);
    expect(status(hung.h)).toBe(ENDED);

    const blocked = await active(ABSENT);
    blocked.h.clock.advance(60_000);
    blocked.h.controller.handleEvent(blockEvent(FRIEND));
    expect(status(blocked.h)).toBe("This call can't continue.");

    const signedOut = await active(ABSENT);
    signedOut.h.clock.advance(60_000);
    signedOut.h.controller.destroy();
    expect(signedOut.seen).not.toContain(ENDED_ABSENT);
  });

  test("our own connection breaking is not their absence, and leaves no timer behind", async () => {
    const { h, room } = await active(PRESENT);
    room.change(ABSENT);
    expect(h.clock.pendingTimers()).toBe(1);
    room.change({ ...ABSENT, roomConnected: false });
    expect(status(h)).toBe("The call lost its connection.");
    expect(h.clock.pendingTimers()).toBe(0);
  });

  test("no text about the absence names a number", async () => {
    const { h, room, seen } = await active(ABSENT);
    room.change(PRESENT);
    room.change(ABSENT);
    h.clock.advance(30_000);
    remoteEnd(h);
    expect(seen).toEqual(expect.arrayContaining([NOT_YET, GONE, ENDED_ABSENT]));
    expect(seen.join(" ")).not.toMatch(/\d/);
  });

  test("a token refused with 403 not_accepted reads as an ended call", async () => {
    const h = makeHarness({ manualTokens: true });
    await ringingOutgoing(h);
    h.controller.handleEvent(callEvent("call.accepted"));
    await settle();
    const join = h.media.joins[0]!;
    void join.token().catch(join.reject);
    await settle();
    h.api.tokenRequests[0]!.reject(new RoomTokenError("http", 403, "not_accepted"));
    await settle();
    expect(status(h)).toBe(ENDED);
  });

  test("the status line is a live region, so a change is read out", () => {
    const model = { gen: 1, callId: null, peerId: null, title: "Sana", status: GONE, note: null, actions: [], showSafety: false };
    const tree = CallOverlay({ model, onAction: () => undefined, safety: null });
    // Since T-053 S9c the line is in the part of the screen that scrolls, two views further down.
    type Node = { props?: { children?: unknown; accessibilityLiveRegion?: string } };
    const below = (node: Node) => [node.props?.children].flat() as Node[];
    const children = below(below(below(tree as Node)[0]!)[0]!);
    expect(children.find((child) => child?.props?.children === GONE)?.props?.accessibilityLiveRegion).toBe("polite");
  });
});
