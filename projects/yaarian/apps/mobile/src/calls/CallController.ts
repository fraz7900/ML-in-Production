import type { Call, ServerEvent } from "@yaarian/shared";

import { ApiError } from "../api/errors";
import type { CallApi, CallView } from "./callApi";
import { classifyAcceptFailure, createFailureReason, matchesIdentity, ringDeadlineMs, terminalReason, type CallIdentity } from "./callEvidence";
import type { CallPhase, CallRole, CallSnapshot, EndedReason, MediaJoin, MediaPort } from "./callTypes";

/** Provisional deadline for the create POST to return an id (design: "Deadlines and event precedence"). */
export const OUTGOING_START_DEADLINE_MS = 10_000;
const REMEMBERED_IDS = 32;

type Schedule = (run: () => void, delayMs: number) => () => void;

export interface CallControllerDeps {
  /** The session-pinned call adapter. Every dispatch goes through `send`, which refuses after `destroy`. */
  api: CallApi;
  selfId: string;
  now: () => number;
  setTimer: Schedule;
  media: MediaPort;
  /** D-112 rollout switch: false keeps callee Accept disabled (rings and Decline still work). */
  acceptEnabled: boolean;
  blockPeer: (peerId: string) => Promise<void>;
}

/** The local accept intent. `consumed` once a positive proof advanced the slot; `abandoned` if the slot was retired first. */
interface AcceptIntent {
  status: "pending" | "consumed" | "abandoned";
}

interface Slot extends CallIdentity {
  phase: Exclude<CallPhase, "idle">;
  role: CallRole;
  peerId: string;
  /** Start deadline in outgoingStarting, then the server ring deadline. Null once joining. */
  deadlineMs: number | null;
  intent: AcceptIntent | null;
  media: MediaJoin | null;
  abort: AbortController;
  cancelTimer: () => void;
  endedReason: EndedReason | null;
}

const LIVE_DEADLINE_PHASES: readonly CallPhase[] = ["outgoingStarting", "outgoingRinging", "incomingRinging", "accepting"];
const noop = (): void => undefined;
const isLive = (slot: Slot | null): slot is Slot => slot !== null && slot.phase !== "ended";

/**
 * One call slot per signed-in session, plain TypeScript (design: docs/call-lifecycle.md). Every transition bumps
 * `gen`; every async completion captures `gen` and the slot's identity and is compared before it is applied. A stale
 * completion only compensates: it never re-enters a newer slot.
 */
export class CallController {
  private gen = 0;
  private slot: Slot | null = null;
  private destroyed = false;
  private listeners: readonly ((snapshot: CallSnapshot) => void)[] = [];
  private readonly retired = new Set<string>();
  private readonly declined = new Set<string>();
  private readonly dispatched = new Set<string>();

  constructor(private readonly deps: CallControllerDeps) {}

  snapshot(): CallSnapshot {
    const slot = this.slot;
    if (slot === null) {
      return { phase: "idle", gen: this.gen, callId: null, role: null, peerId: null, friendshipId: null, endedReason: null, overlay: false, ringExpiresAtMs: null };
    }
    return {
      phase: slot.phase,
      gen: this.gen,
      callId: slot.callId,
      role: slot.role,
      peerId: slot.peerId,
      friendshipId: slot.friendshipId,
      endedReason: slot.endedReason,
      overlay: !(slot.phase === "ended" && slot.endedReason === "expired"),
      ringExpiresAtMs: slot.phase === "outgoingStarting" ? null : slot.deadlineMs,
    };
  }

  subscribe(listener: (snapshot: CallSnapshot) => void): () => void {
    this.listeners = [...this.listeners, listener];
    return () => {
      this.listeners = this.listeners.filter((item) => item !== listener);
    };
  }

  /** Starts a call to a friend the UI confirmed eligible. The backend stays the authority. */
  start(friendshipId: string, peerId: string): void {
    if (this.destroyed) return;
    this.clearEnded();
    if (this.slot !== null) return;
    const base = this.newSlot({ phase: "outgoingStarting", role: "caller", peerId, callId: null, callerId: this.deps.selfId, calleeId: peerId, friendshipId, deadlineMs: this.deps.now() + OUTGOING_START_DEADLINE_MS });
    const attempt = this.move({}, base);
    const create = this.send(() => this.deps.api.createCall(friendshipId));
    void create?.then(
      (view) => this.onCreateReply(attempt, this.gen, view),
      (error: unknown) => this.onCreateFailure(attempt, error),
    );
  }

  /** The user pressed Accept on the displayed ring. Fails closed while the rollout switch is off. */
  accept(gen: number, callId: string | null): void {
    const slot = this.slot;
    if (!this.deps.acceptEnabled || !this.isDisplayed(gen, callId) || slot?.phase !== "incomingRinging") return;
    const intent: AcceptIntent = { status: "pending" };
    const accepting = this.move({ phase: "accepting", intent });
    const send = this.send(() => this.deps.api.act(accepting.callId as string, "accept"));
    void send?.then(
      (view) => this.onAcceptReply(accepting, intent, view),
      (error: unknown) => this.onAcceptFailure(accepting, intent, error),
    );
  }

  /** Close, Decline or Cancel: local teardown first, then the one REST action the authoritative state calls for. */
  hangUp(gen: number, callId: string | null): void {
    const slot = this.slot;
    if (!isLive(slot) || !this.isDisplayed(gen, callId)) return;
    const { phase } = slot;
    if (phase === "outgoingStarting") return this.retire("cancelled");
    const action = phase === "outgoingRinging" ? "cancel" : phase === "incomingRinging" || phase === "accepting" ? "decline" : "end";
    this.retire(action === "cancel" ? "cancelled" : action === "decline" ? "declined" : "hangup");
    this.dispatchAction(slot.callId, action);
  }

  dismiss(gen: number): void {
    if (this.slot?.phase === "ended" && gen === this.gen) this.clearEnded();
  }

  /** Foreground and every entry point: a delayed timer cannot keep a ring alive past its deadline. */
  checkDeadlines(): void {
    const slot = this.slot;
    if (isLive(slot) && slot.deadlineMs !== null && LIVE_DEADLINE_PHASES.includes(slot.phase) && this.deps.now() >= slot.deadlineMs) this.retire("expired");
  }

  /** Every Block control goes through here: a same-peer Block stops media before the request is made. */
  async blockPeer(peerId: string): Promise<"ok" | "failed"> {
    if (isLive(this.slot) && this.slot.peerId === peerId) this.retire("blocked");
    const request = this.send(() => this.deps.blockPeer(peerId));
    if (request === null) return "failed";
    return await request.then(
      () => "ok" as const,
      () => "failed" as const,
    );
  }

  handleEvent(event: ServerEvent): void {
    if (this.destroyed) return;
    this.checkDeadlines();
    if (event.type === "call.ringing") return this.onRing(event.call);
    const slot = this.slot;
    if (!isLive(slot)) return;
    if (event.type === "block.applied") return event.accountId === slot.peerId ? this.retire("blocked") : undefined;
    if (!("callId" in event) || event.callId !== slot.callId) return;
    const reason = event.type === "call.accepted" ? null : terminalReason(event.type === "call.ended" ? "ended" : event.type.slice("call.".length) as "declined");
    if (reason !== null) return this.retire(reason);
    if (slot.phase === "outgoingRinging") this.beginJoin();
    else if (slot.phase === "incomingRinging") this.retire("answeredElsewhere");
  }

  /** Sign-out or a 401: stop all media now, cancel timers, and refuse every later send. */
  destroy(): void {
    this.retire("ended");
    this.destroyed = true;
    this.slot?.cancelTimer();
    this.slot = null;
    this.gen += 1;
    this.listeners = [];
  }

  private onRing(call: Call): void {
    const { selfId, now } = this.deps;
    const known = this.retired.has(call.id) || this.declined.has(call.id) || this.slot?.callId === call.id;
    if (call.callee !== selfId || now() >= ringDeadlineMs(call) || known) return;
    this.clearEnded();
    if (this.slot !== null) {
      this.remember(this.declined, call.id);
      this.dispatchAction(call.id, "decline");
      return;
    }
    const base = this.newSlot({ phase: "incomingRinging", role: "callee", peerId: call.caller, callId: call.id, callerId: call.caller, calleeId: call.callee, friendshipId: call.friendshipId, deadlineMs: ringDeadlineMs(call) });
    this.move({}, base);
  }

  private onCreateReply(attempt: Slot, launchedGen: number, view: CallView): void {
    if (this.isCurrentAttempt(launchedGen)) this.checkDeadlines();
    const { call } = view;
    const matched = matchesIdentity(call, attempt);
    if (!this.isCurrentAttempt(launchedGen)) return this.compensateCreate(call, matched);
    if (!matched) return this.retire("mismatch");
    const reason = terminalReason(call.state);
    if (reason !== null) return this.retire(reason);
    const deadlineMs = ringDeadlineMs(call);
    if (this.deps.now() >= deadlineMs) return this.retire("expired");
    this.move({ phase: "outgoingRinging", callId: call.id, deadlineMs });
    if (call.state === "accepted") this.beginJoin();
  }

  private onCreateFailure(_attempt: Slot, error: unknown): void {
    if (this.slot?.phase === "outgoingStarting") this.retire(createFailureReason(error));
  }

  /** A reply for a retired attempt can only compensate, and only for a call this attempt itself created. */
  private compensateCreate(call: Call, matched: boolean): void {
    if (!matched) return;
    this.remember(this.retired, call.id);
    if (call.state === "ringing") this.dispatchAction(call.id, "cancel");
    else if (call.state === "accepted") this.dispatchAction(call.id, "end");
  }

  private onAcceptReply(accepting: Slot, intent: AcceptIntent, view: CallView): void {
    if (intent.status === "consumed") return;
    if (this.isCurrent(accepting)) this.checkDeadlines();
    const { call } = view;
    if (!this.isCurrent(accepting)) return this.compensateAbandoned(accepting, view);
    if (!matchesIdentity(call, accepting) || call.state === "ringing") return this.retire("mismatch");
    const reason = terminalReason(call.state);
    if (reason !== null) return this.retire(reason);
    if (view.acceptedByThisSession !== true) return this.retire("answeredElsewhere");
    intent.status = "consumed";
    this.beginJoin();
  }

  private onAcceptFailure(accepting: Slot, intent: AcceptIntent, error: unknown): void {
    if (!this.isCurrent(accepting) || intent.status !== "pending") return;
    this.checkDeadlines();
    if (!this.isCurrent(accepting)) return;
    const failure = classifyAcceptFailure(error);
    if (failure.kind === "definitive") this.retire(failure.reason);
  }

  /** An abandoned accept that succeeded with positive proof of this session's win owes the peer one `end`. */
  private compensateAbandoned(accepting: Slot, view: CallView): void {
    if (accepting.intent?.status !== "abandoned") return;
    if (matchesIdentity(view.call, accepting) && view.call.state === "accepted" && view.acceptedByThisSession === true) {
      this.dispatchAction(view.call.id, "end");
    }
  }

  private beginJoin(): void {
    const joining = this.move({ phase: "joining", deadlineMs: null });
    const { callId } = joining;
    const request = this.deps.media.join({ callId: callId as string, gen: this.gen, signal: joining.abort.signal });
    void request.then(
      (join) => this.onJoined(joining, join),
      () => this.onJoinFailed(joining),
    );
  }

  private onJoined(joining: Slot, join: MediaJoin): void {
    if (this.isCurrent(joining)) this.move({ phase: "active", media: join });
    else this.releaseMedia(join);
  }

  /** F-T-015-303: a local failure of an accepted call ends it for the peer too, once. */
  private onJoinFailed(joining: Slot): void {
    if (!this.isCurrent(joining)) return;
    this.retire("connection_error");
    this.dispatchAction(joining.callId, "end");
  }

  /** Synchronous local teardown: bump `gen`, stop media, cancel timers and aborts, release the slot. No REST here. */
  private retire(reason: EndedReason): void {
    const slot = this.slot;
    if (!isLive(slot)) return;
    slot.cancelTimer();
    slot.abort.abort();
    if (slot.intent?.status === "pending") slot.intent.status = "abandoned";
    if (slot.callId !== null) this.remember(this.retired, slot.callId);
    this.releaseMedia(slot.media);
    this.gen += 1;
    this.slot = { ...slot, phase: "ended", endedReason: reason, media: null, cancelTimer: noop };
    this.emit();
  }

  private move(patch: Partial<Slot>, base: Slot | null = this.slot): Slot {
    if (base === null) throw new Error("no call slot");
    base.cancelTimer();
    this.gen += 1;
    const next: Slot = { ...base, ...patch };
    const armGen = this.gen;
    const armed = next.deadlineMs !== null && LIVE_DEADLINE_PHASES.includes(next.phase);
    const cancelTimer = armed ? this.deps.setTimer(() => (this.gen === armGen ? this.checkDeadlines() : undefined), Math.max(0, (next.deadlineMs as number) - this.deps.now())) : noop;
    this.slot = { ...next, cancelTimer };
    this.emit();
    return this.slot;
  }

  private newSlot(fields: Omit<Slot, "intent" | "media" | "abort" | "cancelTimer" | "endedReason">): Slot {
    return { ...fields, intent: null, media: null, abort: new AbortController(), cancelTimer: noop, endedReason: null };
  }

  private clearEnded(): void {
    if (this.slot?.phase !== "ended") return;
    this.slot = null;
    this.gen += 1;
    this.emit();
  }

  /** A UI intent applies only to the displayed generation and id (both may be null before an id exists). */
  private isDisplayed(gen: number, callId: string | null): boolean {
    return gen === this.gen && callId === (this.slot?.callId ?? null);
  }

  private isCurrent(slot: Slot): boolean {
    return this.slot !== null && this.slot.phase === slot.phase && this.slot.abort === slot.abort && this.slot.intent === slot.intent && this.slot.callId === slot.callId;
  }

  private isCurrentAttempt(launchedGen: number): boolean {
    return this.gen === launchedGen && this.slot?.phase === "outgoingStarting";
  }

  private releaseMedia(media: MediaJoin | null): void {
    try {
      media?.release();
    } catch {
      // The media adapter owns its own fallback stop; teardown never throws into the controller.
    }
  }

  /** One REST action per (call, action); refused after `destroy`. Errors are swallowed: teardown already happened. */
  private dispatchAction(callId: string | null, action: "cancel" | "decline" | "end"): void {
    if (callId === null) return;
    const key = `${callId}:${action}`;
    if (this.dispatched.has(key)) return;
    this.dispatched.add(key);
    void this.send(() => this.deps.api.act(callId, action))?.catch(() => undefined);
  }

  private send<T>(request: () => Promise<T>): Promise<T> | null {
    if (this.destroyed) return null;
    try {
      return request();
    } catch (error) {
      return Promise.reject(error instanceof ApiError ? error : new Error("dispatch failed"));
    }
  }

  private remember(into: Set<string>, id: string): void {
    into.add(id);
    if (into.size > REMEMBERED_IDS) into.delete(into.values().next().value as string);
  }

  private emit(): void {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
  }
}
