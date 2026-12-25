// F-T-015-601 (PR #99, slice 2d.3) reproduction by the Phase 2 Opus second reviewer.
// Place in projects/yaarian/apps/mobile/__tests__/ and run `npx jest __tests__/p2-opus-repro-601.test.ts`.
// T-015 Phase 2 scenario: "An unmute that resolves after teardown is stopped and unpublished."
// Design (call-lifecycle.md, late-completion table and the "Disconnect fallback and late native work" row): record the
// stop count before late settlement, then require a NEW stop and an identity-specific unpublish for a re-enabled handle.
// liveKitMedia.applyMute has no check after `await publication.setMuted(muted)`, and no test covers this case.
import { createAudioQueue } from "../src/calls/audioQueue";
import { createLiveKitMedia } from "../src/calls/liveKitMedia";
import { START_MS } from "../test-support/callFakes";
import { FakeAudioBridge, FakeCapture, FakeRoom, FakeTrack, flush, joinRequest, type FakePublication, type Log } from "../test-support/mediaFakes";
import { deferred } from "../test-support/storageFakes";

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
    publication.muted = muted;
    track.live = true;
    track.setEnabled(true);
  };
  return { room, handle, publication, track, gate };
}

test("F-T-015-601 an unmute that resolves after teardown is stopped and unpublished again", async () => {
  const t = await capturing();
  void t.handle.setMuted(false); // unmute in flight
  await flush();
  t.handle.release(); // teardown while the unmute is pending
  await flush();
  const stopsAtTeardown = t.track.stops;
  const unpublishedAtTeardown = t.room.unpublished.length;
  t.gate.resolve(); // the unmute resolves after teardown
  await flush();
  expect(t.track.stops).toBeGreaterThan(stopsAtTeardown); // FAILS at e43c59e..08aaf3f: no new stop
  expect(t.room.unpublished.length).toBeGreaterThan(unpublishedAtTeardown); // FAILS: no identity unpublish
  expect(t.room.unpublished.at(-1)).toBe(t.publication);
});

test("control: an unmute that resolves before teardown needs no extra stop", async () => {
  const t = await capturing();
  void t.handle.setMuted(false);
  t.gate.resolve();
  await flush();
  expect(t.track.stops).toBe(0);
  t.handle.release();
  await flush();
  expect(t.track.stops).toBe(1);
});
