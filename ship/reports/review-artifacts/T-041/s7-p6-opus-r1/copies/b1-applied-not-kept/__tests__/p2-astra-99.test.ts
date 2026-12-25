import { createAudioQueue } from "../src/calls/audioQueue";
import { createLiveKitMedia } from "../src/calls/liveKitMedia";
import { START_MS } from "../test-support/callFakes";
import { FakeAudioBridge, FakeCapture, FakeRoom, flush, joinRequest } from "../test-support/mediaFakes";
import { CallController } from "../src/calls/CallController";
import { FakeApi, FakeClock, FRIEND, FRIENDSHIP, ME, callAt, view } from "../test-support/callFakes";


function fixture() {
  const log: string[] = [];
  const room = new FakeRoom(log);
  const capture = new FakeCapture(log);
  const audio = createAudioQueue(new FakeAudioBridge(log));
  const media = createLiveKitMedia({
    sessionId: "S", environment: "production", createRoom: () => room, audio, capture, captureEnabled: true,
    guard: { isInstalled: () => true, protect: () => undefined },
    sdk: { setLogLevel: () => undefined }, now: () => START_MS,
  });
  return { room, capture, media, audio, log };
}

test("706 Abort disconnects before the pending connect settles, then compensates late success", async () => {
  const { room, media } = fixture();
  room.holdConnect = true;
  const abort = new AbortController();
  const joining = media.join(joinRequest({ signal: abort.signal })).catch(() => null);
  await flush();
  expect(room.connectCalls).toHaveLength(1);
  abort.abort();
  const atAbort = room.disconnects;
  room.pendingConnect!.resolve();
  await joining;
  expect([atAbort, room.disconnects]).toEqual([1, 2]);
});

test("707 A re-enabled late publication is stopped even while unpublish is pending", async () => {
  const { room, capture, media } = fixture();
  room.holdPublish = true;
  const session = await media.join(joinRequest());
  session.beginCapture();
  await flush();
  const track = capture.tracks[0]!;
  session.release();
  expect(track.live).toBe(false);
  const unpublish = jest.fn(() => new Promise<void>(() => undefined));
  room.unpublish = unpublish;
  track.live = true;
  const publication = room.completePublish();
  await flush();
  expect(unpublish).toHaveBeenCalledWith(publication);
  expect(track.live).toBe(false);
});

test("708 Capture uses the transferred active audio lease", async () => {
  const { audio, media, capture, log } = fixture();
  const open = jest.spyOn(audio, "open");
  const clock = new FakeClock();
  const api = new FakeApi(log, { mode: "auto", now: clock.now });
  const controller = new CallController({
    api, media, selfId: ME, now: clock.now, setTimer: clock.setTimer,
    acceptEnabled: true, blockPeer: async () => undefined,
  });
  controller.start(FRIENDSHIP, FRIEND);
  api.last("create").resolve(view(callAt(clock, { state: "accepted" })));
  await flush();
  expect(controller.snapshot().phase).toBe("active");
  expect(capture.acquires).toHaveLength(1);
  const joining = open.mock.results[0]!.value;
  expect(audio.isCurrent(joining)).toBe(false);
  expect(capture.acquires[0]!.leaseId).not.toBe(joining.id);
});

test("716 Check actual room state again after permission even before a disconnect event", async () => {
  const { room, media, capture } = fixture();
  capture.holdPermission = true;
  const session = await media.join(joinRequest());
  session.beginCapture();
  await flush();
  expect(capture.permissionRequests).toBe(1);
  room.connected = false;
  expect(session.state().roomConnected).toBe(false);
  capture.pendingPermission!.resolve("granted");
  await flush();
  expect(capture.acquires).toHaveLength(0);
  expect(room.publications).toHaveLength(0);
});
