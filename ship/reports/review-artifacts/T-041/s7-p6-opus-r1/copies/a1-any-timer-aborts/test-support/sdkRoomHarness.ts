/**
 * The installed SDK (`livekit-client` 2.26.3) and the installed native track class (`@livekit/react-native-webrtc`
 * 150.2.0), with fakes only below them: the native module, and the engine's signal and peer-connection calls. Publish,
 * unpublish, mute, republish and disconnect are the SDK's own code, so what a test proves about them holds for the
 * version that ships.
 */
import { NativeModules } from "react-native";

import type { CaptureTrack } from "../src/calls/mediaTypes";
import type { SdkRoomLike } from "../src/calls/sdkMediaRoom";
import { deferred } from "./storageFakes";

type Deferred<T> = ReturnType<typeof deferred<T>>;

/** The native side of the WebRTC module: which local tracks are enabled and which were freed. */
export interface NativeSide {
  readonly calls: string[];
}

/** The installed `MediaStreamTrack`, as far as the tests drive it. */
export interface RawTrack {
  readonly id: string;
  readonly kind: string;
  readonly readyState: string;
  readonly muted: boolean;
  enabled: boolean;
  stop(): void;
  dispatchEvent(event: { type: string }): unknown;
}

/** A capture track as the native bridge will report it: it reads its state from the raw track it owns. */
export interface HarnessTrack extends CaptureTrack {
  readonly mediaStreamTrack: MediaStreamTrack;
  readonly raw: RawTrack;
  change(): void;
}

/** The SDK's own `LocalTrackPublication`, as far as the tests read it. */
export interface HarnessPublication {
  readonly trackSid: string;
  readonly source: string;
  readonly track: { readonly source: string; readonly isUserProvided: boolean; readonly mediaStreamTrack: unknown; pauseUpstream(): Promise<void>; on(event: string, handler: () => void): unknown };
  unmute(): Promise<unknown>;
}

/** The real `Room`, with the internal entry points a server or a reconnect would reach. */
export interface HarnessRoom extends SdkRoomLike {
  setAndEmitConnectionState(state: string): boolean;
  emit(event: string): boolean;
  listenerCount(event: string): number;
  readonly localParticipant: Omit<SdkRoomLike["localParticipant"], "trackPublications"> & {
    handleLocalTrackUnpublished(response: { trackSid: string }): void;
    readonly trackPublications: ReadonlyMap<string, HarnessPublication>;
  };
}

/** The engine calls the harness stands in for. */
interface Engine {
  _isClosed: boolean;
  pcManager: unknown;
  readonly client: object;
  createSender: () => Promise<unknown>;
  addTrack: (request: { source: number; type: number; muted: boolean }) => Promise<unknown>;
  negotiate: () => Promise<void>;
  removeTrack: () => boolean;
  updateMuteStatus: (sid: string, muted: boolean) => void;
}

type WiredRoom = HarnessRoom & {
  readonly engine: Engine;
  readonly localParticipant: HarnessRoom["localParticipant"] & { permissions: unknown };
  setStatsLogging: (enabled: boolean) => void;
  setupLocalParticipantEvents(): void;
};

/** The awaits inside the SDK's publish and unpublish that a test can hold open. */
export type EngineStep = "createSender" | "addTrack" | "negotiate";

export interface SdkHarness {
  readonly room: HarnessRoom;
  readonly native: NativeSide;
  /** One ordered log of every effect the SDK has on the engine. */
  readonly log: string[];
  /** True once the peer connections were closed: nothing can be sending after that. */
  readonly closed: () => boolean;
  /** The next call of `step` stays pending until the returned deferred settles. */
  hold(step: EngineStep): Deferred<void>;
  reached(step: EngineStep): number;
  rawTrack(id?: string): RawTrack;
  captureTrack(id?: string): HarnessTrack;
  /** What `sender.getStats()` resolves to, in the Android module's JSON form (`StringUtils.statsToJSON`). */
  setStats(entries: unknown): void;
  failStats(error: unknown): void;
}

export interface Sdk {
  readonly lk: typeof import("livekit-client");
  harness(): SdkHarness;
}

export function loadSdk(): Sdk {
  const native: NativeSide = { calls: [] };
  (NativeModules as Record<string, unknown>)["LKRNWebRTCModule"] = {
    addListener: () => undefined,
    removeListeners: () => undefined,
    mediaStreamTrackSetEnabled: (_pc: number, id: string, enabled: boolean) => native.calls.push(`enabled:${id}:${enabled}`),
    mediaStreamTrackRelease: (id: string) => native.calls.push(`release:${id}`),
  };
  // The native track class reads the module above when it is first required, so both requires come after it.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Track = (require("@livekit/react-native-webrtc/lib/commonjs/MediaStreamTrack") as { default: new (info: object) => RawTrack }).default;
  const globals = globalThis as unknown as Record<string, unknown>;
  globals["MediaStreamTrack"] = Track;
  globals["MediaStream"] = class {
    constructor(private readonly tracks: unknown[] = []) {}
    getTracks() {
      return this.tracks;
    }
  };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const lk = require("livekit-client") as typeof import("livekit-client");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { TrackInfo } = require("@livekit/protocol") as { TrackInfo: new (fields: object) => object };
  lk.setLogLevel("silent");

  const harness = (): SdkHarness => {
    const log: string[] = [];
    const held = new Map<EngineStep, Deferred<void>[]>();
    const counts = new Map<EngineStep, number>();
    let closed = false;
    let publications = 0;
    let stats: () => Promise<unknown> = () => Promise.resolve(new Map());

    const step = async (name: EngineStep): Promise<void> => {
      counts.set(name, (counts.get(name) ?? 0) + 1);
      log.push(`engine:${name}`);
      const [gate, ...rest] = held.get(name) ?? [];
      if (gate === undefined) return;
      held.set(name, rest);
      await gate.promise;
    };

    const room = new lk.Room() as unknown as WiredRoom;
    const engine = room.engine;
    const open = (): void => {
      engine._isClosed = false;
      engine.pcManager = {
        currentState: 2,
        publisher: { getTransceivers: () => [] },
        close: async () => {
          closed = true;
          log.push("engine:pc-closed");
        },
      };
    };
    Object.defineProperty(engine.client, "currentState", { get: () => 1, configurable: true });
    engine.createSender = async () => {
      // The SDK refuses to start a sender on a closed connection (RTCEngine.ts createTransceiverRTCRtpSender). A call
      // already held here when the connection closes may still answer: the latest a publish can succeed.
      if (closed) throw new Error("publisher is closed");
      await step("createSender");
      return { transport: { state: "connected" }, replaceTrack: async () => undefined, getStats: () => stats() };
    };
    engine.addTrack = async (request) => {
      await step("addTrack");
      publications += 1;
      // the server echoes what was asked for
      return new TrackInfo({ sid: `TR_${publications}`, source: request.source, type: request.type, muted: request.muted });
    };
    engine.negotiate = () => step("negotiate");
    engine.removeTrack = () => {
      log.push("engine:removeTrack");
      return true;
    };
    engine.updateMuteStatus = (_sid, muted) => void log.push(`engine:mute:${muted}`);
    open();
    room.setStatsLogging = () => undefined; // a repeating debug-log timer that would keep the test process alive
    room.localParticipant.permissions = { canPublish: true, canPublishSources: [] };
    room.setupLocalParticipantEvents(); // normally wired by connect() (CoreRoom.ts:1056)
    room.connect = async () => {
      log.push("room:connect");
      room.setAndEmitConnectionState("connected");
    };
    const disconnect = room.disconnect;
    room.disconnect = () => {
      log.push("room:disconnect");
      return disconnect();
    };
    room.setAndEmitConnectionState("connected");

    const rawTrack = (id = "mst1"): RawTrack =>
      new Track({ id, kind: "audio", remote: false, constraints: {}, enabled: true, settings: {}, peerConnectionId: -1, readyState: "live" });

    const captureTrack = (id = "mst1"): HarnessTrack => {
      const raw = rawTrack(id);
      let listeners: (() => void)[] = [];
      return {
        id,
        raw,
        mediaStreamTrack: raw as unknown as MediaStreamTrack,
        get live() {
          return raw.readyState === "live";
        },
        get enabled() {
          return raw.enabled;
        },
        get nativeMuted() {
          return raw.muted;
        },
        stop: () => {
          log.push(`track:stop:${id}`);
          raw.stop();
        },
        setEnabled: (enabled) => {
          raw.enabled = enabled;
        },
        onChange: (listener) => {
          listeners = [...listeners, listener];
          return () => {
            listeners = listeners.filter((item) => item !== listener);
          };
        },
        change: () => listeners.forEach((listener) => listener()),
      };
    };

    return {
      room,
      native,
      log,
      closed: () => closed,
      hold: (name) => {
        const gate = deferred<void>();
        held.set(name, [...(held.get(name) ?? []), gate]);
        return gate;
      },
      reached: (name) => counts.get(name) ?? 0,
      rawTrack,
      captureTrack,
      setStats: (entries) => {
        stats = () => Promise.resolve(new Map(JSON.parse(JSON.stringify(entries)) as [string, unknown][]));
      },
      failStats: (error) => {
        stats = () => Promise.reject(error);
      },
    };
  };

  return { lk, harness };
}
