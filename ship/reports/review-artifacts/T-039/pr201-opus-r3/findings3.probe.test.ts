/* F-T-039-501 is RED at 40d481bf. F-T-039-502 is green there and red when the start mark is set too late (M3, M9). */
import { createAndroidAudioBridge } from "../src/calls/androidAudioBridge";
import { createAndroidCapture, type MediaStreamTrackLike } from "../src/calls/androidCapture";
import { FakeClock } from "../test-support/callFakes";

test("F-T-039-501: an 'ended' event followed by stop tells the listener once", async () => {
  let ended: (() => void)[] = [];
  let state = "live";
  const raw: MediaStreamTrackLike = {
    id: "t",
    kind: "audio",
    get readyState() {
      return state;
    },
    enabled: true,
    muted: false,
    stop: () => {
      state = "ended";
    },
    addEventListener: (event, run) => {
      if (event === "ended") ended = [...ended, run];
    },
    removeEventListener: () => undefined,
  };
  const capture = createAndroidCapture({ requestMicrophonePermission: async () => "granted", getUserMedia: async () => ({ getTracks: () => [raw] }) });
  const track = await capture.acquire({ leaseId: 1, signal: new AbortController().signal });
  const heard: boolean[] = [];
  track?.onChange(() => void heard.push(track.live));
  state = "ended";
  for (const run of ended) run();
  track?.stop();
  expect(heard).toEqual([false]);
});

test.each([
  ["rejects", () => Promise.reject(new Error("x"))],
  ["never answers", () => new Promise<void>(() => undefined)],
  [
    "throws at once",
    () => {
      throw new Error("x");
    },
  ],
])("F-T-039-502: startAudioSession %s, so stop must not say 'stopped'", async (_name, startAudioSession) => {
  const clock = new FakeClock();
  const session = {
    configureAudio: async () => undefined,
    startAudioSession: startAudioSession as () => Promise<void>,
    stopAudioSession: async () => undefined,
    getAudioOutputs: async () => [],
    selectAudioOutput: async () => undefined,
  };
  const bridge = createAndroidAudioBridge({ session, now: clock.now, schedule: clock.setTimer });
  const run = async <T,>(p: Promise<T>): Promise<T> => {
    for (let i = 0; i < 120; i += 1) {
      for (let k = 0; k < 20; k += 1) await Promise.resolve();
      clock.advance(25);
    }
    return p;
  };
  expect((await run(bridge.start({ earpieceFirst: true }))).applied).toBe(false);
  expect((await run(bridge.stop())).applied).toBe(false);
});
