import { AudioSession, registerGlobals } from "@livekit/react-native";
import { Room, RoomEvent } from "livekit-client";
import { Platform } from "react-native";

import { speakingView, type SpeakingView } from "../viewmodel/callState";

export interface CallRoom {
  setMuted(muted: boolean): Promise<void>;
  setSpeaker(on: boolean): Promise<void>;
  disconnect(): Promise<void>;
}

export interface RoomHandlers {
  onSpeaking: (view: SpeakingView) => void;
  onDisconnected: () => void;
}

let globalsRegistered = false;

function speakerOutput(on: boolean): string {
  if (Platform.OS === "ios") return on ? "force_speaker" : "default";
  return on ? "speaker" : "earpiece";
}

/**
 * Joins the LiveKit room with the token and server URL returned by `POST /v1/calls/:callId/token`
 * (nothing else may supply them). Audio only: the microphone is published, no video or data.
 * All media goes through the LiveKit server; the app never opens a peer-to-peer connection.
 */
export async function joinCallRoom(
  access: { serverUrl: string; token: string },
  handlers: RoomHandlers,
): Promise<CallRoom> {
  if (!globalsRegistered) {
    registerGlobals();
    globalsRegistered = true;
  }
  await AudioSession.startAudioSession();
  const room = new Room();
  room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => handlers.onSpeaking(speakingView(speakers)));
  room.on(RoomEvent.Disconnected, handlers.onDisconnected);
  try {
    await room.connect(access.serverUrl, access.token);
    await room.localParticipant.setMicrophoneEnabled(true);
  } catch (error) {
    await AudioSession.stopAudioSession();
    throw error;
  }
  return {
    setMuted: async (muted) => {
      await room.localParticipant.setMicrophoneEnabled(!muted);
    },
    setSpeaker: (on) => AudioSession.selectAudioOutput(speakerOutput(on)),
    disconnect: async () => {
      await room.disconnect();
      await AudioSession.stopAudioSession();
    },
  };
}
