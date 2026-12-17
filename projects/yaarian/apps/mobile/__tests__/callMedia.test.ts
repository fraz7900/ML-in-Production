import { outputFor } from "../src/calls/audioRoute";
import { createCallMedia } from "../src/calls/liveKitRoom";
import { fake, resetFake } from "../test-support/livekitFakes";

jest.mock("react-native", () => ({ Platform: { OS: "android" } }));
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a jest.mock factory must require lazily
jest.mock("livekit-client", () => require("../test-support/livekitFakes").liveKitClientModule);
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a jest.mock factory must require lazily
jest.mock("@livekit/react-native", () => require("../test-support/livekitFakes").reactNativeModule);

const ACCESS = { serverUrl: "wss://lk.example.com", token: "aaaa.bbbb.cccc" };
const HANDLERS = { onSpeaking: jest.fn(), onDisconnected: jest.fn() };

beforeEach(() => resetFake());

describe("outputFor (speaker routing)", () => {
  it("maps iOS to default / force_speaker", () => {
    expect(outputFor("ios", true, ["default", "force_speaker"])).toBe("force_speaker");
    expect(outputFor("ios", false, ["default", "force_speaker"])).toBe("default");
  });

  it("on Android, speaker off goes back to a connected headset before the earpiece", () => {
    expect(outputFor("android", true, ["speaker", "earpiece"])).toBe("speaker");
    expect(outputFor("android", false, ["speaker", "earpiece"])).toBe("earpiece");
    expect(outputFor("android", false, ["speaker", "earpiece", "headset"])).toBe("headset");
    expect(outputFor("android", false, ["speaker", "earpiece", "headset", "bluetooth"])).toBe("bluetooth");
  });

  it("returns null when nothing suitable exists", () => {
    expect(outputFor("android", true, ["earpiece"])).toBeNull();
    expect(outputFor("android", false, [])).toBeNull();
    expect(outputFor("ios", true, ["default"])).toBeNull();
  });
});

describe("call media lifecycle", () => {
  it("configures the earpiece-first policy before starting the session, and starts before connecting", async () => {
    const media = createCallMedia();
    await expect(media.join(ACCESS, HANDLERS)).resolves.toBe("connected");
    expect(fake.log).toEqual(["configure", "start", "connect", "mic:true"]);
    expect(fake.audio.configured[0]).toMatchObject({
      android: { preferredOutputList: ["bluetooth", "headset", "earpiece", "speaker"] },
      ios: { defaultOutput: "earpiece" },
    });
    expect(fake.globals).toEqual([{ autoConfigureAudioSession: false }]);
    await media.teardown();
    expect(fake.log.slice(-2)).toEqual(["disconnect", "stop"]);
  });

  it("a microphone failure after connecting disconnects the room and stops the audio session once", async () => {
    fake.denyMicrophone = true;
    const media = createCallMedia();
    await expect(media.join(ACCESS, HANDLERS)).rejects.toThrow("microphone denied");
    expect(fake.disconnects).toBe(1);
    expect(fake.audio.stopped).toBe(1);
  });

  it("a failed connect cleans up and stops the audio session once", async () => {
    fake.failConnect = true;
    const media = createCallMedia();
    await expect(media.join(ACCESS, HANDLERS)).rejects.toThrow("connect failed");
    expect(fake.disconnects).toBe(1);
    expect(fake.audio.stopped).toBe(1);
    expect(fake.micCalls).toEqual([]);
  });

  it("tearing down while the connect is still pending never enables the microphone", async () => {
    let open!: () => void;
    fake.connectGate = new Promise<void>((resolve) => {
      open = resolve;
    });
    const media = createCallMedia();
    const joining = media.join(ACCESS, HANDLERS);
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const tornDown = media.teardown();
    open();
    await expect(joining).resolves.toBe("stopped");
    await tornDown;
    expect(fake.micCalls).toEqual([]);
    expect(fake.disconnects).toBeGreaterThanOrEqual(1);
    expect(fake.audio.stopped).toBe(1);
  });

  it("a join after teardown does nothing at all", async () => {
    const media = createCallMedia();
    await media.teardown();
    await expect(media.join(ACCESS, HANDLERS)).resolves.toBe("stopped");
    expect(fake.log).toEqual([]);
  });

  it("speaker changes only resolve after the routing succeeded, and a routing failure rejects", async () => {
    const media = createCallMedia();
    await media.join(ACCESS, HANDLERS);
    await media.setSpeaker(true);
    expect(fake.audio.outputs).toEqual(["speaker"]);
    fake.audio.selectFails = true;
    await expect(media.setSpeaker(false)).rejects.toThrow("routing failed");
    await media.teardown();
  });

  it("controls refuse to run once the media is closed", async () => {
    const media = createCallMedia();
    await media.join(ACCESS, HANDLERS);
    await media.teardown();
    await expect(media.setMuted(true)).rejects.toThrow();
    await expect(media.setSpeaker(true)).rejects.toThrow();
  });
});

describe("capture always stops (items 2 and 6)", () => {
  it("teardown stops the local microphone track synchronously, before disconnect resolves", async () => {
    const media = createCallMedia();
    await media.join(ACCESS, HANDLERS);
    const done = media.teardown();
    // No await yet: the track must already be stopped.
    expect(fake.tracks[0]).toMatchObject({ stopped: 1, mediaStopped: 1 });
    await done;
  });

  it("a rejected disconnect unpublishes and stops every local track, and still stops the audio session", async () => {
    fake.disconnectFails = true;
    const media = createCallMedia();
    await media.join(ACCESS, HANDLERS);
    await media.teardown();
    expect(fake.tracks[0]!.unpublished).toBe(1);
    expect(fake.tracks[0]!.mediaStopped).toBeGreaterThanOrEqual(1);
    expect(fake.audio.stopped).toBe(1);
  });

  it("a microphone publication that completes after teardown is stopped at once and the join reports stopped", async () => {
    let release!: () => void;
    fake.micGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const media = createCallMedia();
    const joining = media.join(ACCESS, HANDLERS);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const tornDown = media.teardown();
    release();
    await expect(joining).resolves.toBe("stopped");
    await tornDown;
    expect(fake.tracks).toHaveLength(1);
    expect(fake.tracks[0]).toMatchObject({ stopped: 1, mediaStopped: 1 });
  });

  it.each(["undefined", "muted"] as const)("a %s microphone publication is a failed join: nothing is reported connected, all cleaned up", async (result) => {
    fake.micResult = result;
    const media = createCallMedia();
    await expect(media.join(ACCESS, HANDLERS)).rejects.toThrow("no audio publication");
    expect(fake.disconnects).toBe(1);
    expect(fake.audio.stopped).toBe(1);
    for (const track of fake.tracks) expect(track.mediaStopped).toBeGreaterThanOrEqual(1);
  });

  it("only a live, unmuted audio publication counts as connected", async () => {
    const media = createCallMedia();
    await expect(media.join(ACCESS, HANDLERS)).resolves.toBe("connected");
    expect(fake.tracks).toHaveLength(1);
    expect(fake.tracks[0]!.stopped).toBe(0);
    await media.teardown();
  });

  it("teardown is idempotent: one disconnect and one audio-session stop however often it is called", async () => {
    const media = createCallMedia();
    await media.join(ACCESS, HANDLERS);
    await Promise.all([media.teardown(), media.teardown()]);
    await media.teardown();
    expect(fake.disconnects).toBe(1);
    expect(fake.audio.stopped).toBe(1);
  });

  it("call A's late audio-session stop never ends call B's session", async () => {
    const a = createCallMedia();
    await a.join(ACCESS, HANDLERS);
    const b = createCallMedia();
    await b.join(ACCESS, HANDLERS); // B starts the session while A is still up
    await a.teardown(); // A's cleanup runs after B's start: it does not own the session any more
    expect(fake.audio.stopped).toBe(0);
    await b.teardown();
    expect(fake.audio.stopped).toBe(1);
  });
});
