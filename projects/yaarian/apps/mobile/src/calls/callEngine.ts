import type { AccountId, CallId, FriendshipId, ServerEvent } from "@yaarian/shared";

import type { ApiClient } from "../api/client";
import { ApiError } from "../api/errors";
import { messageFor } from "../hooks/loaderStore";
import {
  INITIAL_MACHINE,
  step,
  type CallInput,
  type CallMachine,
  type CallPhase,
  type Effect,
  type SpeakingView,
} from "../viewmodel/callState";
import { ringSecondsLeft } from "../viewmodel/ring";
import type { CallMedia } from "./liveKitRoom";

export type MediaStatus = "connecting" | "connected" | "failed" | "disconnected";

export interface ActiveCallState {
  status: MediaStatus;
  muted: boolean;
  /** The last output selection that SUCCEEDED (the OS does not report the live route). */
  speakerOn: boolean;
  /** A mute or speaker change is in flight; controls are disabled meanwhile. */
  controlsBusy: boolean;
  speaking: SpeakingView;
  error: string | null;
}

export const INITIAL_ACTIVE: ActiveCallState = {
  status: "connecting",
  muted: false,
  speakerOn: false,
  controlsBusy: false,
  speaking: { me: false, friend: false },
  error: null,
};

export interface CallView {
  phase: CallPhase;
  active: ActiveCallState;
  /** The last call error as friendly text (start, accept, hang-up). */
  error: string | null;
}

export type CallApi = Pick<ApiClient, "startCall" | "actOnCall" | "getCall" | "requestRoomToken">;

export interface CallEngineDeps {
  api: CallApi;
  me: AccountId;
  /** Subscribes to server events; returns the unsubscribe function. */
  subscribe: (listener: (event: ServerEvent) => void) => () => void;
  createMedia: () => CallMedia;
  now: () => number;
  setTimer: (callback: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
}

const MEDIA_FAILED_TEXT = "Couldn't connect the call audio. Check your microphone permission and try again.";
const MEDIA_DROPPED_TEXT = "The audio connection was lost.";
const CONTROL_FAILED_TEXT = "That didn't work. Please try again.";
const BLOCK_FAILED_TEXT = "The call was ended, but blocking didn't go through. You can block from their profile.";
const RING_TIMER_SLACK_MS = 1;

/** A REST call whose outcome on the server is unknown (so the call must be re-read). */
export function isAmbiguousFailure(failure: unknown): boolean {
  if (!(failure instanceof ApiError)) return true;
  return failure.code === "network" || failure.code === "invalid_response" || failure.status >= 500 || failure.status === 409;
}

interface MediaSlot {
  /** Bumped for every media start and teardown; async work started under an older value is stale. */
  gen: number;
  callId: CallId;
  media: CallMedia;
}

/**
 * The call runtime, free of React so it can be tested directly (`useCalls` is a thin wrapper). It is the only
 * place that runs the pure `step` machine and its effects. Rules:
 * - Media exists only while the phase is `active`, one `CallMedia` per call. Every async continuation
 *   (token reply, join result, speaking, disconnect, mute, speaker) checks its media generation, so work for
 *   call A can never touch call B.
 * - Capture stops synchronously on end, block, expiry and dispose, before any request is awaited.
 * - The room token is requested only for an `active` call (see the machine: an incoming call becomes active
 *   only through this client's own accept).
 */
export class CallEngine {
  private machine: CallMachine = INITIAL_MACHINE;
  private view: CallView = { phase: INITIAL_MACHINE.phase, active: INITIAL_ACTIVE, error: null };
  private slot: MediaSlot | null = null;
  private mediaGen = 0;
  private seq = 0;
  private readonly reconciling = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private ringTimer: { handle: unknown; callId: CallId; deadlineMs: number } | null = null;

  constructor(private readonly deps: CallEngineDeps) {}

  getState = (): CallView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /**
   * Starts listening for server events. The returned function stops listening, ends any call and stops the
   * microphone (leaving the screen). It may be called again later (React StrictMode reconnects).
   */
  connect(): () => void {
    const unsubscribe = this.deps.subscribe((event) => this.dispatch({ type: "server", event }));
    return () => {
      unsubscribe();
      this.dispatch({ type: "localEnd" });
      this.clearRingTimer();
    };
  }

  // --- Commands ---------------------------------------------------------------------------------------

  start(friendshipId: FriendshipId): void {
    const phase = this.machine.phase.kind;
    if (phase !== "idle" && phase !== "ended") return;
    const seq = ++this.seq;
    this.setError(null);
    this.dispatch({ type: "startRequested", seq });
    this.deps.api.startCall({ friendshipId }).then(
      (call) => this.dispatch({ type: "startResult", seq, call }),
      (failure: unknown) => {
        this.dispatch({ type: "startFailed", seq });
        this.setError(messageFor(failure));
      },
    );
  }

  accept(): void {
    this.dispatch({ type: "acceptRequested" });
  }

  leave(): void {
    this.dispatch({ type: "localEnd" });
  }

  /** Call BEFORE sending the block request: capture stops now, whatever the request does. */
  block(accountId: AccountId): void {
    this.dispatch({ type: "blockStarted", accountId });
  }

  /** The block request failed after the call was ended: the call stays ended, and the user is told. */
  blockFailed(): void {
    this.setError(BLOCK_FAILED_TEXT);
  }

  dismiss(): void {
    this.dispatch({ type: "dismiss" });
  }

  socketOpened(): void {
    this.dispatch({ type: "socketOpened" });
  }

  /** Lets the machine notice a ring whose deadline passed (also driven by an internal timer). */
  tick(): void {
    this.dispatch({ type: "tick" });
  }

  toggleMute(): void {
    this.runControl(
      (media, current) => media.setMuted(!current.muted),
      (current) => ({ muted: !current.muted }),
    );
  }

  toggleSpeaker(): void {
    this.runControl(
      (media, current) => media.setSpeaker(!current.speakerOn),
      (current) => ({ speakerOn: !current.speakerOn }),
    );
  }

  // --- Internals --------------------------------------------------------------------------------------

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private setView(patch: Partial<CallView>): void {
    this.view = { ...this.view, ...patch };
    this.emit();
  }

  private setError(error: string | null): void {
    this.setView({ error });
  }

  private setActive(update: (current: ActiveCallState) => ActiveCallState): void {
    this.setView({ active: update(this.view.active) });
  }

  private dispatch(input: CallInput): void {
    const result = step(this.machine, input, this.deps.me, this.deps.now());
    this.machine = result.machine;
    // Teardown effects first: the microphone stops before any request is made.
    for (const effect of result.effects) if (effect.kind === "teardownMedia") this.teardownMedia();
    for (const effect of result.effects) if (effect.kind !== "teardownMedia") this.runEffect(effect);
    this.syncMedia();
    this.armRingTimer();
    this.setView({ phase: this.machine.phase });
  }

  private runEffect(effect: Exclude<Effect, { kind: "teardownMedia" }>): void {
    if (effect.kind === "reconcile") {
      this.reconcile(effect.callId);
      return;
    }
    if (effect.kind === "accept") {
      this.deps.api.actOnCall({ callId: effect.callId, action: "accept" }).then(
        (call) => this.dispatch({ type: "acceptResult", callId: effect.callId, call }),
        (failure: unknown) => {
          this.setError(messageFor(failure));
          this.dispatch({ type: "acceptFailed", callId: effect.callId, ambiguous: isAmbiguousFailure(failure) });
        },
      );
      return;
    }
    this.deps.api.actOnCall({ callId: effect.callId, action: effect.action }).then(
      (call) => this.dispatch({ type: "rest", call }),
      (failure: unknown) => {
        this.setError(messageFor(failure));
        if (isAmbiguousFailure(failure)) this.reconcile(effect.callId);
      },
    );
  }

  private reconcile(callId: CallId): void {
    if (this.reconciling.has(callId)) return;
    this.reconciling.add(callId);
    this.deps.api
      .getCall(callId)
      .then((call) => {
        const phase = this.machine.phase;
        const tracked = ("call" in phase && phase.call.id === callId) || this.machine.abandoned.includes(callId);
        if (tracked) return this.dispatch({ type: "rest", call });
        if (call.state !== "ringing" && call.state !== "accepted") this.dispatch({ type: "restGone", callId });
        // A live call we are not tracking is never adopted here.
      })
      .catch((failure: unknown) => {
        if (failure instanceof ApiError && failure.status === 404) this.dispatch({ type: "restGone", callId });
      })
      .finally(() => this.reconciling.delete(callId));
  }

  /** Media exists exactly while the phase is `active`, for that call only. */
  private syncMedia(): void {
    const phase = this.machine.phase;
    if (phase.kind !== "active") {
      if (this.slot !== null) this.teardownMedia();
      return;
    }
    if (this.slot !== null && this.slot.callId === phase.call.id) return;
    if (this.slot !== null) this.teardownMedia();
    this.startMedia(phase.call.id);
  }

  private teardownMedia(): void {
    const slot = this.slot;
    this.slot = null;
    this.mediaGen += 1;
    if (slot === null) return;
    // `teardown()` stops local capture synchronously; the rest of the cleanup finishes in the background.
    void slot.media.teardown();
    this.view = { ...this.view, active: INITIAL_ACTIVE };
  }

  private startMedia(callId: CallId): void {
    const gen = ++this.mediaGen;
    const media = this.deps.createMedia();
    this.slot = { gen, callId, media };
    this.view = { ...this.view, active: INITIAL_ACTIVE };
    const current = () => gen === this.mediaGen;
    void (async () => {
      try {
        // The token and server URL come ONLY from this endpoint's response.
        const access = await this.deps.api.requestRoomToken({ callId });
        if (!current()) return void media.teardown();
        const outcome = await media.join(access, {
          onSpeaking: (speaking) => current() && this.setActive((state) => ({ ...state, speaking })),
          onDisconnected: () => {
            if (!current()) return;
            this.setActive((state) => ({ ...state, status: "disconnected", error: MEDIA_DROPPED_TEXT }));
            this.reconcile(callId);
          },
        });
        if (!current()) return void media.teardown();
        if (outcome === "connected") this.setActive((state) => ({ ...state, status: "connected" }));
      } catch (failure) {
        void media.teardown();
        if (!current()) return;
        const text = failure instanceof ApiError ? messageFor(failure) : MEDIA_FAILED_TEXT;
        this.setActive((state) => ({ ...state, status: "failed", error: text }));
      }
    })();
  }

  private runControl(
    operation: (media: CallMedia, current: ActiveCallState) => Promise<void>,
    onDone: (current: ActiveCallState) => Partial<ActiveCallState>,
  ): void {
    const slot = this.slot;
    const state = this.view.active;
    if (slot === null || state.status !== "connected" || state.controlsBusy) return;
    const { gen } = slot;
    this.setActive((current) => ({ ...current, controlsBusy: true }));
    operation(slot.media, state).then(
      () => gen === this.mediaGen && this.setActive((current) => ({ ...current, ...onDone(state), controlsBusy: false, error: null })),
      () => gen === this.mediaGen && this.setActive((current) => ({ ...current, controlsBusy: false, error: CONTROL_FAILED_TEXT })),
    );
  }

  /** One timer for the current ring's deadline, so an expired ring ends even if no event arrives. */
  private armRingTimer(): void {
    const phase = this.machine.phase;
    const ringing =
      phase.kind === "outgoing" || (phase.kind === "incoming" && phase.accept !== "inFlight") ? phase.call : null;
    if (ringing === null || ringing.state !== "ringing") return this.clearRingTimer();
    const deadlineMs = Date.parse(ringing.ringExpiresAt);
    if (this.ringTimer?.callId === ringing.id && this.ringTimer.deadlineMs === deadlineMs) return;
    this.clearRingTimer();
    if (ringSecondsLeft(ringing, this.deps.now()) === 0) return;
    const delay = Math.max(0, deadlineMs - this.deps.now()) + RING_TIMER_SLACK_MS;
    const handle = this.deps.setTimer(() => {
      this.ringTimer = null;
      this.tick();
    }, delay);
    this.ringTimer = { handle, callId: ringing.id, deadlineMs };
  }

  private clearRingTimer(): void {
    if (this.ringTimer !== null) this.deps.clearTimer(this.ringTimer.handle);
    this.ringTimer = null;
  }
}
