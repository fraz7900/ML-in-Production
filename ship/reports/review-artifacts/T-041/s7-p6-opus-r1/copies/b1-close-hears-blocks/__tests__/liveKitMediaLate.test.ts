// Extra cases for F-T-015-601 beyond the saved reproduction (late rejection, no late notification).
import { createAudioQueue } from "../src/calls/audioQueue";
import { createLiveKitMedia } from "../src/calls/liveKitMedia";
import { START_MS } from "../test-support/callFakes";
import { FakeAudioBridge, FakeCapture, FakeRoom, FakeTrack, flush, joinRequest, type FakePublication, type Log } from "../test-support/mediaFakes";
import { deferred } from "../test-support/storageFakes";

const outcome = { rejects: false };

async function capturing() {
  const log: Log = [];
  const room = new FakeRoom(log);
  const media = createLiveKitMedia({
    sessionId: "S1",
    environment: "production",
    createRoom: () => room,
    audio: createAudioQueue(new FakeAudioBridge(log)),
    capture: new FakeCapture(log),
    captureEnabled: true,
    guard: { isInstalled: () => true, protect: () => undefined },
    sdk: { setLogLevel: () => undefined },
    now: () => START_MS,
  });
  const handle = await media.join(joinRequest({ signal: new AbortController().signal }, log));
  handle.beginCapture();
  await flush();
  const publication = room.publications[0] as FakePublication;
  const track = publication.track as FakeTrack;
  await handle.setMuted(true);
  // The SDK unmute settles late and re-enables (or restarts) the native source of the published track.
  const gate = deferred<void>();
  publication.setMuted = async (muted: boolean): Promise<void> => {
    await gate.promise;
    if (outcome.rejects) throw new Error("native");
    publication.muted = muted;
    track.live = true;
    track.setEnabled(true);
  };
  return { room, handle, publication, track, gate };
}


beforeEach(() => {
  outcome.rejects = false;
});

test("F-T-015-601 a late unmute that REJECTS after teardown still stops the track again and unpublishes", async () => {
  outcome.rejects = true;
  const t = await capturing();
  void t.handle.setMuted(false);
  await flush();
  t.handle.release();
  await flush();
  const stops = t.track.stops;
  const unpublished = t.room.unpublished.length;
  t.gate.resolve();
  await flush();
  expect(t.track.stops).toBeGreaterThan(stops);
  expect(t.room.unpublished.length).toBeGreaterThan(unpublished);
});

test("a late unmute settling after teardown makes no new notification to the controller", async () => {
  const t = await capturing();
  const changes = jest.fn();
  t.handle.subscribe(changes);
  void t.handle.setMuted(false);
  await flush();
  t.handle.release();
  await flush();
  changes.mockClear();
  t.gate.resolve();
  await flush();
  expect(changes).not.toHaveBeenCalled();
});
