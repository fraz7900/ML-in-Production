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
   * Joins the room. Resolves `"connected"` only when a live, unmuted audio publication exists, `"stopped"`
   * when the media was torn down first (nothing is left running), and rejects after full cleanup when the
   * join fails (e.g. microphone denied, or no valid audio publication).
   */
  join(access: { serverUrl: string; token: string }, handlers: RoomHandlers): Promise<"connected" | "stopped">;
  setMuted(muted: boolean): Promise<void>;
  /** Selects the output; resolves only after the routing change succeeded. */
  setSpeaker(on: boolean): Promise<void>;
  /**
   * Stops everything now: marks it closed and stops every local capture track synchronously, then
   * disconnects (falling back to unpublishing if that fails) and ends the audio session. Idempotent.
   */
  teardown(): Promise<void>;
  readonly closed: boolean;
}

/** The parts of a local track publication this module touches (kept structural so fakes stay small). */
interface PublicationLike {
  kind?: string;
  isMuted?: boolean;
  track?: { stop?: () => void; mediaStreamTrack?: { stop?: () => void } } | undefined;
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

/** Which media instance started the live audio session; only that instance may stop it. */
let sessionOwner: symbol | null = null;

function stopTrack(publication: PublicationLike | undefined | null): void {
  const track = publication?.track;
  for (const stop of [() => track?.stop?.(), () => track?.mediaStreamTrack?.stop?.()]) {
    try {
      stop();
    } catch {
      // Keep stopping the rest: a failing track must not leave another one capturing.
    }
  }
}

/** One instance per call. */
export function createCallMedia(): CallMedia {
  let closed = false;
  let room: Room | null = null;
  let sessionStarted = false;
  let tearingDown: Promise<void> | null = null;
  const owner = Symbol("call-media");

  const localPublications = (): PublicationLike[] => {
    try {
      return room === null ? [] : [...(room.localParticipant.trackPublications.values() as Iterable<PublicationLike>)];
    } catch {
      return [];
    }
  };

  const stopCapture = (): void => {
    for (const publication of localPublications()) stopTrack(publication);
  };

  const cleanup = (): Promise<void> => {
    if (tearingDown !== null) return tearingDown;
    // Capture stops synchronously, before anything awaits, whatever happens to the disconnect afterwards.
    stopCapture();
    const current = room;
    tearingDown = (async () => {
      try {
        await current?.disconnect();
      } catch {
        // The disconnect failed: unpublish and stop every local track ourselves.
        for (const publication of localPublications()) {
          try {
            const track = publication.track;
            if (track !== undefined) await current?.localParticipant.unpublishTrack(track as never, true);
          } catch {
            // Nothing more to do for this track.
          }
          stopTrack(publication);
        }
      } finally {
        room = null;
        if (sessionStarted) {
          sessionStarted = false;
          await serial(async () => {
            if (sessionOwner !== owner) return;
            sessionOwner = null;
            await AudioSession.stopAudioSession();
          }).catch(() => undefined);
        }
      }
    })();
    return tearingDown;
  };

  const join: CallMedia["join"] = async (access, handlers) => {
    try {
      if (closed) return "stopped";
      ensureGlobals();
      await AudioSession.configureAudio({
        android: {
          preferredOutputList: [...EARPIECE_FIRST_ANDROID_ORDER],
          audioTypeOptions: AndroidAudioTypePresets.communication,
        },
        ios: { defaultOutput: "earpiece" },
      });
      if (closed) return "stopped";
      sessionStarted = true;
      await serial(async () => {
        sessionOwner = owner;
        await AudioSession.startAudioSession();
      });
      if (closed) return "stopped";
      // The room is stored BEFORE connecting so a teardown can abort a connect in progress.
      const joining = new Room();
      room = joining;
      joining.on(RoomEvent.ActiveSpeakersChanged, (speakers) => handlers.onSpeaking(speakingView(speakers)));
      joining.on(RoomEvent.Disconnected, () => {
        if (!closed) handlers.onDisconnected();
      });
      await joining.connect(access.serverUrl, access.token);
      if (closed) return "stopped";
      const publication = (await joining.localParticipant.setMicrophoneEnabled(true)) as PublicationLike | undefined;
      if (closed) {
        // A publication that finished after teardown began is stopped at once.
        stopTrack(publication);
        return "stopped";
      }
      if (publication === undefined || publication.kind !== "audio" || publication.isMuted === true || publication.track === undefined) {
        stopTrack(publication);
        throw new Error("no audio publication");
      }
      return "connected";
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
