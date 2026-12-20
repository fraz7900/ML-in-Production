import type { MediaRoom, RoomPublication } from "./mediaTypes";

/** The slice of the LiveKit `Room` this wrapper uses (the real class satisfies it structurally). */
export interface SdkRoomLike {
  readonly state: string;
  connect(url: string, token: string, options?: { maxRetries: number; websocketTimeout: number; autoSubscribe: boolean }): Promise<unknown>;
  disconnect(): Promise<unknown> | void;
  on(event: string, handler: () => void): unknown;
  off(event: string, handler: () => void): unknown;
}

const SDK_CONNECTED = "connected";
const SDK_DISCONNECTED_EVENT = "disconnected";

/**
 * The app's `MediaRoom` over one audio-only SDK `Room`. Publishing is unavailable until native capture is measured on
 * devices (see `captureConfig`): `publishAudio` rejects with a fixed code, so the room can only listen.
 */
export function createSdkMediaRoom(room: SdkRoomLike): MediaRoom {
  return {
    get connected(): boolean {
      return room.state === SDK_CONNECTED;
    },
    connect: (url, token, options) => room.connect(url, token, { ...options, autoSubscribe: true }),
    disconnect: () => {
      const result = room.disconnect();
      return result === undefined ? undefined : result.then(() => undefined);
    },
    onDisconnected: (listener) => {
      room.on(SDK_DISCONNECTED_EVENT, listener);
      return () => void room.off(SDK_DISCONNECTED_EVENT, listener);
    },
    publishAudio: (): Promise<RoomPublication> => Promise.reject(new Error("capture_unavailable")),
    unpublish: () => Promise.resolve(),
  };
}
