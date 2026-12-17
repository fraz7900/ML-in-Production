import {
  AndroidAudioTypePresets,
  AudioSession,
  registerGlobals,
  setupIOSAudioManagement,
} from "@livekit/react-native";
import { Room, RoomEvent } from "livekit-client";
import { Platform } from "react-native";

import { speakingView, type SpeakingView } from "../viewmodel/callState";
import { EARPIECE_FIRST_ANDROID_ORDER, outputFor } from "./audioRoute";

export interface RoomHandlers {
  onSpeaking: (view: SpeakingView) => void;
  /** The room dropped on its own (not because we tore it down). */
  onDisconnected: () => void;
}

export interface CallMedia {
  /**
   * Joins the room. Resolves `true` when joined, `false` when the media was torn down first (nothing is
   * left running), and rejects after full cleanup when the join fails (e.g. microphone denied).
   */
  join(access: { serverUrl: string; token: string }, handlers: RoomHandlers): Promise<boolean>;
  setMuted(muted: boolean): Promise<void>;
  /** Selects the output; resolves only after the routing change succeeded. */
  setSpeaker(on: boolean): Promise<void>;
  /** Stops everything now (synchronously marks it closed) and resolves when cleanup finished. */
  teardown(): Promise<void>;
  readonly closed: boolean;
}

let globalsReady = false;

/** Once, while disconnected: no automatic iOS speaker preference (we are earpiece-first). */
function ensureGlobals(): void {
  if (globalsReady) return;
  registerGlobals({ autoConfigureAudioSession: false });
  if (Platform.OS === "ios") setupIOSAudioManagement(false);
  globalsReady = true;
}

/** Audio-session start/stop are serialized so an old call's stop can never end a new call's session. */
let audioQueue: Promise<unknown> = Promise.resolve();
function serial<T>(operation: () => Promise<T>): Promise<T> {
  const run = audioQueue.then(operation, operation);
  audioQueue = run.catch(() => undefined);
  return run;
}

/** One instance per call. */
export function createCallMedia(): CallMedia {
  let closed = false;
  let room: Room | null = null;
  let sessionStarted = false;

  const cleanup = async (): Promise<void> => {
    const current = room;
    room = null;
    try {
      await current?.disconnect();
    } catch {
      // Nothing to do: the room is being dropped either way.
    } finally {
      if (sessionStarted) {
        sessionStarted = false;
        await serial(() => AudioSession.stopAudioSession()).catch(() => undefined);
      }
    }
  };

  const join: CallMedia["join"] = async (access, handlers) => {
    try {
      if (closed) return false;
      ensureGlobals();
      await AudioSession.configureAudio({
        android: {
          preferredOutputList: [...EARPIECE_FIRST_ANDROID_ORDER],
          audioTypeOptions: AndroidAudioTypePresets.communication,
        },
        ios: { defaultOutput: "earpiece" },
      });
      if (closed) return false;
      sessionStarted = true;
      await serial(() => AudioSession.startAudioSession());
      if (closed) return false;
      // The room is stored BEFORE connecting so a teardown can abort a connect in progress.
      const joining = new Room();
      room = joining;
      joining.on(RoomEvent.ActiveSpeakersChanged, (speakers) => handlers.onSpeaking(speakingView(speakers)));
      joining.on(RoomEvent.Disconnected, () => {
        if (!closed) handlers.onDisconnected();
      });
      await joining.connect(access.serverUrl, access.token);
      if (closed) return false;
      await joining.localParticipant.setMicrophoneEnabled(true);
      return !closed;
    } catch (error) {
      await cleanup();
      throw error;
    } finally {
      if (closed) await cleanup();
    }
  };

  return {
    join,
    setMuted: async (muted) => {
      if (closed || room === null) throw new Error("not in a call");
      await room.localParticipant.setMicrophoneEnabled(!muted);
    },
    setSpeaker: async (on) => {
      if (closed || room === null) throw new Error("not in a call");
      const outputs = await AudioSession.getAudioOutputs();
      const target = outputFor(Platform.OS, on, outputs);
      if (target === null) throw new Error("that output is not available");
      await AudioSession.selectAudioOutput(target);
    },
    teardown: () => {
      closed = true;
      return cleanup();
    },
    get closed() {
      return closed;
    },
  };
}
