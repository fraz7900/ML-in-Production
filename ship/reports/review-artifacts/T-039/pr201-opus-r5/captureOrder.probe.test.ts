/* eslint-disable */
// The library's real JS MediaStream and MediaStreamTrack over a line-by-line model of the installed Java code:
// WebRTCModule.java mediaStreamRemoveTrack, mediaStreamRelease, mediaStreamTrackRelease, mediaStreamTrackSetEnabled;
// GetUserMediaImpl.java disposeTrack; org.webrtc MediaStream.dispose (disposes only tracks still in the stream).
import { createAndroidCapture } from "../src/calls/androidCapture";

const tracks = new Map<string, { enabled: boolean; disposed: number }>();
const streams = new Map<string, Set<string>>();
let log: string[] = [];
let calls: string[] = [];

const native = {
  addListener: () => undefined,
  removeListeners: () => undefined,
  mediaStreamRemoveTrack(s: string, _pc: number, t: string) {
    calls.push(`removeTrack ${t}`);
    if (!streams.has(s)) return void log.push(`no stream ${s}`);
    if (!tracks.has(t)) return void log.push(`could not find track ${t}`);
    streams.get(s)!.delete(t);
  },
  mediaStreamRelease(s: string) {
    calls.push(`streamRelease ${s}`);
    if (!streams.has(s)) return void log.push("stream is null");
    const left = streams.get(s)!;
    streams.delete(s);
    for (const t of left) {
      const track = tracks.get(t);
      if (track) track.disposed += 1;
    }
  },
  mediaStreamTrackRelease(t: string) {
    calls.push(`trackRelease ${t}`);
    const track = tracks.get(t);
    if (!track) return void log.push("track is null");
    if (track.disposed) throw new Error("used after dispose");
    track.enabled = false;
    for (const s of streams.values()) s.delete(t);
    tracks.delete(t);
    track.disposed += 1;
  },
  mediaStreamTrackSetEnabled(_pc: number, t: string, on: boolean) {
    calls.push(`setEnabled ${t} ${on}`);
    const track = tracks.get(t);
    if (!track) return void log.push(`setEnabled no track ${t}`);
    track.enabled = on;
  },
};
const RN = require("react-native");
RN.NativeModules.LKRNWebRTCModule = native;
const Stream = require("@livekit/react-native-webrtc/lib/commonjs/MediaStream").default;

function make(kinds: string[], readyState = "live") {
  const infos = kinds.map((kind, i) => ({ kind, readyState, enabled: true, remote: false, id: `t${i}` }));
  for (const t of infos) tracks.set(t.id, { enabled: true, disposed: 0 });
  streams.set("s", new Set(infos.map((t) => t.id)));
  return new Stream({ streamId: "s", streamReactTag: "s", tracks: infos });
}
const capture = (stream: unknown) => createAndroidCapture({ requestMicrophonePermission: async () => "granted", getUserMedia: async () => stream as never });

beforeEach(() => {
  tracks.clear();
  streams.clear();
  log = [];
  calls = [];
});
const onceEach = () => expect(new Set(calls).size).toBe(calls.length);

test("abort while getUserMedia runs: nothing on, each step once, no log line", async () => {
  const ac = new AbortController();
  const pending = capture(make(["audio"])).acquire({ leaseId: 1, signal: ac.signal });
  ac.abort();
  expect(await pending).toBeNull();
  expect([tracks.size, streams.size, log]).toEqual([0, 0, []]);
  expect(calls).toEqual(["removeTrack t0", "streamRelease s", "setEnabled t0 false", "trackRelease t0"]);
  onceEach();
});

test.each([[["video"]], [["audio", "audio"]], [["audio", "video"]], [[]]])("refusal %j: nothing on, each step once, no log line", async (kinds) => {
  expect(await capture(make(kinds)).acquire({ leaseId: 1, signal: new AbortController().signal })).toBeNull();
  expect([tracks.size, streams.size, log]).toEqual([0, 0, []]);
  onceEach();
});

test("already ended, native track still there: nothing left, no log line", async () => {
  expect(await capture(make(["audio"], "ended")).acquire({ leaseId: 1, signal: new AbortController().signal })).toBeNull();
  expect([tracks.size, streams.size, log]).toEqual([0, 0, []]);
  onceEach();
});

test("already ended because somebody stopped it: nothing left (log lines are printed)", async () => {
  const stream = make(["audio"]);
  stream.getTracks()[0].stop();
  expect(await capture(stream).acquire({ leaseId: 1, signal: new AbortController().signal })).toBeNull();
  expect([tracks.size, streams.size]).toEqual([0, 0]);
  process.stdout.write(["ended-by-other log:", JSON.stringify(log)].join(" ") + "\n");
});

test("success, mute, unmute, stop twice: one release, no log line", async () => {
  const track = await capture(make(["audio"])).acquire({ leaseId: 1, signal: new AbortController().signal });
  expect(track!.live).toBe(true);
  expect(streams.size).toBe(0);
  track!.setEnabled(false);
  expect(tracks.get("t0")!.enabled).toBe(false);
  track!.setEnabled(true);
  expect(tracks.get("t0")!.enabled).toBe(true);
  track!.stop();
  track!.stop();
  expect([tracks.size, streams.size, log]).toEqual([0, 0, []]);
  expect(calls.filter((c) => c.startsWith("trackRelease"))).toHaveLength(1);
});

test("a stream release that throws still stops every track", async () => {
  const stream = make(["audio", "audio"]);
  stream.release = () => {
    throw new Error("x");
  };
  expect(await capture(stream).acquire({ leaseId: 1, signal: new AbortController().signal })).toBeNull();
  expect(tracks.size).toBe(0);
});
