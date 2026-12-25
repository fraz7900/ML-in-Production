/** @jest-environment node */
import { createAudioQueue } from "../src/calls/audioQueue";
import { createLiveKitMedia } from "../src/calls/liveKitMedia";
import { createSdkMediaRoom } from "../src/calls/sdkMediaRoom";
import { START_MS } from "../test-support/callFakes";
import { FakeAudioBridge, joinRequest } from "../test-support/mediaFakes";
import { loadSdk } from "../test-support/sdkRoomHarness";

const sdk = loadSdk();
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ParticipantInfo, ParticipantInfo_State } = require("@livekit/protocol") as typeof import("@livekit/protocol");

/** What the server's participant update does in the installed SDK (`CoreRoom.handleParticipantUpdates`). */
const serverSays = (room: unknown, state: "ACTIVE" | "DISCONNECTED"): void =>
  (room as { handleParticipantUpdates(infos: unknown[]): void }).handleParticipantUpdates([
    new ParticipantInfo({ sid: "PA_other", identity: "other", state: ParticipantInfo_State[state] }),
  ]);

test("T-041 S4e: the installed SDK's list tells who is already there on connecting, and its events tell every change", async () => {
  const h = sdk.harness();
  const listening = () => [h.room.listenerCount("participantConnected"), h.room.listenerCount("participantDisconnected")];
  const before = listening(); // the SDK has listeners of its own
  serverSays(h.room, "ACTIVE"); // there before anybody listens
  const media = createLiveKitMedia({
    sessionId: "S1",
    environment: "test",
    createRoom: () => createSdkMediaRoom(h.room),
    audio: createAudioQueue(new FakeAudioBridge([])),
    capture: { requestPermission: () => Promise.resolve("granted" as const), acquire: () => Promise.resolve(null) },
    captureEnabled: false,
    guard: { isInstalled: () => true, protect: () => undefined },
    sdk: { setLogLevel: () => undefined },
    now: () => START_MS,
  });
  const join = await media.join(joinRequest());
  const seen: boolean[] = [];
  join.subscribe(() => seen.push(join.state().peerPresent));
  expect(join.state().peerPresent).toBe(true);

  serverSays(h.room, "DISCONNECTED");
  serverSays(h.room, "ACTIVE");
  expect(seen).toEqual([false, true]);

  join.release();
  serverSays(h.room, "DISCONNECTED");
  expect(seen).toEqual([false, true]);
  expect(listening()).toEqual(before);
});
