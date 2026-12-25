import { createAudioQueue } from "../src/calls/audioQueue";
import { createLiveKitMedia } from "../src/calls/liveKitMedia";
import { START_MS } from "../test-support/callFakes";
import { FakeAudioBridge, FakeCapture, FakeRoom, flush, joinRequest } from "../test-support/mediaFakes";

/** T-015 phase 2 fix pass, slice 2d.3 (F-T-015-706, 707, 708, 716): behaviour beyond the reviewer's reproductions. */

const ACTIVE_GEN = 4; // the controller's generation after the joining -> active move (joinRequest uses 3)

function fixture(options: { captureEnabled?: boolean; transfer?: "real" | "refuse" } = {}) {
  const log: string[] = [];
  const room = new FakeRoom(log);
  const capture = new FakeCapture(log);
  const realAudio = createAudioQueue(new FakeAudioBridge(log));
  const audio = options.transfer === "refuse" ? { ...realAudio, transfer: () => null } : realAudio;
  const media = createLiveKitMedia({
    sessionId: "S",
    environment: "production",
    createRoom: () => room,
    audio,
    capture,
    captureEnabled: options.captureEnabled ?? true,
    guard: { isInstalled: () => true, protect: () => undefined },
    sdk: { setLogLevel: () => undefined },
    now: () => START_MS,
  });
  return { room, capture, media, audio, log };
}

describe("706 abort tears the room down at once", () => {
  test("a late connect failure after abort causes no second disconnect", async () => {
    const { room, media } = fixture();
    room.holdConnect = true;
    const abort = new AbortController();
    const joining = media.join(joinRequest({ signal: abort.signal })).catch(() => null);
    await flush();
    abort.abort();
    room.pendingConnect!.reject(new Error("native"));
    await joining;
    expect(room.disconnects).toBe(1);
  });

  test("an abort before the SDK is entered never disconnects or connects", async () => {
    const { room, media } = fixture();
    const abort = new AbortController();
    let grant: (value: ReturnType<typeof validTokenFor>) => void = () => undefined;
    const joining = media
      .join(joinRequest({ signal: abort.signal, token: () => new Promise((resolve) => { grant = resolve; }) }))
      .catch(() => null);
    await flush();
    abort.abort();
    grant(validTokenFor());
    await joining;
    expect(room.connectCalls).toHaveLength(0);
    expect(room.disconnects).toBe(0);
  });

  test("a join that succeeded is not released by a later abort of its own signal", async () => {
    const { room, media } = fixture();
    const abort = new AbortController();
    await media.join(joinRequest({ signal: abort.signal }));
    abort.abort();
    await flush();
    expect(room.disconnects).toBe(0);
  });

  test("audio is stopped once for an aborted pending connect", async () => {
    const { room, media, log } = fixture();
    room.holdConnect = true;
    const abort = new AbortController();
    const joining = media.join(joinRequest({ signal: abort.signal })).catch(() => null);
    await flush();
    abort.abort();
    room.pendingConnect!.resolve();
    await joining;
    await flush();
    expect(log.filter((entry) => entry === "audio:stop")).toHaveLength(1);
  });
});

describe("707 a late publication is stopped before anything is awaited", () => {
  test("the track stop precedes the unpublish call even when unpublish rejects", async () => {
    const { room, capture, media, log } = fixture();
    room.holdPublish = true;
    const session = await media.join(joinRequest());
    session.beginCapture(ACTIVE_GEN);
    await flush();
    session.release();
    const track = capture.tracks[0]!;
    track.live = true;
    room.unpublish = (publication) => {
      log.push(`late-unpublish:live=${String(track.live)}`);
      return Promise.reject(new Error(`native ${publication.track.id}`));
    };
    room.completePublish();
    await flush();
    expect(log).toContain("late-unpublish:live=false");
    expect(track.live).toBe(false);
  });
});

describe("708 capture and routing use the active generation's lease", () => {
  test("beginCapture transfers once, retires the joining lease, and capture is fenced to the new lease", async () => {
    const { audio, media, capture } = fixture();
    const open = jest.spyOn(audio, "open");
    const transfer = jest.spyOn(audio, "transfer");
    const session = await media.join(joinRequest());
    const joining = open.mock.results[0]!.value;
    session.beginCapture(ACTIVE_GEN);
    session.beginCapture(ACTIVE_GEN);
    await flush();
    expect(transfer).toHaveBeenCalledTimes(1);
    expect(transfer).toHaveBeenCalledWith(joining, ACTIVE_GEN);
    expect(audio.isCurrent(joining)).toBe(false);
    expect(capture.acquires).toHaveLength(1);
    expect(capture.acquires[0]!.leaseId).not.toBe(joining.id);
  });

  test("a speaker change after the transfer reaches native audio", async () => {
    const { media, log } = fixture();
    const session = await media.join(joinRequest());
    session.beginCapture(ACTIVE_GEN);
    await flush();
    await session.setSpeaker(true);
    expect(log).toContain("audio:route:speaker");
  });

  test("release after the transfer stops native audio once through the new lease", async () => {
    const { media, log } = fixture();
    const session = await media.join(joinRequest());
    session.beginCapture(ACTIVE_GEN);
    await flush();
    session.release();
    await flush();
    expect(log.filter((entry) => entry === "audio:stop")).toHaveLength(1);
  });

  test("with native capture off the transfer still happens and nothing is captured", async () => {
    const { audio, media, capture } = fixture({ captureEnabled: false });
    const open = jest.spyOn(audio, "open");
    const session = await media.join(joinRequest());
    session.beginCapture(ACTIVE_GEN);
    await flush();
    expect(audio.isCurrent(open.mock.results[0]!.value)).toBe(false);
    expect(capture.permissionRequests).toBe(0);
  });

  test("a refused transfer fails closed: no permission, no acquisition, the room reports disconnected", async () => {
    const { media, capture } = fixture({ transfer: "refuse" });
    const session = await media.join(joinRequest());
    let notified = 0;
    session.subscribe(() => {
      notified += 1;
    });
    session.beginCapture(ACTIVE_GEN);
    await flush();
    expect(capture.permissionRequests).toBe(0);
    expect(capture.acquires).toHaveLength(0);
    expect(session.state().roomConnected).toBe(false);
    expect(notified).toBeGreaterThan(0);
  });
});

describe("716 every capture boundary rechecks the actual room", () => {
  test("a room that flipped before its event is reported to listeners, not only skipped", async () => {
    const { room, media, capture } = fixture();
    capture.holdPermission = true;
    const session = await media.join(joinRequest());
    let notified = 0;
    session.subscribe(() => {
      notified += 1;
    });
    session.beginCapture(ACTIVE_GEN);
    await flush();
    room.connected = false;
    capture.pendingPermission!.resolve("granted");
    await flush();
    expect(capture.acquires).toHaveLength(0);
    expect(notified).toBeGreaterThan(0);
  });

  test("a room that flipped during acquisition stops the acquired track and never publishes", async () => {
    const { room, media, capture } = fixture();
    capture.holdAcquire = true;
    const session = await media.join(joinRequest());
    session.beginCapture(ACTIVE_GEN);
    await flush();
    room.connected = false;
    capture.pendingAcquire!.resolve(capture.tracks[0]!);
    await flush();
    expect(capture.tracks[0]!.live).toBe(false);
    expect(room.publications).toHaveLength(0);
  });

  test("a room that flipped during publication unpublishes by identity and stops the track", async () => {
    const { room, media, capture } = fixture();
    room.holdPublish = true;
    const session = await media.join(joinRequest());
    session.beginCapture(ACTIVE_GEN);
    await flush();
    room.connected = false;
    const publication = room.completePublish();
    await flush();
    expect(room.unpublished).toContain(publication);
    expect(capture.tracks[0]!.live).toBe(false);
  });
});

function validTokenFor() {
  return { token: "jwt-fake", serverUrl: "wss://rtc.example.test", expiresAtMs: START_MS + 30_000 };
}
