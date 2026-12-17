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
  /** What setMicrophoneEnabled(true) returns: a realistic audio publication, nothing, a muted one, or a rejection. */
  micResult: "ok" | "undefined" | "muted" | "reject";
  /** setMicrophoneEnabled(true) waits for this promise before returning (a slow publication). */
  micGate: Promise<void> | null;
  /** room.disconnect rejects. */
  disconnectFails: boolean;
  /** Every local audio track ever published, with how often it was stopped. */
  tracks: { stopped: number; mediaStopped: number; unpublished: number }[];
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
    micResult: "ok",
    micGate: null,
    disconnectFails: false,
    tracks: [],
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

function makePublication(isMuted: boolean) {
  const record = { stopped: 0, mediaStopped: 0, unpublished: 0 };
  fake.tracks.push(record);
  return {
    kind: "audio",
    isMuted,
    track: {
      kind: "audio",
      stop: () => {
        record.stopped += 1;
      },
      mediaStreamTrack: {
        stop: () => {
          record.mediaStopped += 1;
        },
      },
      record,
    },
  };
}

class FakeRoom {
  localParticipant = {
    trackPublications: new Map<string, ReturnType<typeof makePublication>>(),
    setMicrophoneEnabled: async (enabled: boolean) => {
      fake.log.push(`mic:${enabled}`);
      fake.micCalls.push({ enabled });
      if (!enabled) return undefined;
      if (fake.denyMicrophone || fake.micResult === "reject") throw new Error("microphone denied");
      if (fake.micGate !== null) await fake.micGate;
      if (fake.micResult === "undefined") return undefined;
      const publication = makePublication(fake.micResult === "muted");
      this.localParticipant.trackPublications.set(`TR_${fake.tracks.length}`, publication);
      return publication;
    },
    unpublishTrack: async (track: { record: { unpublished: number } }) => {
      fake.log.push("unpublish");
      track.record.unpublished += 1;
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
    if (fake.disconnectFails) throw new Error("disconnect failed");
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
