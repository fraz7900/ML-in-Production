/**
 * Fakes for `livekit-client` and `@livekit/react-native`, shared by the call tests. A test mutates `fake`
 * before acting; `resetFake()` restores the defaults. Wire them with
 * `jest.mock("livekit-client", () => require("../test-support/livekitFakes").liveKitClientModule)` and
 * `jest.mock("@livekit/react-native", () => require("../test-support/livekitFakes").reactNativeModule)`.
 */
export interface FakeState {
  /** Ordered log of audio-session and room operations, to assert call order. */
  log: string[];
  disconnects: number;
  micCalls: { enabled: boolean }[];
  /** setMicrophoneEnabled(true) rejects (e.g. microphone permission denied). */
  denyMicrophone: boolean;
  /** room.connect rejects. */
  failConnect: boolean;
  connects: { url: string; token: string }[];
  audio: { configured: unknown[]; started: number; stopped: number; outputs: string[]; selectFails: boolean; available: string[] };
  /** The next connect() waits for this promise, to model a slow join. */
  connectGate: Promise<void> | null;
  listeners: Map<string, (...args: unknown[]) => void>;
  globals: unknown[];
  iosManagement: unknown[];
}

function freshState(): FakeState {
  return {
    log: [],
    disconnects: 0,
    micCalls: [],
    denyMicrophone: false,
    failConnect: false,
    connects: [],
    audio: { configured: [], started: 0, stopped: 0, outputs: [], selectFails: false, available: ["speaker", "earpiece"] },
    connectGate: null,
    listeners: new Map(),
    globals: [],
    iosManagement: [],
  };
}

export const fake: FakeState = freshState();

export function resetFake(): void {
  Object.assign(fake, freshState());
}

class FakeRoom {
  localParticipant = {
    setMicrophoneEnabled: async (enabled: boolean) => {
      fake.log.push(`mic:${enabled}`);
      fake.micCalls.push({ enabled });
      if (enabled && fake.denyMicrophone) throw new Error("microphone denied");
    },
  };
  on(event: string, handler: (...args: unknown[]) => void) {
    fake.listeners.set(event, handler);
    return this;
  }
  async connect(url: string, token: string) {
    fake.log.push("connect");
    fake.connects.push({ url, token });
    if (fake.connectGate !== null) await fake.connectGate;
    if (fake.failConnect) throw new Error("connect failed");
  }
  async disconnect() {
    fake.log.push("disconnect");
    fake.disconnects += 1;
  }
}

export const liveKitClientModule = {
  Room: FakeRoom,
  RoomEvent: { ActiveSpeakersChanged: "activeSpeakersChanged", Disconnected: "disconnected" },
};

export const reactNativeModule = {
  registerGlobals(options: unknown) {
    fake.globals.push(options);
  },
  setupIOSAudioManagement(preferSpeaker: unknown) {
    fake.iosManagement.push(preferSpeaker);
    return () => {};
  },
  AndroidAudioTypePresets: { communication: { audioMode: "inCommunication" } },
  AudioSession: {
    configureAudio: async (config: unknown) => {
      fake.log.push("configure");
      fake.audio.configured.push(config);
    },
    startAudioSession: async () => {
      fake.log.push("start");
      fake.audio.started += 1;
    },
    stopAudioSession: async () => {
      fake.log.push("stop");
      fake.audio.stopped += 1;
    },
    getAudioOutputs: async () => fake.audio.available,
    selectAudioOutput: async (id: string) => {
      if (fake.audio.selectFails) throw new Error("routing failed");
      fake.log.push(`select:${id}`);
      fake.audio.outputs.push(id);
    },
  },
};
