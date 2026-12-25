import type { AppEnvironment } from "../config";
import type { AudioLease, AudioQueue } from "./audioQueue";
import type { MediaJoin, MediaJoinRequest, MediaState } from "./callTypes";
import { connectRoom, type ConnectDeps } from "./liveKitSignaling";
import type { CaptureBridge, CaptureTrack, MediaRoom, RoomPublication } from "./mediaTypes";

export interface LiveKitJoin extends MediaJoin {
  setMuted(muted: boolean): Promise<void>;
  setSpeaker(on: boolean): Promise<void>;
}

export interface LiveKitMediaDeps {
  sessionId: string;
  /** The build environment, for the signaling gate. */
  environment: AppEnvironment | null;
  createRoom: () => MediaRoom;
  audio: AudioQueue;
  capture: CaptureBridge;
  /** `NATIVE_CAPTURE_ENABLED` in the app; both values are tested. */
  captureEnabled: boolean;
  guard: ConnectDeps["guard"];
  sdk: ConnectDeps["sdk"];
  now: () => number;
}

const noop = (): void => undefined;

function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new Error("aborted"));
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(new Error("aborted"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

/**
 * One call's room, audio lease and (optional) capture. It owns everything it gained: `release` is synchronous for the
 * local tracks (stopped first), then starts the disconnect, then queues the audio stop. Late native work (permission,
 * acquisition, publication) that settles after release stops and unpublishes what it returns, by identity.
 */
class RoomSession implements LiveKitJoin {
  private listeners: (() => void)[] = [];
  private released = false;
  private disconnected = false;
  private failed = false;
  private entered = false;
  private capturing = false;
  /** F-T-015-708: the audio lease moves to the active generation once, at the joining -> active handoff. */
  private leaseTransferred = false;
  private track: CaptureTrack | null = null;
  private publication: RoomPublication | null = null;
  private desiredMuted = false;
  private chain: Promise<void> = Promise.resolve();
  private readonly aborted = new AbortController();
  private readonly detach: (() => void)[] = [];

  constructor(
    private readonly deps: LiveKitMediaDeps,
    readonly room: MediaRoom,
    private lease: AudioLease,
  ) {
    this.detach.push(room.onDisconnected(() => this.onRoomDisconnected()));
    this.detach.push(room.onPeerChange(() => this.notify()));
  }

  markEntered(): void {
    this.entered = true;
  }

  get hasDisconnected(): boolean {
    return this.disconnected || !this.room.connected;
  }

  state(): MediaState {
    const track = this.track;
    const publication = this.publication;
    const roomConnected = !this.released && !this.disconnected && !this.failed && this.room.connected;
    const peerPresent = this.room.hasPeer;
    if (publication === null || track === null) return { roomConnected, peerPresent, publication: null };
    return {
      roomConnected,
      peerPresent,
      publication: {
        present: true,
        audio: publication.kind === "audio",
        owned: publication.track === track,
        trackPresent: true,
        trackLive: track.live,
        trackEnabled: track.enabled,
        nativeMuted: track.nativeMuted,
        sdkTrackMuted: publication.sdkTrackMuted,
        publicationMuted: publication.muted,
      },
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners = [...this.listeners, listener];
    return () => {
      this.listeners = this.listeners.filter((item) => item !== listener);
    };
  }

  /** `activeGen` defaults to the generation right after the joining one (the controller passes the exact value). */
  beginCapture(activeGen: number = this.lease.owner.gen + 1): void {
    if (!this.alive() || !this.adoptActiveLease(activeGen)) return;
    if (!this.deps.captureEnabled || this.capturing) return;
    this.capturing = true;
    void this.runCapture();
  }

  /** Native ownership follows the room to the active generation before any capture or route work; a refusal fails closed. */
  private adoptActiveLease(activeGen: number): boolean {
    if (this.leaseTransferred) return true;
    const next = this.deps.audio.transfer(this.lease, activeGen);
    if (next === null) {
      this.fail();
      return false;
    }
    this.lease = next;
    this.leaseTransferred = true;
    return true;
  }

  setMuted(muted: boolean): Promise<void> {
    this.desiredMuted = muted;
    return this.enqueue(() => this.applyMute(muted));
  }

  async setSpeaker(on: boolean): Promise<void> {
    if (this.released) return;
    await this.deps.audio.setRoute(this.lease, on ? "speaker" : "default");
  }

  release(): void {
    if (this.released) return;
    this.released = true;
    this.aborted.abort();
    this.track?.stop();
    if (this.entered) this.disconnectRoom();
    const publication = this.publication;
    if (publication !== null) void this.room.unpublish(publication).catch(noop);
    for (const off of this.detach) off();
    this.listeners = [];
    this.deps.audio.close(this.lease);
    void this.deps.audio.stop(this.lease);
  }

  private alive(): boolean {
    return !this.released && !this.disconnected && !this.failed && this.deps.audio.isCurrent(this.lease);
  }

  /** F-T-015-706: a connect that succeeds after the slot was retired still owes the room a disconnect. */
  compensateLateConnect(): void {
    if (this.released && this.entered && this.room.connected) this.disconnectRoom();
  }

  private disconnectRoom(): void {
    const fallback = (): void => this.track?.stop(); // the second stop: a disconnect that throws must not leave capture running
    try {
      void Promise.resolve(this.room.disconnect()).catch(fallback);
    } catch {
      fallback();
    }
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  private onRoomDisconnected(): void {
    if (this.released) return;
    this.disconnected = true;
    this.notify();
  }

  /** A capture failure is a disconnect to the controller: it retires the call. */
  private fail(): void {
    if (this.failed) return;
    this.failed = true;
    this.track?.stop();
    this.notify();
  }

  private enqueue(job: () => Promise<void>): Promise<void> {
    const run = this.chain.then(job, job);
    this.chain = run.then(noop, noop);
    return run.catch(noop);
  }

  private async applyMute(muted: boolean): Promise<void> {
    const publication = this.publication;
    if (this.released || publication === null || publication.track !== this.track) return;
    try {
      await publication.setMuted(muted);
    } finally {
      if (this.released) await this.stopLate(publication); // a late (un)mute result after teardown must leave nothing running
    }
  }

  /** A capture boundary: false when the call is over. A room that already reports disconnected is reported at once, not only skipped. */
  private captureAllowed(): boolean {
    if (!this.alive()) return false;
    if (this.room.connected) return true;
    this.track?.stop();
    this.onRoomDisconnected();
    return false;
  }

  /** Native work that settled after release: stop the owned track again and unpublish the owned publication by identity. */
  private async stopLate(publication: RoomPublication): Promise<void> {
    this.track?.stop();
    await this.room.unpublish(publication).catch(noop);
    this.track?.stop();
  }

  private async runCapture(): Promise<void> {
    const permission = await this.deps.capture.requestPermission().catch(() => "denied" as const);
    if (!this.captureAllowed()) return;
    if (permission !== "granted") return this.fail();
    const track = await this.deps.capture.acquire({ leaseId: this.lease.id, signal: this.aborted.signal }).catch(() => null);
    if (track === null) return this.alive() ? this.fail() : undefined;
    this.track = track; // registered before the asynchronous publish, so release can stop it at once
    if (!this.captureAllowed()) return track.stop();
    this.detach.push(track.onChange(() => this.notify()));
    let publication: RoomPublication;
    try {
      publication = await this.room.publishAudio(track);
    } catch {
      track.stop();
      return this.alive() ? this.fail() : undefined;
    }
    if (!this.captureAllowed()) {
      track.stop(); // F-T-015-707: stop first, synchronously: a pending unpublish must not leave a re-enabled track live
      await this.room.unpublish(publication).catch(noop);
      track.stop();
      return;
    }
    this.publication = publication;
    this.detach.push(publication.onChange(() => this.notify()));
    this.notify();
    if (this.desiredMuted) void this.setMuted(true);
  }
}

/**
 * The room adapter behind `MediaPort`. Order: prepare audio (earpiece priority, queued), ask for credentials, connect
 * through the one signaling adapter (D-113) with capture disabled, resolve when the room is connected. Everything gained
 * before a failure or abort is released.
 */
export function createLiveKitMedia(deps: LiveKitMediaDeps): { join(request: MediaJoinRequest): Promise<LiveKitJoin> } {
  return {
    join: async (request) => {
      const { callId, gen, signal } = request;
      const lease = deps.audio.open({ sessionId: deps.sessionId, callId, gen });
      const session = new RoomSession(deps, deps.createRoom(), lease);
      const onAbort = (): void => session.release(); // F-T-015-706: teardown does not wait for a pending connect to settle
      signal.addEventListener("abort", onAbort, { once: true });
      try {
        if (signal.aborted) throw new Error("aborted");
        const started = await abortable(deps.audio.start(lease), signal);
        if (started.status !== "done") throw new Error("audio_unavailable");
        const credentials = await abortable(request.token(), signal);
        session.markEntered();
        await connectRoom({
          room: session.room,
          serverUrl: credentials.serverUrl,
          environment: deps.environment,
          token: credentials.token,
          expiresAtMs: credentials.expiresAtMs,
          signal,
          guard: deps.guard,
          sdk: deps.sdk,
          now: deps.now,
        });
        if (session.hasDisconnected) throw new Error("disconnected");
        signal.removeEventListener("abort", onAbort);
        return session;
      } catch (error) {
        signal.removeEventListener("abort", onAbort);
        session.release();
        session.compensateLateConnect();
        throw error;
      }
    },
  };
}
