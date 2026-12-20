import type { CallConsentOffer, CallConsentState, FriendshipId } from "@yaarian/shared";
import type { CallConsentConfirmed, ConsentReceipt } from "@yaarian/shared";

import { ApiError, isAmbiguousFailure } from "../api/errors";
import type { BusEvent } from "../events/bus";
import { messageFor } from "../hooks/loaderStore";
import { ConfirmFailure, ConfirmQueue, DETACHED, DISCARDED, type OfferKind } from "../sync/confirmQueue";
import { defaultSchedule, type ResourceSnapshot } from "../sync/resource";
import { RevisionResource } from "../sync/revisionResource";
import type { ScopeOwned } from "../sync/sessionScope";
import { consentToggleView, optimisticConsent } from "./consent";
import type { ConsentSyncSnapshot, ConsentView } from "./consentSync";

/** What the v2 consent exchange needs from the API client (`ApiClient` implements it). */
export interface ConsentOfferApi {
  getCallConsentOffer(friendshipId: FriendshipId): Promise<CallConsentOffer>;
  setCallConsentOffer(input: { friendshipId: FriendshipId; enabled: boolean }): Promise<CallConsentOffer>;
  confirmCallConsent(friendshipId: FriendshipId, receipt: ConsentReceipt): Promise<CallConsentConfirmed>;
}

interface EventSource {
  subscribe(listener: (event: BusEvent) => void): () => void;
}

/** A consent projection the server confirmed: its revision comes only from a successful confirmation. */
type ConfirmedConsent = CallConsentState & { revision: number };
type ConsentFields = { enabled: boolean };

const RETIRED_TEXT = "This friend is no longer available.";
const NOT_FOUND = 404;
const SUPERSEDED_CODES: ReadonlySet<string> = new Set(["conflict", "receipt_expired"]);

const confirmedFrom = ({ friendshipId, warmedUp, mine, mutual }: CallConsentOffer, revision: number): ConfirmedConsent =>
  ({ friendshipId, warmedUp, mine, mutual, revision }) as ConfirmedConsent;
const withoutRevision = ({ friendshipId, warmedUp, mine, mutual }: ConfirmedConsent): CallConsentState =>
  ({ friendshipId, warmedUp, mine, mutual }) as CallConsentState;

/** Only a conflict or an expiry means "another confirmation overtook this receipt"; a detached read is abandoned the same way. */
const isSuperseded = (failure: unknown): boolean =>
  failure instanceof ConfirmFailure &&
  (failure.cause === DETACHED || failure.cause === DISCARDED || (failure.cause instanceof ApiError && SUPERSEDED_CODES.has(failure.cause.code)));

/**
 * The per-friend call-consent toggle on receipt-confirmed offers (T-028, D-106; design: docs/client-sync.md section 8).
 * A GET reply, a PUT reply or a live event is an OFFER: it is held until its own POST succeeds, and only that
 * confirmation (a revision) can change the confirmed state. A conflict, an expiry or a lost confirmation owes one fresh
 * read; a turn-off is sent at once and never waits. Receipts live in memory only, never in a URL or a log line.
 */
export class ConsentSyncV2 implements ConsentView, ScopeOwned {
  private readonly resource: RevisionResource<ConfirmedConsent, ConsentFields>;
  private readonly queue: ConfirmQueue<CallConsentOffer>;
  private source: ResourceSnapshot<ConfirmedConsent, ConsentFields>;
  private snapshot: ConsentSyncSnapshot;
  private views = 0;
  private detached = false; // starts attached, as the v1 object does
  private finishing = false;
  private retired = false;
  private attachRead: Promise<void> | null = null; // the owed read attach started in this turn; a load joins it
  private lastWritten: boolean | null = null; // what the user last wrote, shown until its confirmation settles
  private readonly listeners = new Set<() => void>();
  private readonly unsubscribe: (() => void) | null;

  constructor(
    private readonly api: ConsentOfferApi,
    private readonly friendshipId: FriendshipId,
    events?: EventSource,
    options: { schedule?: ((run: () => void, delayMs: number) => () => void) | undefined } = {},
  ) {
    const schedule = options.schedule ?? defaultSchedule;
    this.queue = new ConfirmQueue({
      receiptOf: (offer) => offer.receipt,
      confirm: async (offer) => (await this.guard(api.confirmCallConsent(friendshipId, offer.receipt))).revision,
      later: schedule,
      onUnresolved: (unresolved) => this.resource.setUnresolved(unresolved),
    });
    this.resource = new RevisionResource<ConfirmedConsent, ConsentFields>({
      read: (verifying) => this.readConfirmed(verifying === true),
      write: (values) => this.write(values.enabled!),
      fields: { enabled: (state) => state.mine },
      same: (a, b) => a.revision === b.revision,
      revision: (state) => state.revision,
      waitsForOffers: (_field, value) => value === true,
      isSuperseded,
      isAmbiguous: isAmbiguousFailure,
      describe: (failure) => (failure instanceof ConfirmFailure ? null : messageFor(failure)),
      schedule,
    });
    this.source = this.resource.getSnapshot();
    this.snapshot = this.build(this.source);
    this.resource.subscribe(() => this.notify());
    this.unsubscribe = events?.subscribe((event) => event.type === "consent.updated" && "offer" in event && this.onEvent(event.offer)) ?? null;
  }

  getSnapshot = (): ConsentSyncSnapshot => {
    const latest = this.resource.getSnapshot();
    if (latest !== this.source) {
      if (!latest.checking) this.lastWritten = null; // nothing is unconfirmed any more: show the confirmed value
      this.source = latest;
      this.snapshot = this.build(latest);
    }
    return this.snapshot;
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private build({ confirmed, desired, checking, notice, loadError }: ResourceSnapshot<ConfirmedConsent, ConsentFields>): ConsentSyncSnapshot {
    const server = confirmed === null ? null : withoutRevision(confirmed);
    const wanted = desired.enabled ?? (checking ? this.lastWritten : null);
    const shown = server === null || wanted === null ? server : optimisticConsent(server, wanted);
    const view = consentToggleView(this.retired ? null : shown);
    return {
      server,
      desired: desired.enabled ?? null,
      // Nothing shows "you can both call" while an offer or a recovery is unresolved (the note is the friend's state).
      view: checking ? { ...view, note: null, canCall: false } : view,
      checking,
      notice: this.retired ? RETIRED_TEXT : notice,
      loadError,
    };
  }

  attach(): void {
    this.views += 1;
    this.detached = false;
    const before = this.resource.activeRead();
    this.resource.attach();
    const started = this.resource.activeRead();
    if (started === null || started === before) return;
    // A mounting view attaches and then loads in the same turn: that load joins the owed read attach just started
    // instead of starting a second GET (F-T-028-1807). Any later load reads on its own.
    this.attachRead = started;
    void Promise.resolve().then(() => (this.attachRead = null));
  }

  async load(): Promise<void> {
    await (this.attachRead ?? this.resource.refresh());
  }

  flip(enabled: boolean): void {
    this.resource.intend("enabled", enabled);
  }

  /** The reconnect or foreground trigger: re-read what a dropped event may have missed (owed until attach if detached). */
  resync(): void {
    if (this.finishing || this.retired) return;
    if (this.detached) this.resource.doubt();
    else void this.resource.refreshCoalesced();
  }

  /** A live v2 `consent.updated` event: an offer for this viewer, confirmed by its own POST before it counts. */
  onEvent(offer: CallConsentOffer): void {
    if (offer.friendshipId === this.friendshipId) this.enqueueOffer(offer, "event");
  }

  dispose(): void {
    this.views = Math.max(0, this.views - 1);
    if (this.views > 0) return;
    this.detached = true;
    this.resource.detach();
    // Nobody looks: a queued offer from elsewhere (or a read waiting for its turn) starts no POST; it is owed as one fresh
    // read on attach (F-T-028-1701, D-053). My own PUT replies stay queued: their confirmation proceeds.
    this.queue.releaseQueued(DETACHED);
  }

  /** The sign-out drain: the write in flight finishes, nothing is confirmed or read, no event is accepted. */
  finish(): Promise<void> {
    this.finishing = true;
    this.queue.stop();
    return this.resource.finish();
  }

  close(): void {
    this.unsubscribe?.();
    // The resource first: stopping the queue publishes "nothing unresolved", which would dispatch a held enable on a
    // resource that is still open (F-T-028-1804).
    this.resource.close();
    this.queue.stop();
  }

  /** A 404 on any request retires the friendship's resource: nothing is requested for it again. */
  private async guard<T>(request: Promise<T>): Promise<T> {
    try {
      return await request;
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === NOT_FOUND) this.retire();
      throw failure;
    }
  }

  private retire(): void {
    if (this.retired) return;
    this.retired = true;
    this.resource.close(); // before the queue stops, as in `close` (F-T-028-1804)
    this.queue.stop();
    this.snapshot = this.build(this.source); // the retired friend is no longer callable in the cached view (F-T-028-1805)
    this.notify();
  }

  /** The resource's read: GET an offer, confirm it with its own POST, and answer the confirmed state. */
  private async readConfirmed(verifying: boolean): Promise<ConfirmedConsent> {
    const startedAt = this.resource.mark();
    if (verifying) this.queue.discardQueued(); // offers queued before this read are covered by it
    const offer = await this.guard(this.api.getCallConsentOffer(this.friendshipId));
    try {
      if (this.detached) throw new ConfirmFailure(DETACHED); // no POST while nobody looks: the offer is owed until attach
      return confirmedFrom(offer, await this.confirmed(offer, "read"));
    } catch (failure) {
      // The read's own failure handling starts the next read (after a backoff, or at once when it was only overtaken):
      // doubting here would start another GET first (F-T-028-1808).
      if (failure instanceof ConfirmFailure) this.resource.markDoubt(this.detached ? this.resource.mark() : startedAt);
      throw failure;
    }
  }

  private confirmed(offer: CallConsentOffer, kind: OfferKind): Promise<number> {
    return new Promise((resolve, reject) => {
      if (!this.queue.enqueue(offer, kind, { done: resolve, failed: reject })) reject(new ConfirmFailure("duplicate"));
    });
  }

  /** The PUT: its reply is an offer confirmed in the background; the write itself settles with the reply (never replayed). */
  private async write(enabled: boolean): Promise<null> {
    const offer = await this.guard(this.api.setCallConsentOffer({ friendshipId: this.friendshipId, enabled }));
    this.lastWritten = enabled;
    // A reply whose receipt was already seen and settled is old news (the echo was confirmed, and something newer may
    // have happened since): it must not stand in for the server's state when a later turn-off is compared (F-T-028-1803).
    if (this.enqueueOffer(offer, "reply")) this.resource.noteReply({ enabled: offer.mine }, offer.receipt);
    return null;
  }

  /**
   * An event or a PUT reply. A detached event is not confirmed (it is owed as one read); my own reply always is.
   * True when the offer is now pending for this call: queued, or (a reply whose echo came first) the echo promoted to
   * the writer's reply. False for a duplicate that is already settled, and when nothing was accepted.
   */
  private enqueueOffer(offer: CallConsentOffer, kind: "event" | "reply"): boolean {
    if (this.finishing || this.retired) return false;
    const arrivedAt = this.resource.mark();
    if (kind === "event" && this.detached) {
      this.resource.doubt(arrivedAt);
      return false;
    }
    const queued = this.queue.enqueue(offer, kind, {
      done: (revision, settledAs) => {
        // A reply's confirmation settles only what ITS reply stated: a newer reply (a promoted echo) keeps its own record,
        // or an older confirmation would let the next turn-off look already satisfied (F-T-028-1821).
        const replyOf = settledAs === "reply" ? offer.receipt : undefined;
        if (replyOf !== undefined) this.resource.settleReply(replyOf);
        this.resource.offer(confirmedFrom(offer, revision), replyOf);
      },
      failed: () => this.resource.doubt(arrivedAt), // a conflict, an expiry or a lost POST: one coalesced fresh read
    });
    return queued || (kind === "reply" && this.queue.promote(offer.receipt));
  }
}
