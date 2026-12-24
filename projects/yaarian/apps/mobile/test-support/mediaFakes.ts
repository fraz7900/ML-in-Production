import type { AudioAck, AudioBridge } from "../src/calls/audioQueue";
import type { MediaJoinRequest } from "../src/calls/callTypes";
import type { CaptureBridge, CaptureTrack, MediaRoom, RoomPublication } from "../src/calls/mediaTypes";
import { START_MS, validToken } from "./callFakes";
import { deferred } from "./storageFakes";

export const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 60; turn += 1) await Promise.resolve();
};

export const STARTED: AudioAck = { applied: true, sessionActive: true, route: "default" };
export const STOPPED: AudioAck = { applied: true, sessionActive: false, route: "default" };

/** One ordered log shared by every fake: the order of effects is the assertion. */
export type Log = string[];

export class FakeAudioBridge implements AudioBridge {
  failStart = false;
  held: { op: string; resolve: (ack: AudioAck) => void }[] = [];
  holdStop = false;
  constructor(private readonly log: Log) {}
  start = async (config: { earpieceFirst: true }): Promise<AudioAck> => {
    this.log.push(`audio:start:${config.earpieceFirst}`);
    if (this.failStart) throw new Error("native");
    return STARTED;
  };
  stop = (): Promise<AudioAck> => {
    this.log.push("audio:stop");
    if (!this.holdStop) return Promise.resolve(STOPPED);
    const wait = deferred<AudioAck>();
    this.held.push({ op: "stop", resolve: wait.resolve });
    return wait.promise;
  };
  setRoute = async (route: string): Promise<AudioAck> => {
    this.log.push(`audio:route:${route}`);
    return { ...STARTED, route: route as AudioAck["route"] };
  };
}

export class FakeTrack implements CaptureTrack {
  stops = 0;
  live = true;
  enabled = true;
  nativeMuted = false;
  private listeners: (() => void)[] = [];
  constructor(readonly id: string, private readonly log: Log) {}
  stop = (): void => {
    this.stops += 1;
    this.live = false;
    this.log.push(`track:stop:${this.id}`);
  };
  setEnabled = (enabled: boolean): void => {
    this.enabled = enabled;
  };
  onChange = (listener: () => void): (() => void) => {
    this.listeners = [...this.listeners, listener];
    return () => {
      this.listeners = this.listeners.filter((item) => item !== listener);
    };
  };
  change(): void {
    for (const listener of this.listeners) listener();
  }
}

export class FakePublication implements RoomPublication {
  kind: "audio" | "video" = "audio";
  muted = false;
  sdkTrackMuted = false;
  muteCalls: boolean[] = [];
  private listeners: (() => void)[] = [];
  constructor(readonly track: CaptureTrack) {}
  setMuted = async (muted: boolean): Promise<void> => {
    this.muteCalls.push(muted);
    this.muted = muted;
    this.change();
  };
  onChange = (listener: () => void): (() => void) => {
    this.listeners = [...this.listeners, listener];
    return () => {
      this.listeners = this.listeners.filter((item) => item !== listener);
    };
  };
  change(): void {
    for (const listener of this.listeners) listener();
  }
}

export class FakeRoom implements MediaRoom {
  connected = false;
  connectCalls: { url: string; token: string; options: unknown }[] = [];
  pendingConnect: ReturnType<typeof deferred<void>> | null = null;
  holdConnect = false;
  holdPublish = false;
  pendingPublish: { track: CaptureTrack; resolve: (publication: RoomPublication) => void; reject: (error: unknown) => void }[] = [];
  disconnectBehaviour: "ok" | "throw" | "reject" = "ok";
  disconnects = 0;
  unpublished: RoomPublication[] = [];
  publications: FakePublication[] = [];
  hasPeer = false;
  private listeners: (() => void)[] = [];
  private peerListeners: (() => void)[] = [];
  constructor(private readonly log: Log) {}

  connect = (url: string, token: string, options: { maxRetries: number; websocketTimeout: number }): Promise<unknown> => {
    this.log.push("room:connect");
    this.connectCalls.push({ url, token, options });
    if (this.holdConnect) {
      this.pendingConnect = deferred<void>();
      return this.pendingConnect.promise.then(() => {
        this.connected = true;
      });
    }
    this.connected = true;
    return Promise.resolve();
  };

  disconnect = (): Promise<void> | void => {
    this.log.push("room:disconnect");
    this.disconnects += 1;
    this.connected = false;
    if (this.disconnectBehaviour === "throw") throw new Error("native");
    if (this.disconnectBehaviour === "reject") return Promise.reject(new Error("native"));
    return Promise.resolve();
  };

  onDisconnected = (listener: () => void): (() => void) => {
    this.listeners = [...this.listeners, listener];
    return () => {
      this.listeners = this.listeners.filter((item) => item !== listener);
    };
  };

  onPeerChange = (listener: () => void): (() => void) => {
    this.peerListeners = [...this.peerListeners, listener];
    return () => {
      this.peerListeners = this.peerListeners.filter((item) => item !== listener);
    };
  };

  /** The other participant joins or leaves: as the SDK, the flag first, then the listeners. */
  setPeer(present: boolean): void {
    this.hasPeer = present;
    for (const listener of this.peerListeners) listener();
  }

  publishAudio = (track: CaptureTrack): Promise<RoomPublication> => {
    this.log.push(`room:publish:${track.id}`);
    if (this.holdPublish) {
      const wait = deferred<RoomPublication>();
      this.pendingPublish.push({ track, resolve: wait.resolve, reject: wait.reject });
      return wait.promise;
    }
    const publication = new FakePublication(track);
    this.publications.push(publication);
    return Promise.resolve(publication);
  };

  unpublish = (publication: RoomPublication): Promise<void> => {
    this.log.push(`room:unpublish:${publication.track.id}`);
    this.unpublished.push(publication);
    return Promise.resolve();
  };

  /** The room reports a disconnect (remote end, network): the SDK flips its state first, then notifies. */
  emitDisconnected(): void {
    this.connected = false;
    for (const listener of this.listeners) listener();
  }

  completePublish(index = 0): FakePublication {
    const pending = this.pendingPublish[index];
    if (pending === undefined) throw new Error("no publish pending");
    const publication = new FakePublication(pending.track);
    this.publications.push(publication);
    pending.resolve(publication);
    return publication;
  }
}

export class FakeCapture implements CaptureBridge {
  permission: "granted" | "denied" = "granted";
  holdPermission = false;
  holdAcquire = false;
  permissionRequests = 0;
  acquires: { leaseId: number; signal: AbortSignal }[] = [];
  pendingPermission: ReturnType<typeof deferred<"granted" | "denied">> | null = null;
  pendingAcquire: ReturnType<typeof deferred<CaptureTrack | null>> | null = null;
  tracks: FakeTrack[] = [];
  constructor(private readonly log: Log) {}

  requestPermission = (): Promise<"granted" | "denied"> => {
    this.permissionRequests += 1;
    this.log.push("capture:permission");
    if (this.holdPermission) {
      this.pendingPermission = deferred<"granted" | "denied">();
      return this.pendingPermission.promise;
    }
    return Promise.resolve(this.permission);
  };

  acquire = (request: { leaseId: number; signal: AbortSignal }): Promise<CaptureTrack | null> => {
    this.log.push("capture:acquire");
    this.acquires.push(request);
    const track = new FakeTrack(`t${this.tracks.length + 1}`, this.log);
    this.tracks.push(track);
    if (this.holdAcquire) {
      this.pendingAcquire = deferred<CaptureTrack | null>();
      return this.pendingAcquire.promise;
    }
    return Promise.resolve(track);
  };
}

export function joinRequest(overrides: Partial<MediaJoinRequest> = {}, log?: Log): MediaJoinRequest {
  return {
    callId: "call_AAAAAAAAAAAAAAAAAAAAAA",
    gen: 3,
    signal: new AbortController().signal,
    token: () => {
      log?.push("token");
      return Promise.resolve(validToken(START_MS));
    },
    ...overrides,
  };
}
