// F-T-039-463, 464, 466, 501 with the library's real JS classes over a model of WebRTCModule.java:
// one executor in order, localStreams, tracks; MediaStream.dispose() disposes every track still in the stream.
import { createAndroidCapture } from "../src/calls/androidCapture";

class Native {
  streams = new Map<string, Set<string>>();
  tracks = new Map<string, { enabled: boolean }>();
  disposed: string[] = [];
  log: string[] = [];
  addListener = (): void => undefined;
  removeListeners = (): void => undefined;
  mediaStreamCreate = (id: string): void => void this.streams.set(id, new Set());
  mediaStreamAddTrack = (s: string, _pc: number, t: string): void => void (this.tracks.has(t) && this.streams.get(s)?.add(t));
  mediaStreamRemoveTrack = (s: string, _pc: number, t: string): void => {
    this.log.push("removeTrack");
    if (this.tracks.has(t)) this.streams.get(s)?.delete(t);
  };
  mediaStreamRelease = (s: string): void => {
    this.log.push("releaseStream");
    for (const t of this.streams.get(s) ?? []) this.dispose(t);
    this.streams.delete(s);
  };
  mediaStreamTrackRelease = (t: string): void => {
    this.log.push("releaseTrack");
    if (!this.tracks.has(t)) return;
    for (const s of this.streams.values()) s.delete(t);
    this.dispose(t);
  };
  mediaStreamTrackSetEnabled = (_pc: number, t: string, enabled: boolean): void => {
    const track = this.tracks.get(t);
    if (track) track.enabled = enabled;
  };
  private dispose(t: string): void {
    this.disposed.push(t);
    this.tracks.delete(t);
  }
}

function setup() {
  jest.resetModules();
  const native = new Native();
  /* eslint-disable @typescript-eslint/no-require-imports */
  require("react-native").NativeModules.LKRNWebRTCModule = native;
  const Stream = require("@livekit/react-native-webrtc/lib/commonjs/MediaStream").default;
  let n = 0;
  const getUserMedia = async (kinds: string[] = ["audio"]) => {
    n += 1;
    const id = `s${n}`;
    const tracks = kinds.map((kind, i) => ({ kind, readyState: "live", enabled: true, remote: false, id: `t${n}-${i}` }));
    native.streams.set(id, new Set(tracks.map((t) => t.id)));
    for (const t of tracks) native.tracks.set(t.id, { enabled: true });
    return new Stream({ streamId: id, streamReactTag: id, tracks });
  };
  return { native, getUserMedia };
}
const live = () => new AbortController().signal;

test("464: the track in use survives the stream, works, and nothing is left after stop", async () => {
  const { native, getUserMedia } = setup();
  const capture = createAndroidCapture({ requestMicrophonePermission: async () => "granted", getUserMedia: () => getUserMedia() });
  for (let i = 0; i < 5; i += 1) {
    const track = await capture.acquire({ leaseId: i, signal: live() });
    expect(track?.live).toBe(true);
    expect(native.streams.size).toBe(0);
    expect(native.tracks.size).toBe(1);
    track?.setEnabled(false);
    expect([...native.tracks.values()][0]?.enabled).toBe(false);
    track?.setEnabled(true);
    expect([...native.tracks.values()][0]?.enabled).toBe(true);
    track?.stop();
    track?.stop();
    expect([native.streams.size, native.tracks.size]).toEqual([0, 0]);
  }
  expect(new Set(native.disposed).size).toBe(native.disposed.length); // never disposed twice
});

test("464: releasing with the default argument would have ended the track (why false matters)", async () => {
  const { native, getUserMedia } = setup();
  const stream = await getUserMedia();
  stream.release();
  expect(native.tracks.size).toBe(0);
});

test.each([[["audio", "audio"]], [["video"]], [["audio", "video"]], [[]]])("refused tracks %j leave nothing on", async (kinds) => {
  const { native, getUserMedia } = setup();
  const capture = createAndroidCapture({ requestMicrophonePermission: async () => "granted", getUserMedia: () => getUserMedia(kinds) });
  expect(await capture.acquire({ leaseId: 1, signal: live() })).toBeNull();
  expect([native.streams.size, native.tracks.size]).toEqual([0, 0]);
});

test("an abort while getUserMedia waits leaves nothing on", async () => {
  const { native, getUserMedia } = setup();
  let open!: () => void;
  const gate = new Promise<void>((resolve) => (open = resolve));
  const capture = createAndroidCapture({
    requestMicrophonePermission: async () => "granted",
    getUserMedia: async () => {
      await gate;
      return getUserMedia();
    },
  });
  const controller = new AbortController();
  const pending = capture.acquire({ leaseId: 1, signal: controller.signal });
  controller.abort();
  open();
  expect(await pending).toBeNull();
  expect([native.streams.size, native.tracks.size]).toEqual([0, 0]);
});

test("463: an ended track gives null", async () => {
  const { getUserMedia } = setup();
  const capture = createAndroidCapture({
    requestMicrophonePermission: async () => "granted",
    getUserMedia: async () => {
      const stream = await getUserMedia();
      stream.getTracks()[0].stop();
      return stream;
    },
  });
  expect(await capture.acquire({ leaseId: 1, signal: live() })).toBeNull();
});

test("466 and 501: throwing, re-entrant and native-ended orders tell each listener once", async () => {
  const { getUserMedia } = setup();
  let raw: any;
  const capture = createAndroidCapture({
    requestMicrophonePermission: async () => "granted",
    getUserMedia: async () => {
      const stream = await getUserMedia();
      raw = stream.getTracks()[0];
      return stream;
    },
  });
  const a = await capture.acquire({ leaseId: 1, signal: live() });
  const heard: string[] = [];
  a?.onChange(() => {
    heard.push("first");
    a.stop(); // re-entrant
    throw new Error("x");
  });
  a?.onChange(() => void heard.push("second"));
  a?.stop();
  a?.stop();
  expect(heard).toEqual(["first", "second"]);

  const b = await capture.acquire({ leaseId: 2, signal: live() });
  const events: boolean[] = [];
  b?.onChange(() => void events.push(b.live));
  b?.setEnabled(false);
  raw.stop();
  raw.dispatchEvent({ type: "ended" });
  b?.stop();
  expect(events).toEqual([true, false]);
});
