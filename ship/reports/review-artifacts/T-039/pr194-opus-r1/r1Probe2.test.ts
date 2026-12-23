/**
 * @jest-environment node
 */
import { createSdkMediaRoom } from "../src/calls/sdkMediaRoom";
import { loadSdk } from "../test-support/sdkRoomHarness";

const sdk = loadSdk();
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
};
type Emitter = { engine: { emit(event: string, ...args: unknown[]): boolean }; localParticipant: { republishAllTracks(): Promise<void> } };

test.each(["resuming", "restarting", "offline"])("the engine's own %s event stops the track and is reported", async (event) => {
  const h = sdk.harness();
  const wrapper = createSdkMediaRoom(h.room);
  const track = h.captureTrack(`e-${event}`);
  let lost = 0;
  wrapper.onDisconnected(() => (lost += 1));
  await wrapper.publishAudio(track);
  (h.room as unknown as Emitter).engine.emit(event);
  expect([h.room.state, lost, track.raw.readyState]).toEqual([event === "resuming" ? "signalReconnecting" : "reconnecting", 1, "ended"]);
});

test("the SDK's republish after a full reconnect cannot reopen the stopped track", async () => {
  const getUserMedia = jest.fn();
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
  const h = sdk.harness();
  const wrapper = createSdkMediaRoom(h.room);
  const track = h.captureTrack("rep");
  const publication = await wrapper.publishAudio(track);
  (h.room as unknown as Emitter).engine.emit("restarting");
  const before = h.native.calls.length;
  (h.room as unknown as Emitter).engine.emit("connected");
  await settle();
  await (h.room as unknown as Emitter).localParticipant.republishAllTracks();
  expect(h.reached("createSender")).toBe(2);
  await publication.setMuted(false);
  await settle();
  expect(track.raw.readyState).toBe("ended");
  expect(h.native.calls.slice(before).filter((line) => line.endsWith("true"))).toEqual([]);
  expect(getUserMedia).not.toHaveBeenCalled();
});

test("the server's own mute message: unmute is undone when the user is muted, honoured when not", async () => {
  const h = sdk.harness();
  const wrapper = createSdkMediaRoom(h.room);
  const track = h.captureTrack("rm");
  const publication = await wrapper.publishAudio(track);
  const sid = [...h.room.localParticipant.trackPublications.keys()][0];
  const engine = (h.room as unknown as Emitter).engine;
  await publication.setMuted(true);
  engine.emit("remoteMute", sid, false);
  await settle();
  expect([publication.muted, track.raw.enabled]).toEqual([true, false]);
  await publication.setMuted(false);
  expect([publication.muted, track.raw.enabled]).toEqual([false, true]);
});
