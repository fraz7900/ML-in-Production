import type { CallConsentOffer, CallConsentState, FriendshipId } from "@yaarian/shared";

import { isAmbiguousFailure } from "../api/errors";
import type { BusEvent } from "../events/bus";
import { messageFor } from "../hooks/loaderStore";
import { Resource, type ResourceSnapshot } from "../sync/resource";
import type { ScopeOwned, SessionScope } from "../sync/sessionScope";
import { consentToggleView, optimisticConsent, type ConsentToggleView } from "./consent";
import { ConsentSyncV2 } from "./consentSyncV2";

export interface ConsentApi {
  getCallConsent(friendshipId: FriendshipId): Promise<CallConsentState>;
  setCallConsent(input: { friendshipId: FriendshipId; enabled: boolean }): Promise<CallConsentState>;
}

/** The scope's `EventBus` (only `subscribe` is used). */
interface EventSource {
  subscribe(listener: (event: BusEvent) => void): () => void;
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

const sameState = (a: CallConsentState, b: CallConsentState): boolean =>
  a.friendshipId === b.friendshipId && a.warmedUp === b.warmedUp && a.mine === b.mine && a.mutual === b.mutual;

type ConsentFields = { enabled: boolean };

/**
 * The per-friend call-consent toggle (framework-free): a thin view over a `Resource` (sync/resource.ts), which owns
 * ordering, retirement by generation, hint-only events and the uncertain state. Unmounting (`dispose`) only detaches
 * the view; a pending change still completes.
 */
export class ConsentSync implements ScopeOwned {
  private readonly resource: Resource<CallConsentState, ConsentFields>;
  private snapshot: ConsentSyncSnapshot;
  private source: ResourceSnapshot<CallConsentState, ConsentFields>;
  /** Views currently attached: the resource detaches only when the last one leaves (F-T-023-306). */
  private views = 0;
  private readonly listeners = new Set<() => void>();

  private readonly unsubscribe: (() => void) | null;

  /** `events`: the scope's bus. An owned instance listens itself, so a detached one still holds the hints it gets (rule 4). */
  constructor(
    api: ConsentApi,
    private readonly friendshipId: FriendshipId,
    events?: EventSource,
  ) {
    this.resource = new Resource<CallConsentState, ConsentFields>({
      read: () => api.getCallConsent(friendshipId),
      write: (values) => api.setCallConsent({ friendshipId, enabled: values.enabled! }),
      fields: { enabled: (state) => state.mine },
      same: sameState,
      isAmbiguous: isAmbiguousFailure,
      describe: messageFor,
    });
    this.source = this.resource.getSnapshot();
    this.snapshot = this.build(this.source);
    this.resource.subscribe(() => {
      for (const listener of [...this.listeners]) listener();
    });
    this.unsubscribe = events?.subscribe((event) => event.type === "consent.updated" && "state" in event && this.onEvent(event.state)) ?? null;
  }

  /** Derived from the resource's latest snapshot (stable while it is unchanged), so a view that was detached never reads a stale one. */
  getSnapshot = (): ConsentSyncSnapshot => {
    const latest = this.resource.getSnapshot();
    if (latest !== this.source) {
      this.source = latest;
      this.snapshot = this.build(latest);
    }
    return this.snapshot;
  };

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
    this.views += 1;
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
    this.views = Math.max(0, this.views - 1);
    if (this.views === 0) this.resource.detach();
  }

  /** The sign-out drain (ScopeOwned): the queue finishes, nothing new is read or accepted. */
  finish(): Promise<void> {
    return this.resource.finish();
  }

  /** The scope closed (ScopeOwned): stop listening; nothing is sent or applied afterwards. */
  close(): void {
    this.unsubscribe?.();
    this.resource.close();
  }
}

/** What `ConsentToggle` needs from a consent object, whichever protocol it speaks. */
export interface ConsentView {
  getSnapshot(): ConsentSyncSnapshot;
  subscribe(listener: () => void): () => void;
  attach(): void;
  load(): Promise<void>;
  flip(enabled: boolean): void;
  /** A live event for this friendship: a v1 state or a v2 offer (each implementation takes its own; methods are bivariant). */
  onEvent(event: CallConsentState | CallConsentOffer): void;
  dispose(): void;
}

/** The scope's consent object for a friendship (one per friendship), or null once the scope is draining or closed. */
export function consentSyncFor(scope: SessionScope, friendshipId: FriendshipId): (ConsentView & ScopeOwned) | null {
  return scope.owned(`consent:${friendshipId}`, ({ api, bus, schedule, consentProtocol }) =>
    consentProtocol === 2 ? new ConsentSyncV2(api, friendshipId, bus, { schedule }) : new ConsentSync(api, friendshipId, bus),
  );
}
