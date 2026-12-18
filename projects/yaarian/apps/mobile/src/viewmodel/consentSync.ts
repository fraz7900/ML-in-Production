import type { CallConsentState, FriendshipId } from "@yaarian/shared";

import { ApiError } from "../api/errors";
import { messageFor } from "../hooks/loaderStore";
import { consentToggleView, optimisticConsent, type ConsentToggleView } from "./consent";

export interface ConsentApi {
  getCallConsent(friendshipId: FriendshipId): Promise<CallConsentState>;
  setCallConsent(input: { friendshipId: FriendshipId; enabled: boolean }): Promise<CallConsentState>;
}

export interface ConsentSyncSnapshot {
  /** The latest state the server told us (a GET, a reply or a live event); null until the first load. */
  server: CallConsentState | null;
  /** What the user last asked for while a request is pending; null when nothing is pending. */
  desired: boolean | null;
  /** The toggle as the user should see it. */
  view: ConsentToggleView;
  /** A refused or failed change, as friendly text. */
  notice: string | null;
  /** The first load failed. */
  loadError: string | null;
}

const HTTP_SERVER_ERROR = 500;
const AMBIGUOUS_CODES: ReadonlySet<string> = new Set(["network", "internal", "invalid_response"]);

/** After these the server may or may not have applied the change, so the truth must be re-read. */
function isAmbiguous(failure: unknown): boolean {
  if (!(failure instanceof ApiError)) return true;
  return failure.status === 0 || failure.status >= HTTP_SERVER_ERROR || AMBIGUOUS_CODES.has(failure.code);
}

const sameState = (a: CallConsentState, b: CallConsentState): boolean =>
  a.friendshipId === b.friendshipId && a.warmedUp === b.warmedUp && a.mine === b.mine && a.mutual === b.mutual;

/**
 * The per-friend call-consent toggle's state machine (framework-free).
 * - One request is in flight per friendship. Quick flips only update `desired`; the pump sends the newest
 *   intent after the current request ends, so replies can never arrive out of order.
 * - `server` is only ever replaced by something newer: a live `consent.updated` event bumps `epoch`; a reply
 *   or GET that started before the event is discarded (a reply that differs from the event is settled by a GET,
 *   because the state carries no version to order them by).
 * - A refusal rolls back by clearing `desired` (the view falls back to `server`, which already holds any
 *   newer event, never to a stale snapshot). After an ambiguous failure the server state is re-read.
 */
export class ConsentSync {
  private server: CallConsentState | null = null;
  private desired: boolean | null = null;
  private notice: string | null = null;
  private loadError: string | null = null;
  private epoch = 0;
  private pumping = false;
  private disposed = false;
  private snapshot: ConsentSyncSnapshot;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly api: ConsentApi,
    private readonly friendshipId: FriendshipId,
  ) {
    this.snapshot = this.build();
  }

  getSnapshot = (): ConsentSyncSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private build(): ConsentSyncSnapshot {
    const shown = this.server === null || this.desired === null ? this.server : optimisticConsent(this.server, this.desired);
    return { server: this.server, desired: this.desired, view: consentToggleView(shown), notice: this.notice, loadError: this.loadError };
  }

  private emit(): void {
    this.snapshot = this.build();
    for (const listener of [...this.listeners]) listener();
  }

  /** Serves again after dispose (a development remount reuses the same object). */
  attach(): void {
    this.disposed = false;
  }

  /** The first load. */
  async load(): Promise<void> {
    await this.reconcile();
  }

  /** The user flipped the switch. Ignored until the first load has produced a state. */
  flip(enabled: boolean): void {
    if (this.disposed || this.server === null) return;
    this.desired = enabled;
    this.notice = null;
    this.emit();
    if (!this.pumping) void this.pump();
  }

  /** A live `consent.updated` event: newer than anything still in flight. */
  onEvent(state: CallConsentState): void {
    if (this.disposed || state.friendshipId !== this.friendshipId) return;
    this.server = state;
    this.epoch += 1;
    this.loadError = null;
    this.emit();
  }

  /** Ignores everything that is still in flight (unmount). */
  dispose(): void {
    this.disposed = true;
  }

  private async pump(): Promise<void> {
    this.pumping = true;
    try {
      while (!this.disposed && this.server !== null && this.desired !== null) {
        if (this.desired === this.server.mine) {
          this.desired = null;
          this.emit();
          return;
        }
        const send = this.desired;
        const epochAtSend = this.epoch;
        let reread = false;
        try {
          const reply = await this.api.setCallConsent({ friendshipId: this.friendshipId, enabled: send });
          if (this.disposed) return;
          if (epochAtSend === this.epoch) {
            this.server = reply;
            this.epoch += 1;
          } else if (this.server === null || !sameState(reply, this.server)) {
            reread = true; // an event crossed this reply and they disagree: only the server can say which is newer
          }
        } catch (failure) {
          if (this.disposed) return;
          this.notice = messageFor(failure);
          reread = isAmbiguous(failure);
        }
        if (this.desired === send) this.desired = null;
        this.emit();
        if (reread) await this.reconcile();
      }
    } finally {
      this.pumping = false;
    }
  }

  /** Re-reads the authoritative state; a live event that arrives meanwhile is newer and wins. */
  private async reconcile(): Promise<void> {
    const epochAtRead = this.epoch;
    try {
      const fresh = await this.api.getCallConsent(this.friendshipId);
      if (this.disposed) return;
      if (epochAtRead === this.epoch) {
        this.server = fresh;
        this.epoch += 1;
        this.loadError = null;
      }
    } catch (failure) {
      if (this.disposed) return;
      if (this.server === null) this.loadError = messageFor(failure);
      else this.notice ??= messageFor(failure);
    }
    this.emit();
  }
}
