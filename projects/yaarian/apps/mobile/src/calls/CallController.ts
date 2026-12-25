import type { Call } from "@yaarian/shared";

import { ApiError } from "../api/errors";
import type { BusEvent } from "../events/bus";
import { notify } from "../events/notify";
import { CallReads } from "./callReads";
import type { CallApi, CallView, PracticeCallApi, PracticeCallView } from "./callApi";
import { classifyAcceptFailure, createFailureReason, matchesIdentity, matchesPracticeIdentity, ringDeadlineMs, terminalReason, type CallIdentity } from "./callEvidence";
import type { CallPhase, CallRole, CallSnapshot, EndedReason, MediaJoin, MediaPort, PracticeFacts } from "./callTypes";
import { isConnected } from "./connectedPredicate";
import { createTokenProvider, JoinFailure } from "./tokenProvider";

/** Provisional deadline for the create POST to return an id (design: "Deadlines and event precedence"). */
export const OUTGOING_START_DEADLINE_MS = 10_000;
/** The other person must be gone this long before the screen says so: a hang-up's `call.ended` arrives within it. */
export const PEER_GONE_SHOWN_MS = 2_000;
/** A wait this long names the absence in the end text. Shorter, a block or a hang-up reads like any end (D-302). */
export const PEER_ABSENT_END_MS = 20_000;
/**
 * The longest a practice join may take, from `joinPractice`. The server ends a call with one person 30 s after the yes
 * (D-302). Check it against the joins measured in the phone test (T-039) before practice calls are switched on.
 */
export const PRACTICE_JOIN_LIMIT_MS = 20_000;
/** When "About two minutes left." is due before the end of a practice call. */
export const TWO_MINUTES_MS = 120_000;
/**
 * A practice call's time is "nearly used up" from this long before its end. The app first sees a call after its start:
 * both have to join within 30 s of the yes (D-302), so it counts up to about half a minute short, and the end takes a
 * moment to arrive. Twice that.
 */
export const NEARLY_OVER_MS = 60_000;
/** With this much left or less, "About two minutes left." is not said any more (F-T-041-2591). */
export const LATE_WARNING_MS = 90_000;
/** How long a join that was taken back waits for the answer to its End. */
export const TAKE_BACK_WAIT_MS = 10_000;

type Schedule = (run: () => void, delayMs: number) => () => void;

/** `refused`: a clear no (4xx), so nothing was stored. `unknown`: no answer or a 5xx, it may have been. */
export type BlockOutcome = "stored" | "refused" | "unknown";
export type BlockListener = (peerId: string, outcome: Promise<BlockOutcome>) => void;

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
  /** Reads and ends practice calls; without it `joinPractice` refuses. */
  practiceApi?: PracticeCallApi;
}

/** A practice call to join: as the server read it, and the accepted request it must have been made from. */
export interface PracticeJoin {
  call: PracticeCallView["call"];
  request: { id: string; requester: string; recipient: string };
  /** The name to show for the other person; null if none could be read. */
  peerName: string | null;
  /**
   * After `joinPractice` returned true, exactly one of these two is called, once (also before it returns): the room is
   * connected, or this join is finished and never was. `over` leaves no call screen, and the caller sends no End: any
   * owed one is the controller's. `silent` means the person ended it (a block, End call, Cancel, sign-out by way of
   * `finish`), and the caller shows no text.
   */
  onConnected: () => void;
  onOver: (silent: boolean) => void;
}

/**
 * A practice slot's facts, the one word of its join (whichever of the two comes first) and the time of its call. The
 * time is counted from when this app first saw the call, never against the server's clock: a late join counts too long.
 */
function practiceSlot({ call, peerName, onConnected, onOver }: PracticeJoin, now: () => number, setTimer: Schedule, changed: () => void) {
  const lengthMs = Date.parse(call.endsAt) - Date.parse(call.createdAt);
  const seenAtMs = now();
  let time: PracticeFacts["time"];
  const stopWarning =
    lengthMs > TWO_MINUTES_MS
      ? setTimer(() => {
          // A timer rests while the app is in the back and runs late: said only while it is still about true (2591).
          if (lengthMs - (now() - seenAtMs) <= LATE_WARNING_MS) return;
          time = "twoMinutesLeft";
          changed();
        }, lengthMs - TWO_MINUTES_MS)
      : noop;
  let told: "connected" | "over" | null = null;
  const once = (word: "connected" | "over", say: () => void): void => {
    if (told !== null) return;
    told = word;
    say();
  };
  return {
    get facts(): PracticeFacts {
      return { createdAt: call.createdAt, endsAt: call.endsAt, peerName, ...(time === undefined ? {} : { time }) };
    },
    /**
     * The call is over: its time was used up only if, with nearly all of it gone, the server ended it or the room was
     * lost. At the end the server closes the room too, and that may be heard before the event (F-T-041-2590).
     */
    ended: (reason: EndedReason): void => {
      stopWarning();
      const byServer = reason === "ended" || reason === "connection_error";
      if (byServer && now() - seenAtMs >= lengthMs - NEARLY_OVER_MS) time = "timeOver";
    },
    wasConnected: (): boolean => told === "connected",
    connected: () => once("connected", onConnected),
    over: (silent: boolean) => once("over", () => onOver(silent)),
  };
}

/**
 * The local accept intent. `consumed` once a positive proof advanced the slot (a later POST reply is then ignored);
 * `abandoned` if the slot was retired first. `post` tracks the accept POST: only while it is `inFlight` may an
 * unmarked accepted read be recorded without ending the intent.
 */
interface AcceptIntent {
  status: "pending" | "consumed" | "abandoned";
  post: "inFlight" | "failed" | "done";
}

/** Call events that arrived before the create reply named the call id: bounded, coalesced. */
interface EarlyEvents {
  events: { type: string; callId: string }[];
  overflow: boolean;
}
const MAX_EARLY_EVENTS = 8;

interface Slot extends CallIdentity {
  phase: Exclude<CallPhase, "idle">;
  role: CallRole;
  peerId: string;
  /** Start deadline in outgoingStarting, then the server ring deadline. Once joining, only a practice join has one. */
  deadlineMs: number | null;
  /** The call's own server ring deadline once its id is bound (kept after joining): a retired id is remembered until then. */
  ringEndMs: number | null;
  intent: AcceptIntent | null;
  reads: CallReads | CallReads<PracticeCallView> | null;
  /** Null for a friend call. */
  practice: ReturnType<typeof practiceSlot> | null;
  early: EarlyEvents | null;
  /** F-T-015-702: set when the early-event buffer overflowed: no join until a fresh GET after binding was applied. */
  verifyPending: boolean;
  /** F-T-015-702: acceptance seen (create reply, early or live hint, read) but not yet joined: decides the hang-up action. */
  acceptedObserved: boolean;
  media: MediaJoin | null;
  /** Whether the other person has been in our room, since when they are not, and whether that is long enough to show. */
  peerSeen: boolean;
  absentSinceMs: number | null;
  goneShown: boolean;
  abort: AbortController;
  cancelTimer: () => void;
  endedReason: EndedReason | null;
  /** The controller generation at which this slot object was created: equal to `gen` iff no transition happened since. */
  epoch: number;
}

const TERMINAL_EVENTS: Readonly<Record<string, EndedReason>> = {
  "call.declined": "declined",
  "call.expired": "expired",
  "call.cancelled": "cancelled",
  "call.ended": "ended",
};
const POLLING_PHASES: readonly CallPhase[] = ["outgoingRinging", "accepting"];
const noop = (): void => undefined;
const isLive = (slot: Slot | null): slot is Slot => slot !== null && slot.phase !== "ended";
/** A practice call whose join has not said `connected`: however it ends now, it leaves no call screen behind. */
const unjoinedPractice = (slot: Slot): boolean => slot.practice !== null && !slot.practice.wasConnected();

/**
 * One call slot per signed-in session, plain TypeScript (design: docs/call-lifecycle.md). Every transition bumps
 * `gen`; every async completion captures `gen` and the slot's identity and is compared before it is applied. A stale
 * completion only compensates: it never re-enters a newer slot.
 */
export class CallController {
  private gen = 0;
  private slot: Slot | null = null;
  private destroyed = false;
  /** Removes the listener on the active call's media handle; reset on every teardown. */
  private detachMedia: () => void = noop;
  /** The pending "they are gone" timer; cleared when they return and on every teardown. */
  private cancelPeerTimer: () => void = noop;
  private listeners: readonly ((snapshot: CallSnapshot) => void)[] = [];
  private blockListeners: readonly BlockListener[] = [];
  /** Call ids remembered until their ring window is over (id -> epoch ms), so a replayed ring cannot re-enter. */
  private readonly retired = new Map<string, number>();
  private readonly declined = new Map<string, number>();
  private readonly endSent = new Set<string>();

  constructor(private readonly deps: CallControllerDeps) {}

  snapshot(): CallSnapshot {
    const slot = this.slot;
    if (slot === null) {
      return { phase: "idle", gen: this.gen, callId: null, role: null, peerId: null, friendshipId: null, endedReason: null, overlay: false, ringExpiresAtMs: null, connected: false, peerAbsence: null };
    }
    return {
      phase: slot.phase,
      gen: this.gen,
      callId: slot.callId,
      role: slot.role,
      peerId: slot.peerId,
      friendshipId: slot.friendshipId,
      endedReason: slot.endedReason,
      ...(slot.practice === null ? {} : { practice: slot.practice.facts }),
      overlay: !(slot.phase === "ended" && slot.endedReason === "expired"),
      ringExpiresAtMs: slot.phase === "outgoingStarting" || slot.practice !== null ? null : slot.deadlineMs,
      connected: slot.phase === "active" && this.mediaConnected(slot.media),
      peerAbsence: this.peerAbsence(slot),
    };
  }

  private peerAbsence(slot: Slot): CallSnapshot["peerAbsence"] {
    if (slot.phase !== "active" || slot.absentSinceMs === null) return null;
    if (!slot.peerSeen) return "notYet";
    return slot.goneShown ? "left" : null;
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
    const base = this.newSlot({ phase: "outgoingStarting", role: "caller", peerId, callId: null, callerId: this.deps.selfId, calleeId: peerId, friendshipId, deadlineMs: this.deps.now() + OUTGOING_START_DEADLINE_MS, ringEndMs: null, early: { events: [], overflow: false } });
    const attempt = this.move({}, base);
    if (attempt === null) return;
    const launchedGen = this.gen;
    const create = this.send(() => this.deps.api.createCall(friendshipId));
    void create?.then(
      (view) => this.onCreateReply(attempt, launchedGen, view),
      (error: unknown) => this.onCreateFailure(launchedGen, error),
    );
  }

  /** The user pressed Accept on the displayed ring. Fails closed while the rollout switch is off. */
  accept(gen: number, callId: string | null): void {
    this.checkDeadlines();
    const slot = this.slot;
    if (!this.deps.acceptEnabled || !this.isDisplayed(gen, callId) || slot?.phase !== "incomingRinging") return;
    const intent: AcceptIntent = { status: "pending", post: "inFlight" };
    const accepting = this.move({ phase: "accepting", intent });
    if (accepting === null) return;
    this.checkDeadlines(); // a subscriber may have consumed the last millisecond: never POST at or past the deadline
    if (!this.isCurrent(accepting)) return;
    const send = this.send(() => this.deps.api.act(accepting.callId as string, "accept"));
    void send?.then(
      (view) => this.onAcceptReply(accepting, intent, view),
      (error: unknown) => this.onAcceptFailure(accepting, intent, error),
    );
  }

  /**
   * Joins an accepted practice call: a slot directly in `joining`. False: no slot was made (another call holds it, the
   * call is not the request's, or it is over, which `onOver` is told) and no ring was declined.
   */
  joinPractice(join: PracticeJoin): boolean {
    const { call, request } = join;
    const { selfId } = this.deps;
    const identity = { callId: call.id, callerId: request.requester, calleeId: request.recipient, friendshipId: null, requestId: request.id };
    const mine = request.requester === selfId || request.recipient === selfId;
    if (this.destroyed || this.deps.practiceApi === undefined || !mine || !matchesPracticeIdentity(call, identity)) return false;
    if (call.state === "ended") {
      join.onOver(false);
      return false;
    }
    this.checkDeadlines();
    if (this.slot !== null && this.snapshot().overlay) return false; // an ended call keeps the slot until it is closed
    this.clearEnded();
    if (this.slot !== null) return false; // a subscriber took it meanwhile
    const role: CallRole = request.requester === selfId ? "caller" : "callee";
    const peerId = role === "caller" ? request.recipient : request.requester;
    const deadlineMs = this.deps.now() + PRACTICE_JOIN_LIMIT_MS;
    const base = this.newSlot({ ...identity, phase: "joining", role, peerId, deadlineMs, ringEndMs: null, practice: practiceSlot(join, this.deps.now, this.deps.setTimer, () => this.emit()) });
    const joining = this.move({}, base);
    if (joining !== null) this.connect(joining);
    return true;
  }

  /** Close, Decline or Cancel: local teardown first, then the one REST action the authoritative state calls for. */
  hangUp(gen: number, callId: string | null): void {
    this.checkDeadlines();
    const slot = this.slot;
    if (!isLive(slot) || !this.isDisplayed(gen, callId)) return;
    const { phase } = slot;
    if (phase === "outgoingStarting") return this.retire("cancelled");
    const action = phase === "outgoingRinging" ? (slot.acceptedObserved ? "end" : "cancel") : phase === "incomingRinging" || phase === "accepting" ? "decline" : "end";
    const correctable = action === "cancel" || (action === "decline" && slot.intent !== null);
    const send = (): void => void this.dispatchAction(slot.callId, action, correctable ? slot : undefined, slot.practice !== null);
    this.retire(action === "cancel" ? "cancelled" : action === "decline" ? "declined" : "hangup", send);
  }

  /**
   * "Cancel" while connecting: stops the join of this call, sends the one End and says `over`, silent. Settles when
   * that End has any answer, or after `TAKE_BACK_WAIT_MS` without one: a new request sent sooner would meet the old
   * call. Never rejects. There is no such join, or it has connected ("End call" is then the way): nothing happens, and
   * it settles at once.
   */
  takeBackPractice(callId: string): Promise<void> {
    const slot = this.slot;
    if (!isLive(slot) || slot.callId !== callId || !unjoinedPractice(slot)) return Promise.resolve();
    let answered = Promise.resolve();
    this.retire("hangup", () => (answered = this.dispatchAction(callId, "end", undefined, true)));
    return new Promise((resolve) => {
      const cancel = this.deps.setTimer(resolve, TAKE_BACK_WAIT_MS);
      void answered.then(() => {
        cancel();
        resolve();
      });
    });
  }

  dismiss(gen: number): void {
    if (this.slot?.phase === "ended" && gen === this.gen) this.clearEnded();
  }

  /** Foreground and every entry point: a delayed timer cannot keep a ring alive past its deadline. */
  checkDeadlines(): void {
    const slot = this.slot;
    if (!isLive(slot) || slot.deadlineMs === null || this.deps.now() < slot.deadlineMs) return;
    if (slot.practice !== null) this.giveUpJoin(slot);
    else this.retire("expired");
  }

  /** The practice join took too long. */
  private giveUpJoin(slot: Slot): void {
    this.failLocally(slot, "connection_error");
  }

  /** Socket open and foreground: re-check deadlines and refresh every known live id, coalesced. */
  refresh(): void {
    if (this.destroyed) return;
    this.checkDeadlines();
    const slot = this.slot;
    if (isLive(slot)) slot.reads?.trigger();
  }

  /** Told of every Block tapped here, before anything is given up; `outcome` follows with the server's answer. */
  subscribeBlocks(listener: BlockListener): () => void {
    this.blockListeners = [...this.blockListeners, listener];
    return () => {
      this.blockListeners = this.blockListeners.filter((item) => item !== listener);
    };
  }

  /** Every Block control goes through here: a same-peer Block stops media before the request is made. */
  async blockPeer(peerId: string): Promise<"ok" | "failed"> {
    let tell: (outcome: BlockOutcome) => void = noop;
    const outcome = new Promise<BlockOutcome>((resolve) => (tell = resolve));
    notify(this.blockListeners, (listener) => listener(peerId, outcome));
    const slot = isLive(this.slot) && this.slot.peerId === peerId ? this.slot : null;
    if (slot !== null) this.retire("blocked");
    const request = this.send(() => this.deps.blockPeer(peerId));
    if (request === null) {
      tell("unknown");
      return "failed";
    }
    return await request.then(
      () => {
        tell("stored");
        return "ok" as const;
      },
      (error: unknown) => {
        tell(error instanceof ApiError && error.status >= 400 && error.status < 500 ? "refused" : "unknown");
        // A block ends a call by itself; one that failed did not, and the join is over all the same.
        if (slot !== null && unjoinedPractice(slot)) this.dispatchAction(slot.callId, "end", undefined, true);
        return "failed" as const;
      },
    );
  }

  /** D-152: dispatches on `type` and ignores the envelope version `v`; a v2 `consent.updated` offer matches nothing here. */
  handleEvent(event: BusEvent): void {
    if (this.destroyed) return;
    this.checkDeadlines();
    if (event.type === "call.ringing") return this.onRing(event.call);
    const slot = this.slot;
    if (!isLive(slot)) return;
    if (event.type === "block.applied") return event.accountId === slot.peerId ? this.retire("blocked") : undefined;
    if (!("callId" in event)) return;
    if (slot.phase === "outgoingStarting") return this.bufferEarly(slot, event.type, event.callId);
    if (event.callId !== slot.callId) return;
    const reason = TERMINAL_EVENTS[event.type];
    if (reason !== undefined) return this.endedByServer(slot, reason);
    if (event.type !== "call.accepted") return;
    if (slot.phase === "outgoingRinging") this.onCallerAccepted(slot);
    else if (slot.phase === "incomingRinging") this.retire("answeredElsewhere");
    else if (slot.phase === "accepting") slot.reads?.trigger();
  }

  /** An accepted hint or read for the caller: remembered for hang-up, and joins only once no verification is owed. */
  private onCallerAccepted(slot: Slot): void {
    if (!slot.acceptedObserved) this.slot = { ...slot, acceptedObserved: true };
    if (slot.verifyPending) slot.reads?.trigger();
    else this.beginJoin();
  }

  private bufferEarly(slot: Slot, type: string, callId: string): void {
    const early = slot.early;
    if (early === null || early.events.some((item) => item.type === type && item.callId === callId)) return;
    if (early.events.length >= MAX_EARLY_EVENTS) early.overflow = true;
    else early.events.push({ type, callId });
  }

  /** Sign-out or a 401: stop all media now, cancel timers, and refuse every later send. */
  destroy(): void {
    this.destroyed = true;
    this.retire("ended");
    this.slot?.cancelTimer();
    this.slot = null;
    this.gen += 1;
    this.listeners = [];
  }

  private onRing(call: Call): void {
    const { selfId, now } = this.deps;
    const known = this.isRemembered(this.retired, call.id) || this.isRemembered(this.declined, call.id) || this.slot?.callId === call.id;
    if (call.callee !== selfId || now() >= ringDeadlineMs(call) || known) return;
    this.clearEnded();
    if (this.slot !== null) {
      this.remember(this.declined, call.id, ringDeadlineMs(call));
      this.dispatchAction(call.id, "decline");
      return;
    }
    const base = this.newSlot({ phase: "incomingRinging", role: "callee", peerId: call.caller, callId: call.id, callerId: call.caller, calleeId: call.callee, friendshipId: call.friendshipId, deadlineMs: ringDeadlineMs(call), ringEndMs: ringDeadlineMs(call) });
    this.move({}, base);
  }

  private onCreateReply(attempt: Slot, launchedGen: number, view: CallView): void {
    if (this.isCurrentAttempt(launchedGen)) this.checkDeadlines();
    const { call } = view;
    const matched = matchesIdentity(call, attempt);
    if (!this.isCurrentAttempt(launchedGen)) return this.compensateCreate(attempt, call, matched);
    if (!matched) return this.retire("mismatch");
    const reason = terminalReason(call.state);
    if (reason !== null) return this.retire(reason);
    const early = (attempt.early?.events ?? []).filter((item) => item.callId === call.id);
    const earlyTerminal = early.map((item) => TERMINAL_EVENTS[item.type]).find((reason) => reason !== undefined);
    if (earlyTerminal !== undefined) return this.retire(earlyTerminal);
    const deadlineMs = ringDeadlineMs(call);
    if (this.deps.now() >= deadlineMs) return this.retire("expired");
    const overflow = attempt.early?.overflow === true;
    const accepted = call.state === "accepted" || early.some((item) => item.type === "call.accepted");
    const bound = this.move({ phase: "outgoingRinging", callId: call.id, deadlineMs, ringEndMs: deadlineMs, early: null, verifyPending: overflow, acceptedObserved: accepted });
    if (bound === null) return;
    this.checkDeadlines(); // F-T-015-703: a subscriber may have consumed the last millisecond: never join at or past the deadline
    if (!this.isCurrent(bound)) return;
    if (overflow) bound.reads?.trigger();
    else if (accepted) this.beginJoin();
  }

  private onCreateFailure(launchedGen: number, error: unknown): void {
    if (this.isCurrentAttempt(launchedGen)) this.checkDeadlines();
    if (this.isCurrentAttempt(launchedGen)) this.retire(createFailureReason(error));
  }

  /** A reply for a retired attempt can only compensate, and only for a call this attempt itself created. */
  private compensateCreate(attempt: Slot, call: Call, matched: boolean): void {
    if (!matched) return;
    this.remember(this.retired, call.id, ringDeadlineMs(call));
    if (call.state === "ringing") this.dispatchAction(call.id, "cancel", { ...attempt, callId: call.id });
    else if (call.state === "accepted") this.dispatchAction(call.id, "end");
  }

  private onAcceptReply(accepting: Slot, intent: AcceptIntent, view: CallView): void {
    intent.post = "done";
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
    if (failure.kind === "definitive") return this.retire(failure.reason);
    intent.post = "failed";
    accepting.reads?.oweFresh();
  }

  /** A current, non-overtaken GET answer for the live slot: events and REST are one monotonic evidence stream. */
  private applyRead(view: CallView): void {
    this.checkDeadlines();
    const slot = this.slot;
    if (!isLive(slot)) return;
    const { call } = view;
    if (!matchesIdentity(call, slot)) return this.retire("mismatch");
    const reason = terminalReason(call.state);
    if (reason !== null) return this.endedByServer(slot, reason);
    if (slot.verifyPending && !(call.state === "ringing" && slot.acceptedObserved)) this.slot = { ...slot, verifyPending: false }; // F-T-015-702: a stale ringing read never settles known acceptance
    if (call.state !== "accepted") return;
    if (slot.phase === "outgoingRinging") this.beginJoin();
    else if (slot.phase === "incomingRinging") this.retire("answeredElsewhere");
    else if (slot.phase === "accepting") this.acceptedWhileAccepting(slot, view);
  }

  private applyPracticeRead(view: PracticeCallView): void {
    const slot = this.slot;
    if (!isLive(slot)) return;
    if (!matchesPracticeIdentity(view.call, slot)) return this.retire("mismatch");
    if (view.call.state === "ended") this.endedByServer(slot, "ended");
  }

  /** The server's end of the call, whichever way it was heard: event, read or a refused room token. */
  private endedByServer(slot: Slot, reason: EndedReason): void {
    this.retire(this.remoteEndReason(slot, reason));
  }

  private acceptedWhileAccepting(slot: Slot, view: CallView): void {
    const intent = slot.intent;
    if (intent === null) return;
    if (view.acceptedByThisSession === true) {
      intent.status = "consumed";
      this.beginJoin();
    } else if (intent.post !== "inFlight") {
      this.retire("answeredElsewhere");
    }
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
    if (joining !== null) this.connect(joining);
  }

  /** The room token and the media join of a slot that has just entered `joining`. */
  private connect(joining: Slot): void {
    const callId = joining.callId as string;
    const token = createTokenProvider({
      callId,
      fetchToken: (id, signal) => this.send(() => this.deps.api.fetchRoomToken(id, signal)) ?? Promise.reject(new Error("destroyed")),
      now: this.deps.now,
      setTimer: this.deps.setTimer,
      signal: joining.abort.signal,
    });
    const request = this.deps.media.join({ callId, gen: this.gen, signal: joining.abort.signal, token });
    void request.then(
      (join) => this.onJoined(joining, join),
      (error: unknown) => this.onJoinFailed(joining, error),
    );
  }

  /**
   * F-T-015-801: the slot owns the room handle from the moment it arrives, BEFORE `move` closes the old reads (whose abort
   * listener may re-enter with Block or destroy). `retire` is then the one release path: whichever of cancellation, Block
   * or destroy runs first releases the handle once and leaves an ended slot with `media: null`, so the others see it gone.
   */
  private onJoined(joining: Slot, join: MediaJoin): void {
    this.checkDeadlines(); // a delayed timer must not let a late practice join through
    const slot = this.slot;
    if (slot === null || !this.isCurrent(joining)) return this.releaseMedia(join);
    if (!this.safeState(join)?.roomConnected) {
      this.failLocally(joining, "connection_error"); // F-T-015-724: retire the failed call FIRST: releasing the handle can re-enter
      this.releaseMedia(join); // F-T-015-709: never publish active for a room that is not connected
      return;
    }
    this.slot = { ...slot, media: join };
    this.readPeer(); // before the move: the first `active` snapshot already says who is there
    const active = this.move({ phase: "active", deadlineMs: null });
    if (active === null) return;
    this.detachMedia = join.subscribe(() => this.onMediaChange(active));
    if (!this.safeState(join)?.roomConnected) this.failLocally(joining, "connection_error"); // a disconnect during the handoff
    else if (this.isCurrent(active) && this.readPeer()) this.emit(); // they came or went during the handoff
    if (!this.isCurrent(active)) return;
    try {
      join.beginCapture(active.epoch);
    } catch {
      // The media adapter owns its own failure handling; it reports a failed capture as a disconnect.
    }
    joining.practice?.connected(); // last, so that a caller that ends the call here finds it whole
  }

  /** The room, publication, mute or track state changed: a disconnect retires the call, anything else refreshes `connected`. */
  private onMediaChange(active: Slot): void {
    if (!this.isCurrent(active)) return;
    if (!this.safeState(active.media)?.roomConnected) this.failLocally(active, "connection_error");
    else {
      this.readPeer();
      this.emit();
    }
  }

  /**
   * Notes whether the other person is in the slot's room, and says whether that changed. The caller emits. Both times are
   * on the controller's clock; a repeated notification restarts neither.
   */
  private readPeer(): boolean {
    const slot = this.slot;
    const state = slot === null ? null : this.safeState(slot.media);
    if (slot === null || state === null) return false;
    if (state.peerPresent) {
      if (slot.peerSeen && slot.absentSinceMs === null) return false;
      this.cancelPeerTimer();
      this.slot = { ...slot, peerSeen: true, absentSinceMs: null, goneShown: false };
    } else {
      if (slot.absentSinceMs !== null) return false;
      this.slot = { ...slot, absentSinceMs: this.deps.now() };
      if (slot.peerSeen) this.cancelPeerTimer = this.deps.setTimer(() => this.showGone(), PEER_GONE_SHOWN_MS);
    }
    return true;
  }

  /** The timer is cancelled by their return and by every teardown, so it only ever finds them still gone. */
  private showGone(): void {
    const slot = this.slot;
    if (!isLive(slot) || slot.absentSinceMs === null) return;
    this.slot = { ...slot, goneShown: true };
    this.emit();
  }

  /** An end this app did not ask for. Our own hang-up, block and sign-out never come through here. */
  private remoteEndReason(slot: Slot, reason: EndedReason): EndedReason {
    const waited = slot.phase === "active" && slot.absentSinceMs !== null && this.deps.now() - slot.absentSinceMs >= PEER_ABSENT_END_MS;
    return reason === "ended" && waited ? "peerAbsent" : reason;
  }

  /** F-T-015-303: a local failure of an accepted call ends it for the peer too, once. */
  private onJoinFailed(joining: Slot, error: unknown): void {
    if (!this.isCurrent(joining)) return;
    const reason = error instanceof JoinFailure ? error.reason : "connection_error";
    if (reason === "ended" && unjoinedPractice(joining)) return this.endedByServer(joining, reason);
    this.failLocally(joining, reason);
  }

  private failLocally(slot: Slot, reason: EndedReason): void {
    const end = (): void => void this.dispatchAction(slot.callId, "end", undefined, slot.practice !== null);
    this.retire(reason, end);
  }

  private safeState(media: MediaJoin | null) {
    try {
      return media?.state() ?? null;
    } catch {
      return null;
    }
  }

  private mediaConnected(media: MediaJoin | null): boolean {
    const state = this.safeState(media);
    return state !== null && isConnected(state);
  }

  /**
   * Synchronous local teardown. The slot is invalidated (`gen` bumped, ended slot installed, dispatch refused to stale
   * callers) BEFORE anything that can call back: timers, the abort signal, the media release and subscribers.
   */
  private retire(reason: EndedReason, send: () => void = noop): void {
    const slot = this.slot;
    if (!isLive(slot)) return;
    const drop = unjoinedPractice(slot); // no ended screen: the slot is free at once
    if (slot.callId !== null && slot.ringEndMs !== null) this.remember(this.retired, slot.callId, slot.ringEndMs);
    if (slot.intent?.status === "pending") slot.intent.status = "abandoned";
    this.gen += 1;
    this.slot = drop ? null : { ...slot, phase: "ended", endedReason: reason, media: null, reads: null, early: null, cancelTimer: noop, epoch: this.gen };
    slot.cancelTimer();
    slot.practice?.ended(reason);
    this.detachMedia();
    this.detachMedia = noop;
    this.cancelPeerTimer();
    this.cancelPeerTimer = noop;
    this.releaseMedia(slot.media); // before the abort signal: an abort listener may call back (even Block) and must find the media already released
    slot.abort.abort();
    slot.reads?.close();
    this.emit();
    send(); // the End goes out before the word
    slot.practice?.over(reason === "blocked" || reason === "hangup"); // every teardown ends here; ignored once `connected` was told
  }

  /**
   * Replaces the slot and notifies subscribers. A subscriber runs synchronously and may replace the slot again, so this
   * returns null when the transition it made was superseded: the caller must not dispatch anything for it.
   */
  private move(patch: Partial<Slot>, base: Slot | null = this.slot): Slot | null {
    if (base === null) throw new Error("no call slot");
    base.cancelTimer();
    const before = this.gen;
    base.reads?.close(); // F-T-015-701: reads belong to their generation; the next slot gets its own
    if (this.gen !== before) return null; // F-T-015-721: an abort listener re-entered (Block, hang-up) and already moved on: this transition is void
    this.gen += 1;
    const merged: Slot = { ...base, ...patch, epoch: this.gen };
    const next: Slot = { ...merged, reads: merged.callId === null ? null : this.makeReads(merged.callId, merged.epoch, merged.practice !== null) };
    const armGen = this.gen;
    // A practice join is given up when its timer fires, whatever the clock says: the clock may only make it sooner.
    const due = (): void => {
      if (this.gen !== armGen) return;
      if (next.practice !== null && isLive(this.slot)) this.giveUpJoin(this.slot);
      else this.checkDeadlines();
    };
    const cancelTimer = next.deadlineMs !== null ? this.deps.setTimer(due, Math.max(0, next.deadlineMs - this.deps.now())) : noop;
    const stored: Slot = { ...next, cancelTimer };
    this.slot = stored;
    if (POLLING_PHASES.includes(next.phase)) next.reads?.startPolling();
    else next.reads?.stopPolling();
    this.emit();
    return this.slot === stored ? stored : null;
  }

  private newSlot(fields: Omit<Slot, "intent" | "reads" | "early" | "verifyPending" | "acceptedObserved" | "media" | "peerSeen" | "absentSinceMs" | "goneShown" | "abort" | "cancelTimer" | "endedReason" | "epoch" | "practice"> & Partial<Pick<Slot, "early" | "practice">>): Slot {
    return { reads: null, practice: null, early: null, verifyPending: false, acceptedObserved: false, ...fields, intent: null, media: null, peerSeen: false, absentSinceMs: null, goneShown: false, abort: new AbortController(), cancelTimer: noop, endedReason: null, epoch: this.gen };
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
    return this.slot?.epoch === slot.epoch;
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

  /**
   * One best-effort REST action; refused after `destroy`. Errors are swallowed: teardown already happened. `end` is sent
   * at most once per call. A `conflict` to a retired cancel or decline gets ONE corrective read (`correctable`).
   * Settles when the action has its answer, at once when none was sent; never rejects.
   */
  private dispatchAction(callId: string | null, action: "cancel" | "decline" | "end", correctable?: Slot, practice = false): Promise<void> {
    if (callId === null || (action === "end" && this.endSent.has(callId))) return Promise.resolve();
    if (action === "end") this.endSent.add(callId);
    const practiceApi = practice && action === "end" ? this.deps.practiceApi : undefined;
    const request = this.send<unknown>(() => (practiceApi === undefined ? this.deps.api.act(callId, action) : practiceApi.end(callId)));
    if (request === null) return Promise.resolve();
    return request.then(noop, (error: unknown) => {
      if (correctable !== undefined && error instanceof ApiError && error.code === "conflict") this.correctRetired(correctable);
    });
  }

  /** Only positive ownership proof for that exact retired call turns a lost cancel or decline into an `end`. */
  private correctRetired(retired: Slot): void {
    const read = retired.callId === null ? null : this.send(() => this.deps.api.getCall(retired.callId as string));
    void read?.then(
      (view) => {
        const owner = retired.role === "caller" || view.acceptedByThisSession === true;
        if (owner && view.call.state === "accepted" && matchesIdentity(view.call, retired)) this.dispatchAction(retired.callId, "end");
      },
      () => undefined,
    );
  }

  /** The reads of one slot generation: an answer applies only while that exact slot is still current. */
  private makeReads(callId: string, epoch: number, practice: boolean): CallReads | CallReads<PracticeCallView> {
    const practiceApi = practice ? this.deps.practiceApi : undefined;
    if (practiceApi !== undefined) {
      return new CallReads<PracticeCallView>({
        fetch: (signal) => this.send(() => practiceApi.get(callId, signal)) ?? Promise.reject(new Error("destroyed")),
        apply: (view) => (this.slot?.epoch === epoch ? this.applyPracticeRead(view) : undefined),
        setTimer: this.deps.setTimer,
      });
    }
    return new CallReads<CallView>({
      fetch: (signal) => this.send(() => this.deps.api.getCall(callId, signal)) ?? Promise.reject(new Error("destroyed")),
      apply: (view) => (this.slot?.epoch === epoch ? this.applyRead(view) : undefined),
      setTimer: this.deps.setTimer,
    });
  }

  private send<T>(request: () => Promise<T>): Promise<T> | null {
    if (this.destroyed) return null;
    try {
      return request();
    } catch (error) {
      return Promise.reject(error instanceof ApiError ? error : new Error("dispatch failed"));
    }
  }

  private isRemembered(from: Map<string, number>, id: string): boolean {
    return from.has(id);
  }

  /** Remembers `id` until `untilMs` (the end of its ring window); entries past their window are pruned (memory only). */
  private remember(into: Map<string, number>, id: string, untilMs: number): void {
    for (const [key, until] of into) if (until <= this.deps.now()) into.delete(key);
    into.set(id, untilMs);
  }

  private emit(): void {
    const snapshot = this.snapshot();
    notify(this.listeners, (listener) => listener(snapshot));
  }
}
