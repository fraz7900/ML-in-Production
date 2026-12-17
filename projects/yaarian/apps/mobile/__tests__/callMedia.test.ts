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
    await expect(media.join(ACCESS, HANDLERS)).resolves.toBe(true);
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
    await expect(joining).resolves.toBe(false);
    await tornDown;
    expect(fake.micCalls).toEqual([]);
    expect(fake.disconnects).toBeGreaterThanOrEqual(1);
    expect(fake.audio.stopped).toBe(1);
  });

  it("a join after teardown does nothing at all", async () => {
    const media = createCallMedia();
    await media.teardown();
    await expect(media.join(ACCESS, HANDLERS)).resolves.toBe(false);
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
