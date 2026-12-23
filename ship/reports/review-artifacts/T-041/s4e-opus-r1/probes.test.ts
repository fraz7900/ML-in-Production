/** Probes of T-041 S4e at 1761dbf9: observations, each asserting what the code does today. */
import type { MediaState } from "../../projects/yaarian/apps/mobile/src/calls/callTypes";
import { createSdkMediaRoom } from "../../projects/yaarian/apps/mobile/src/calls/sdkMediaRoom";
import { callOverlayModel } from "../../projects/yaarian/apps/mobile/src/viewmodel/callUi";
import { CONNECTED_STATE, callEvent, endedEvent, makeHarness, ringingOutgoing, settle } from "../../projects/yaarian/apps/mobile/test-support/callFakes";
import { loadSdk } from "../../projects/yaarian/apps/mobile/test-support/sdkRoomHarness";

const PRESENT = CONNECTED_STATE;
const ABSENT: MediaState = { ...CONNECTED_STATE, peerPresent: false };

async function active(initial: MediaState) {
  const h = makeHarness();
  const seen: (string | undefined)[] = [];
  const text = () => callOverlayModel(h.controller.snapshot(), { peerLabel: "Sana", acceptEnabled: true })?.status;
  h.controller.subscribe(() => seen.push(text()));
  await ringingOutgoing(h);
  h.controller.handleEvent(callEvent("call.accepted"));
  await settle();
  const room = h.media.handle(initial);
  h.media.joins[0]!.resolve(room);
  await settle();
  return { h, room, seen, text };
}

test("A: our phone is removed before call.ended after a 31 s wait: the third text never shows (open point 1)", async () => {
  const { h, room, text } = await active(ABSENT);
  h.clock.advance(31_000);
  room.change({ ...ABSENT, roomConnected: false });
  h.controller.handleEvent(endedEvent());
  expect(text()).toBe("The call lost its connection.");
});

test("B: a return of 1 s between two server looks restarts the app's 20 s, not the server's 30 s", async () => {
  const { h, room, text } = await active(PRESENT);
  room.change(ABSENT);
  h.clock.advance(14_000);
  room.change(PRESENT);
  h.clock.advance(1_000);
  room.change(ABSENT);
  h.clock.advance(15_000); // 30 s since they were first gone
  h.controller.handleEvent(endedEvent());
  expect(text()).toBe("The call ended.");
});

test("C: 200 absences leave no timer and no listener; nothing is emitted after the end", async () => {
  const { h, room, seen } = await active(PRESENT);
  for (let turn = 0; turn < 200; turn += 1) {
    room.change(ABSENT);
    expect(h.clock.pendingTimers()).toBe(1);
    h.clock.advance(turn % 2 === 0 ? 1_999 : 2_001);
    room.change(PRESENT);
    expect(h.clock.pendingTimers()).toBe(0);
  }
  room.change(ABSENT);
  h.controller.handleEvent(endedEvent());
  const count = seen.length;
  room.change(PRESENT);
  room.change(ABSENT);
  h.clock.advance(120_000);
  expect(seen.length).toBe(count);
  expect(h.clock.pendingTimers()).toBe(0);
  expect(room.listenerCount()).toBe(0);
});

test("D: a subscriber that hangs up on the absence notice leaves no timer", async () => {
  const { h, room } = await active(PRESENT);
  let done = false;
  h.controller.subscribe((snapshot) => {
    if (done || snapshot.phase !== "active") return;
    done = true;
    h.controller.hangUp(snapshot.gen, snapshot.callId);
  });
  room.change(ABSENT);
  expect(h.controller.snapshot().phase).toBe("ended");
  expect(h.clock.pendingTimers()).toBe(0);
});

const sdk = loadSdk();
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ParticipantInfo, ParticipantInfo_State } = require("@livekit/protocol");

test("E: installed SDK: our own identity is no peer, a takeover on a second device never empties the room, removal of our phone clears it", () => {
  const h = sdk.harness();
  const room = h.room as unknown as {
    localParticipant: { identity: string };
    handleParticipantUpdates(infos: unknown[]): void;
    handleDisconnect(stop: boolean, reason?: number): void;
  };
  const media = createSdkMediaRoom(h.room);
  const seen: string[] = [];
  media.onPeerChange(() => seen.push(`peer:${media.hasPeer}:${media.connected}`));
  media.onDisconnected(() => seen.push(`lost:${media.hasPeer}:${media.connected}`));
  const info = (identity: string, sid: string, state: string, joinedAt: number) =>
    new ParticipantInfo({ identity, sid, state: ParticipantInfo_State[state], joinedAt: BigInt(joinedAt), joinedAtMs: BigInt(joinedAt * 1000) });
  room.localParticipant.identity = "cp_me";
  room.handleParticipantUpdates([info("cp_me", "PA_me2", "ACTIVE", 5)]);
  expect(media.hasPeer).toBe(false);
  room.handleParticipantUpdates([info("cp_x", "PA_x1", "ACTIVE", 10)]);
  room.handleParticipantUpdates([info("cp_x", "PA_x2", "ACTIVE", 20)]);
  room.handleParticipantUpdates([info("cp_x", "PA_x1", "DISCONNECTED", 10)]); // the late end of the first device
  expect(media.hasPeer).toBe(true);
  expect(seen).toEqual(["peer:true:true"]);
  room.handleDisconnect(true, 4); // the leave after RemoveParticipant
  expect(seen).toEqual(["peer:true:true", "lost:false:false"]); // no event about X from our own removal
});
