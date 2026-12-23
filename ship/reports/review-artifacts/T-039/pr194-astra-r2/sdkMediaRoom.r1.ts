import { readSelectedTransport, type SelectedTransport } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/projects/yaarian/apps/mobile/src/calls/liveKitStats";
import type { CaptureTrack, MediaRoom, PublishableCaptureTrack, RoomPublication } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/projects/yaarian/apps/mobile/src/calls/mediaTypes";
import { createSdkPublication, type PublicationRoom, type SdkLocalTrack } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/projects/yaarian/apps/mobile/src/calls/sdkPublication";

/** The slice of the LiveKit `Room` this wrapper uses (the real class satisfies it structurally). */
export interface SdkRoomLike extends Pick<PublicationRoom, "on" | "off"> {
  readonly state: string;
  connect(url: string, token: string, options?: { maxRetries: number; websocketTimeout: number; autoSubscribe: boolean }): Promise<unknown>;
  disconnect(): Promise<unknown> | void;
  readonly localParticipant: PublicationRoom["localParticipant"] & {
    publishTrack(track: MediaStreamTrack, options: { source: string }): Promise<{ readonly track?: unknown }>;
    unpublishTrack(track: SdkLocalTrack, stopOnUnpublish: boolean): Promise<unknown>;
  };
}

export interface SdkMediaRoom extends MediaRoom {
  /**
   * The transport and remote port of the connection this phone publishes on, or null when unknown. It says nothing about
   * the receiving connection. A transport reading is not proof that audio flows: bytes sent and received are checked
   * separately.
   */
  readPublishTransport(): Promise<SelectedTransport | null>;
}

const SDK_CONNECTED = "connected";
const SDK_DISCONNECTED_EVENT = "disconnected";
const SDK_STATE_EVENT = "connectionStateChanged";
const RECONNECTING_STATES: readonly string[] = ["reconnecting", "signalReconnecting"];
/** `Track.Source.Microphone`, as a string so this module never loads the SDK. */
const MICROPHONE = "microphone";

const noop = (): void => undefined;

/** A live raw audio track, or null: nothing else (least of all a camera) may reach the SDK. */
function rawAudio(track: CaptureTrack): MediaStreamTrack | null {
  const raw = (track as Partial<PublishableCaptureTrack>).mediaStreamTrack;
  return raw !== undefined && raw !== null && raw.kind === "audio" && raw.readyState === "live" ? raw : null;
}

/** A stop that throws must not keep the other tracks running or the connection open. */
function safeStop(track: CaptureTrack): void {
  try {
    track.stop();
  } catch {
    // nothing to report without a log line, and the caller goes on to disconnect
  }
}

/**
 * The app's `MediaRoom` over one audio-only SDK `Room`, for one call. The microphone can open while a publish is still
 * negotiating, even after the track was disabled, and stays open until the connection closes. So a disconnect, a failed
 * publish and a late publish stop the tracks and ask the SDK to disconnect. A lost or reconnecting room stops the tracks
 * and tells `onDisconnected`, whose owner releases the room. Once closed it never publishes or unmutes again.
 */
export function createSdkMediaRoom(room: SdkRoomLike): SdkMediaRoom {
  let closed = false;
  let watching = false;
  let tracks: readonly CaptureTrack[] = [];
  let current: SdkLocalTrack | null = null;
  const published = new WeakMap<RoomPublication, SdkLocalTrack>();

  const close = (): void => {
    closed = true;
    for (const track of tracks) safeStop(track);
  };
  const disconnect = (): Promise<void> | void => {
    close(); // stop first, then disconnect
    const result = room.disconnect();
    return result === undefined ? undefined : result.then(noop);
  };
  /** Disconnects without waiting and without throwing: used where a publish has already failed. */
  const abandon = (): void => {
    try {
      void Promise.resolve(disconnect()).catch(noop);
    } catch {
      // the tracks are already stopped; the call's own release asks again
    }
  };

  /** Runs `lost` when the SDK drops the room or starts to reconnect it. A reconnect ends the call. */
  const watch = (lost: () => void): (() => void) => {
    const onState = (): void => {
      if (RECONNECTING_STATES.includes(room.state)) lost();
    };
    room.on(SDK_DISCONNECTED_EVENT, lost);
    room.on(SDK_STATE_EVENT, onState);
    return () => {
      room.off(SDK_DISCONNECTED_EVENT, lost);
      room.off(SDK_STATE_EVENT, onState);
    };
  };

  const publishAudio = async (track: CaptureTrack): Promise<RoomPublication> => {
    const raw = rawAudio(track);
    if (raw === null || closed || room.state !== SDK_CONNECTED) {
      safeStop(track);
      throw new Error("capture_unavailable");
    }
    if (!watching) watch(close); // covers a track whose publish is still pending, which the SDK would not stop
    watching = true;
    tracks = [...tracks, track];

    let local: SdkLocalTrack | undefined;
    try {
      local = (await room.localParticipant.publishTrack(raw, { source: MICROPHONE })).track as SdkLocalTrack | undefined;
    } catch {
      safeStop(track);
      abandon(); // a sender may already exist
      throw new Error("publish_failed"); // the SDK's message can carry a URL or a token
    }
    // a publication that already lost its track was unpublished before this continuation ran
    if (closed || local === undefined) {
      safeStop(track);
      // not awaited: it negotiates, and may never answer
      if (local !== undefined) void room.localParticipant.unpublishTrack(local, true).catch(noop);
      abandon();
      throw new Error("publish_revoked");
    }
    const publication = createSdkPublication({ room, track, local, isClosed: () => closed, stopTrack: () => safeStop(track) });
    current = local;
    published.set(publication, local);
    return publication;
  };

  return {
    get connected(): boolean {
      return room.state === SDK_CONNECTED; // never hidden by `closed`: a late connect is disconnected only if this is true
    },
    connect: (url, token, options) => room.connect(url, token, { ...options, autoSubscribe: true }),
    disconnect,
    onDisconnected: (listener) => {
      let reported = false;
      return watch(() => {
        if (reported) return;
        reported = true;
        listener();
      });
    },
    publishAudio,
    unpublish: async (publication) => {
      const local = published.get(publication);
      if (local === undefined) return;
      safeStop(publication.track); // never unpublish a track that was not stopped first
      if (current === local) current = null;
      await room.localParticipant.unpublishTrack(local, true);
    },
    readPublishTransport: async () => {
      const local = current;
      if (local === null) return null;
      try {
        const report = await local.getRTCStatsReport();
        return closed ? null : readSelectedTransport(report);
      } catch {
        return null; // the error text is not passed on: it may name an address
      }
    },
  };
}
