import type { CallConsentState, FriendshipId } from "@yaarian/shared";

import { ApiError } from "../api/errors";
import { messageFor } from "../hooks/loaderStore";
import { Resource, type ResourceSnapshot } from "../sync/resource";
import { consentToggleView, optimisticConsent, type ConsentToggleView } from "./consent";

export interface ConsentApi {
  getCallConsent(friendshipId: FriendshipId): Promise<CallConsentState>;
  setCallConsent(input: { friendshipId: FriendshipId; enabled: boolean }): Promise<CallConsentState>;
}

export interface ConsentSyncSnapshot {
  /** The last state the server stated in a read or a write reply; null until the first load. Events never land here. */
  server: CallConsentState | null;
  /** What the user last asked for while a request is pending; null when nothing is pending. */
  desired: boolean | null;
  /** The toggle as the user should see it. */
  view: ConsentToggleView;
  /** `server` is unverified: an ambiguous write reply or a live event has not been checked by a read yet. */
  checking: boolean;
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

type ConsentFields = { enabled: boolean };

/**
 * The per-friend call-consent toggle (framework-free): a thin view over a `Resource` (sync/resource.ts), which owns
 * ordering, retirement by generation, hint-only events and the uncertain state. Unmounting (`dispose`) only detaches
 * the view; a pending change still completes.
 */
export class ConsentSync {
  private readonly resource: Resource<CallConsentState, ConsentFields>;
  private snapshot: ConsentSyncSnapshot;
  private readonly listeners = new Set<() => void>();

  constructor(
    api: ConsentApi,
    private readonly friendshipId: FriendshipId,
  ) {
    this.resource = new Resource<CallConsentState, ConsentFields>({
      read: () => api.getCallConsent(friendshipId),
      write: (values) => api.setCallConsent({ friendshipId, enabled: values.enabled! }),
      fields: { enabled: (state) => state.mine },
      same: sameState,
      isAmbiguous,
      describe: messageFor,
    });
    this.snapshot = this.build(this.resource.getSnapshot());
    this.resource.subscribe(() => {
      this.snapshot = this.build(this.resource.getSnapshot());
      for (const listener of [...this.listeners]) listener();
    });
  }

  getSnapshot = (): ConsentSyncSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private build({ confirmed, desired, checking, notice, loadError }: ResourceSnapshot<CallConsentState, ConsentFields>): ConsentSyncSnapshot {
    const wanted = desired.enabled ?? null;
    const shown = confirmed === null || wanted === null ? confirmed : optimisticConsent(confirmed, wanted);
    return { server: confirmed, desired: wanted, view: consentToggleView(shown), checking, notice, loadError };
  }

  /** Serves again after dispose (a development remount reuses the same object). */
  attach(): void {
    this.resource.attach();
  }

  /** The first load. */
  async load(): Promise<void> {
    await this.resource.refresh();
  }

  /** The user flipped the switch. Ignored until the first load has produced a state. */
  flip(enabled: boolean): void {
    this.resource.intend("enabled", enabled);
  }

  /** A live `consent.updated` event: a hint for the friendship, verified by a read before it counts. */
  onEvent(state: CallConsentState): void {
    if (state.friendshipId === this.friendshipId) this.resource.receive(state);
  }

  /** The view goes away: no more notifications, but a pending change still completes. */
  dispose(): void {
    this.resource.detach();
  }
}
