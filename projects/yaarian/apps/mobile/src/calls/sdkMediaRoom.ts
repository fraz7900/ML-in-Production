import { defaultSchedule } from "../sync/resource";
import { readSelectedTransport, type SelectedTransport } from "./liveKitStats";
import type { CaptureTrack, MediaRoom, PublishableCaptureTrack, RoomPublication } from "./mediaTypes";
import { createSdkPublication, isLocalTrackPublished, type MuteIntent, type PublicationRoom, type SdkLocalTrack } from "./sdkPublication";

export interface EngineEventSource {
  on(event: string, handler: (...args: unknown[]) => void): unknown;
  off(event: string, handler: (...args: unknown[]) => void): unknown;
}

/**
 * The slice of the LiveKit `Room` this wrapper uses. The installed `Room` does not satisfy it structurally for two
 * reasons: `TrackPublishOptions["source"]` is the `Track.Source` enum rather than the `"microphone"` literal, and
 * `unpublishTrack` takes the SDK's own `LocalTrack` class rather than `SdkLocalTrack`. `callScope.ts` casts it.
 */
export interface SdkRoomLike extends Pick<PublicationRoom, "on" | "off"> {
  readonly state: string;
  readonly remoteParticipants: { readonly size: number };
  readonly engine?: EngineEventSource | undefined;
  connect(url: string, token: string, options?: { maxRetries: number; websocketTimeout: number; autoSubscribe: boolean }): Promise<unknown>;
  disconnect(): Promise<unknown> | void;
  readonly localParticipant: PublicationRoom["localParticipant"] & {
    publishTrack(track: MediaStreamTrack, options: { source: typeof MICROPHONE }): Promise<{ readonly track?: unknown }>;
    unpublishTrack(track: SdkLocalTrack, stopOnUnpublish: boolean): Promise<unknown>;
  };
}

export interface SdkMediaRoomOptions {
  schedule?: (run: () => void, delayMs: number) => () => void;
}

export interface SdkMediaRoom extends MediaRoom {
  /**
   * The transport and remote port of the connection this phone publishes on, or null when unknown. It says nothing about
   * the receiving connection. A transport reading is not proof that audio flows: bytes sent and received must be
   * checked separately; the app does not do this yet.
   */
  readPublishTransport(): Promise<SelectedTransport | null>;
}

const SDK_CONNECTED = "connected";
const SDK_DISCONNECTED_EVENT = "disconnected";
const SDK_STATE_EVENT = "connectionStateChanged";
const UNPUBLISHED_EVENT = "localTrackUnpublished";
const PEER_EVENTS = ["participantConnected", "participantDisconnected"] as const;
const RECONNECTING_STATES: readonly string[] = ["reconnecting", "signalReconnecting"];
/** `Track.Source.Microphone`, as a string literal so this module never loads the SDK. */
const MICROPHONE = "microphone";
/** Must stay below `RTCEngine.addTrack`'s 10 s timeout (`RTCEngine.ts:814-820`) so we stop and disconnect before it removes the sender. */
const PUBLISH_TIMEOUT_MS = 8_000;

/** Raw tracks already handed to a publish attempt; never published twice, even across rooms. */
const claimedTracks = new WeakSet<MediaStreamTrack>();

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

function findEnabledDescriptor(target: object): PropertyDescriptor | null {
  let proto: object | null = Object.getPrototypeOf(target) as object | null;
  while (proto !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, "enabled");
    if (descriptor !== undefined) return descriptor;
    proto = Object.getPrototypeOf(proto) as object | null;
  }
  return null;
}

/**
 * Overrides `enabled` on this one raw track object (configurable) using the prototype's getter/setter with `raw` as
 * `this`. Writing `false` always passes; writing `true` passes only while `isAllowed()` holds.
 */
function defineEnabledGate(raw: MediaStreamTrack, get: () => boolean, set: (value: boolean) => void, isAllowed: () => boolean): void {
  Object.defineProperty(raw, "enabled", {
    configurable: true,
    get() {
      return get.call(raw) as boolean;
    },
    set(value: boolean) {
      if (!value || isAllowed()) set.call(raw, value);
    },
  });
}

/**
 * The app's `MediaRoom` over one audio-only SDK `Room`, for one call. The microphone can open while a publish is still
 * negotiating, even after the track was disabled, and stays open until the connection closes. So a disconnect, a failed
 * publish and a late publish stop the tracks and ask the SDK to disconnect. A lost or reconnecting room stops the tracks
 * and tells `onDisconnected`, whose owner releases the room. Once closed it never publishes or unmutes again.
 */
export function createSdkMediaRoom(room: SdkRoomLike, options: SdkMediaRoomOptions = {}): SdkMediaRoom {
  const schedule = options.schedule ?? defaultSchedule;
  let closed = false;
  let watching = false;
  let tracks: readonly CaptureTrack[] = [];
  let current: SdkLocalTrack | null = null;
  const published = new WeakMap<RoomPublication, SdkLocalTrack>();

  const close = (): void => {
    closed = true;
    current = null;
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
    if (raw === null) {
      safeStop(track);
      throw new Error("capture_unavailable");
    }
    if (claimedTracks.has(raw)) {
      throw new Error("capture_unavailable"); // never stop the rightful owner's track
    }
    const engine = room.engine;
    if (closed || room.state !== SDK_CONNECTED || engine === undefined || typeof engine.on !== "function" || typeof engine.off !== "function") {
      safeStop(track);
      throw new Error("capture_unavailable");
    }
    claimedTracks.add(raw);
    const descriptor = findEnabledDescriptor(raw);
    const getEnabled = descriptor?.get;
    const setEnabled = descriptor?.set;
    if (typeof getEnabled !== "function" || typeof setEnabled !== "function") {
      safeStop(track);
      throw new Error("capture_unavailable");
    }
    if (!watching) watch(close); // covers a track whose publish is still pending, which the SDK would not stop
    watching = true;
    tracks = [...tracks, track];

    const muteIntent: MuteIntent = { wantMuted: false };
    let revoked = false;
    let settled = false;
    let timerFired = false;
    let attached = false;
    let cancelTimer: () => void = noop;
    const onEngineUnpublished = (): void => {
      if (!timerFired) revoked = true;
      safeStop(track);
      abandon();
    };

    let local: SdkLocalTrack | undefined;
    try {
      defineEnabledGate(raw, getEnabled, setEnabled, () => !muteIntent.wantMuted && !closed);
      engine.on(UNPUBLISHED_EVENT, onEngineUnpublished);
      attached = true;

      const publishPromise = room.localParticipant.publishTrack(raw, { source: MICROPHONE });
      publishPromise.then((result) => {
        if (!timerFired) return;
        safeStop(track);
        const late = result.track as SdkLocalTrack | undefined;
        if (late !== undefined) void room.localParticipant.unpublishTrack(late, true).catch(noop);
        abandon();
      }, noop);
      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        cancelTimer = schedule(() => {
          if (settled) return;
          timerFired = true;
          safeStop(track);
          abandon();
          reject(new Error("publish_failed"));
        }, PUBLISH_TIMEOUT_MS);
      });
      local = (await Promise.race([publishPromise, timeoutPromise])).track as SdkLocalTrack | undefined;
    } catch {
      safeStop(track);
      abandon(); // a sender may already exist
      throw new Error(revoked ? "publish_revoked" : "publish_failed"); // the SDK's message can carry a URL or a token
    } finally {
      settled = true;
      cancelTimer();
      if (attached) {
        try {
          engine.off(UNPUBLISHED_EVENT, onEngineUnpublished);
        } catch {
          // nothing to report without a log line
        }
      }
    }
    // a publication that already lost its track was unpublished before this continuation ran
    if (closed || revoked || timerFired || local === undefined) {
      safeStop(track);
      // not awaited: it negotiates, and may never answer
      if (local !== undefined) void room.localParticipant.unpublishTrack(local, true).catch(noop);
      abandon();
      throw new Error(revoked ? "publish_revoked" : timerFired ? "publish_failed" : "publish_revoked");
    }
    const publication = createSdkPublication({
      room,
      track,
      local,
      isClosed: () => closed,
      stopTrack: () => safeStop(track),
      muteIntent,
      onUnpublished: () => {
        if (current === local) current = null;
      },
    });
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
    get hasPeer(): boolean {
      return room.remoteParticipants.size > 0; // the SDK fills this on connecting without an event
    },
    onPeerChange: (listener) => {
      for (const event of PEER_EVENTS) room.on(event, listener);
      return () => {
        for (const event of PEER_EVENTS) room.off(event, listener);
      };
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
      if (local === null || closed) return null;
      try {
        const report = await local.getRTCStatsReport();
        if (closed || current !== local || !isLocalTrackPublished(room, local)) return null;
        return readSelectedTransport(report);
      } catch {
        return null; // the error text is not passed on: it may name an address
      }
    },
  };
}
