import type { AccountId, Call, CallId, ServerEvent } from "@yaarian/shared";

import { ringSecondsLeft } from "./ring";

/**
 * The call state machine (pure). Rules that make it race-safe:
 * - A terminal call id is final: later events or REST replies for it change nothing, and a REST reply can
 *   only move a call FORWARD (ringing -> accepted -> terminal), never back.
 * - The microphone opens only for a call this client owns: an outgoing call that was accepted, or an
 *   incoming call whose OWN accept request succeeded. A call that becomes `accepted` without our accept
 *   (answered on another session) ends as `answeredElsewhere` and never reaches `active`.
 * - While `POST /v1/calls` is in flight (`starting`) the call id is unknown, so early `call.accepted` and
 *   terminal events are buffered and replayed once the response arrives.
 * - An event for an unknown id asks the engine to reconcile with `GET /v1/calls/:id` instead of guessing.
 * - Ending a call (end, block, expiry, unmount) is local first: the phase becomes `ended` and media is torn
 *   down immediately; the REST hang-up is only an effect, and its kind (`cancel`, `decline`, `end`) comes
 *   from the last SERVER-reported call state, not from what the screen shows.
 * - Calls this client may still own after leaving them locally are remembered in `abandoned`, so a late
 *   REST or reconcile answer that finds one still live gets a hang-up instead of leaving it running.
 */

/** Whether this client has asked to answer an incoming call. */
export type AcceptIntent = "none" | "inFlight" | "failedAmbiguous";

export type EndReason = "declined" | "expired" | "cancelled" | "ended" | "answeredElsewhere" | "blocked";

export type CallPhase =
  | { kind: "idle" }
  | { kind: "starting"; seq: number }
  | { kind: "outgoing"; call: Call }
  | { kind: "incoming"; call: Call; accept: AcceptIntent; serverAccepted: boolean }
  | { kind: "active"; call: Call }
  | { kind: "ended"; callId: CallId; reason: EndReason; message: string };

type EarlyType = "call.accepted" | "call.declined" | "call.expired" | "call.cancelled" | "call.ended";
export interface EarlyEvent {
  callId: CallId;
  type: EarlyType;
}

export interface CallMachine {
  phase: CallPhase;
  /** Ids already finished, oldest first, bounded. Survives `dismiss`. */
  terminal: readonly CallId[];
  /** Events buffered while `starting`. */
  early: readonly EarlyEvent[];
  /** Ids we left locally but may still own on the server (never an answered-elsewhere call), bounded. */
  abandoned: readonly CallId[];
}

export const INITIAL_MACHINE: CallMachine = { phase: { kind: "idle" }, terminal: [], early: [], abandoned: [] };

export type HangupAction = "cancel" | "decline" | "end";

export type Effect =
  | { kind: "reconcile"; callId: CallId }
  | { kind: "teardownMedia" }
  | { kind: "accept"; callId: CallId }
  | { kind: "hangup"; callId: CallId; action: HangupAction };

export type CallInput =
  | { type: "server"; event: ServerEvent }
  | { type: "socketOpened" }
  | { type: "startRequested"; seq: number }
  | { type: "startResult"; seq: number; call: Call }
  | { type: "startFailed"; seq: number }
  /** The user pressed Accept on the incoming call. */
  | { type: "acceptRequested" }
  /** `POST /v1/calls/:id/actions` (accept) answered with this call. */
  | { type: "acceptResult"; callId: CallId; call: Call }
  | { type: "acceptFailed"; callId: CallId; ambiguous: boolean }
  /** A REST `Call` for an existing call: a hang-up reply or a reconcile `GET`. */
  | { type: "rest"; call: Call }
  /** `GET /v1/calls/:id` answered 404: the call is gone. */
  | { type: "restGone"; callId: CallId }
  | { type: "localEnd" }
  /** The user pressed Block on this account: capture stops now, whatever the block request does. */
  | { type: "blockStarted"; accountId: AccountId }
  /** The clock moved: a ring whose deadline passed without a server event ends locally. */
  | { type: "tick" }
  | { type: "dismiss" };

export interface StepResult {
  machine: CallMachine;
  effects: readonly Effect[];
}

const MAX_TERMINAL_IDS = 32;
const MAX_ABANDONED_IDS = 32;
const MAX_EARLY_EVENTS = 4;

const REASON_TEXT: Record<EndReason, string> = {
  declined: "Call declined",
  expired: "The call wasn't answered in time",
  cancelled: "Call cancelled",
  ended: "Call ended",
  answeredElsewhere: "This call was answered on another device",
  blocked: "Blocked. The call was ended.",
};

const EARLY_REASON: Record<Exclude<EarlyType, "call.accepted">, EndReason> = {
  "call.declined": "declined",
  "call.expired": "expired",
  "call.cancelled": "cancelled",
  "call.ended": "ended",
};

function reasonForState(state: Call["state"]): EndReason {
  return state === "declined" || state === "expired" || state === "cancelled" ? state : "ended";
}

function rank(state: Call["state"]): 0 | 1 | 2 {
  return state === "ringing" ? 0 : state === "accepted" ? 1 : 2;
}

function eventRank(type: EarlyType): 1 | 2 {
  return type === "call.accepted" ? 1 : 2;
}

function phaseCall(phase: CallPhase): Call | null {
  return phase.kind === "outgoing" || phase.kind === "incoming" || phase.kind === "active" ? phase.call : null;
}

function isBusy(phase: CallPhase): boolean {
  return phase.kind === "starting" || phaseCall(phase) !== null;
}

function bounded(list: readonly CallId[], id: CallId, max: number): readonly CallId[] {
  return list.includes(id) ? list : [...list, id].slice(-max);
}

/** The hang-up that matches the server's call state (never the screen). */
export function hangupAction(call: Call, me: AccountId): HangupAction {
  if (call.state === "accepted") return "end";
  return call.caller === me ? "cancel" : "decline";
}

const peerOf = (call: Call, me: AccountId): AccountId => (call.caller === me ? call.callee : call.caller);

/** Moves the machine to a finished call: marks the id terminal and tears media down if it was running. */
function finish(machine: CallMachine, callId: CallId, reason: EndReason, wasActive: boolean): StepResult {
  return {
    machine: {
      ...machine,
      phase: { kind: "ended", callId, reason, message: REASON_TEXT[reason] },
      terminal: bounded(machine.terminal, callId, MAX_TERMINAL_IDS),
    },
    effects: wasActive ? [{ kind: "teardownMedia" }] : [],
  };
}

function incoming(call: Call): CallPhase {
  return { kind: "incoming", call, accept: "none", serverAccepted: false };
}

/** The phase for a call that is not accepted yet (or our own accepted outgoing call). */
function phaseFor(call: Call, me: AccountId): CallPhase {
  if (call.caller === me) return call.state === "accepted" ? { kind: "active", call } : { kind: "outgoing", call };
  return incoming(call);
}

/**
 * The server says the current call is accepted. Our own outgoing call opens the room; an incoming call does
 * so only through OUR accept request, so otherwise somebody else answered it.
 */
function markAccepted(machine: CallMachine, current: Call): StepResult {
  const phase = machine.phase;
  const call: Call = { ...current, state: "accepted" };
  if (phase.kind === "outgoing") return { machine: { ...machine, phase: { kind: "active", call } }, effects: [] };
  if (phase.kind === "active") return { machine: { ...machine, phase: { kind: "active", call } }, effects: [] };
  if (phase.kind === "incoming" && phase.accept === "inFlight") {
    // Our accept request is in flight: wait for its answer to learn whether it was us.
    return { machine: { ...machine, phase: { ...phase, call, serverAccepted: true } }, effects: [] };
  }
  if (phase.kind === "incoming") return finish(machine, call.id, "answeredElsewhere", false);
  return { machine, effects: [] };
}

/** Applies a call object for the call the machine is currently on (forward only). */
function applyCurrent(machine: CallMachine, call: Call): StepResult {
  const phase = machine.phase;
  const current = phaseCall(phase);
  if (current === null || current.id !== call.id || machine.terminal.includes(call.id)) return { machine, effects: [] };
  if (rank(call.state) < rank(current.state)) return { machine, effects: [] };
  if (call.state === "accepted") return markAccepted(machine, call);
  if (call.state === "ringing") {
    if (phase.kind === "outgoing") return { machine: { ...machine, phase: { kind: "outgoing", call } }, effects: [] };
    if (phase.kind === "incoming") return { machine: { ...machine, phase: { ...phase, call } }, effects: [] };
    return { machine, effects: [] };
  }
  return finish(machine, call.id, reasonForState(call.state), phase.kind === "active");
}

function applyEarly(machine: CallMachine, early: EarlyEvent): StepResult {
  const current = phaseCall(machine.phase);
  if (current === null || current.id !== early.callId || machine.terminal.includes(early.callId)) {
    return { machine, effects: [] };
  }
  if (early.type === "call.accepted") {
    if (rank(current.state) >= 1) return { machine, effects: [] };
    return markAccepted(machine, current);
  }
  return finish(machine, early.callId, EARLY_REASON[early.type], machine.phase.kind === "active");
}

function bufferEarly(early: readonly EarlyEvent[], next: EarlyEvent): readonly EarlyEvent[] {
  const existing = early.find((item) => item.callId === next.callId);
  if (existing !== undefined && eventRank(existing.type) >= eventRank(next.type)) return early;
  return [...early.filter((item) => item.callId !== next.callId), next].slice(-MAX_EARLY_EVENTS);
}

const EARLY_TYPES: readonly string[] = ["call.accepted", "call.declined", "call.expired", "call.cancelled", "call.ended"];

/** Leaves the current call locally now: media down first, then (maybe) a hang-up that matches the server state. */
function leave(machine: CallMachine, me: AccountId, nowMs: number, reason: EndReason): StepResult {
  const phase = machine.phase;
  const call = phaseCall(phase);
  if (call === null) {
    // `starting` has no id yet: go idle; a late start result is then cancelled by `startResult`.
    return phase.kind === "starting"
      ? { machine: { ...machine, phase: { kind: "idle" }, early: [] }, effects: [] }
      : { machine, effects: [] };
  }
  const done = finish(machine, call.id, reason, true);
  const effects: Effect[] = [{ kind: "teardownMedia" }];
  // Incoming and not answered by us: nothing of ours to end on another session's call, and nothing to own.
  const owned = phase.kind !== "incoming" || phase.accept === "inFlight";
  const abandoned = owned ? bounded(machine.abandoned, call.id, MAX_ABANDONED_IDS) : machine.abandoned;
  if (phase.kind === "incoming" && phase.accept === "inFlight") {
    // The accept answer decides (see `acceptResult`): an accepted call is ended there, never left running.
  } else if (call.state === "ringing" && ringSecondsLeft(call, nowMs) === 0) {
    effects.push({ kind: "reconcile", callId: call.id });
  } else {
    effects.push({ kind: "hangup", callId: call.id, action: hangupAction(call, me) });
  }
  return { machine: { ...done.machine, abandoned }, effects };
}

function serverEvent(machine: CallMachine, event: ServerEvent, me: AccountId, nowMs: number): StepResult {
  if (event.type === "block.applied") return blockPeer(machine, event.accountId, me, nowMs);
  if (event.type === "call.ringing") {
    const { call } = event;
    // `caller === me` is another session of ours placing a call: never adopt it (it would open our microphone).
    if (call.caller === me || isBusy(machine.phase) || machine.terminal.includes(call.id) || ringSecondsLeft(call, nowMs) === 0) {
      return { machine, effects: [] };
    }
    return { machine: { ...machine, phase: incoming(call) }, effects: [] };
  }
  if (!EARLY_TYPES.includes(event.type)) return { machine, effects: [] };
  const typed = event as Extract<ServerEvent, { type: EarlyType }>;
  const early: EarlyEvent = { callId: typed.callId, type: typed.type };
  if (machine.terminal.includes(early.callId)) return { machine, effects: [] };
  if (phaseCall(machine.phase)?.id === early.callId) return applyEarly(machine, early);
  if (machine.phase.kind === "starting") {
    return { machine: { ...machine, early: bufferEarly(machine.early, early) }, effects: [] };
  }
  return { machine, effects: [{ kind: "reconcile", callId: early.callId }] };
}

function blockPeer(machine: CallMachine, accountId: AccountId, me: AccountId, nowMs: number): StepResult {
  const call = phaseCall(machine.phase);
  if (call === null || peerOf(call, me) !== accountId) return { machine, effects: [] };
  return leave(machine, me, nowMs, "blocked");
}

function startResult(machine: CallMachine, seq: number, call: Call, me: AccountId): StepResult {
  if (machine.phase.kind !== "starting" || machine.phase.seq !== seq) {
    // The user left (or restarted) while the request was in flight: do not leave an unowned call behind.
    const finished = rank(call.state) === 2 || machine.terminal.includes(call.id);
    return { machine, effects: finished ? [] : [{ kind: "hangup", callId: call.id, action: hangupAction(call, me) }] };
  }
  const buffered = machine.early;
  const base: CallMachine = { ...machine, phase: { kind: "idle" }, early: [] };
  let result: StepResult;
  if (machine.terminal.includes(call.id)) result = { machine: base, effects: [] };
  else if (rank(call.state) === 2) result = finish(base, call.id, reasonForState(call.state), false);
  else result = { machine: { ...base, phase: phaseFor(call, me) }, effects: [] };
  const effects: Effect[] = [...result.effects];
  for (const item of buffered) {
    if (item.callId !== call.id) {
      effects.push({ kind: "reconcile", callId: item.callId });
      continue;
    }
    const replay = applyEarly(result.machine, item);
    result = { machine: replay.machine, effects: [] };
    effects.push(...replay.effects);
  }
  return { machine: result.machine, effects };
}

/** A REST call object: for an abandoned id still live, hang it up; otherwise it is the current call's news. */
function rest(machine: CallMachine, call: Call, me: AccountId): StepResult {
  if (machine.abandoned.includes(call.id) && phaseCall(machine.phase)?.id !== call.id) {
    const abandoned = machine.abandoned.filter((id) => id !== call.id);
    if (rank(call.state) === 2) {
      return { machine: { ...machine, abandoned, terminal: bounded(machine.terminal, call.id, MAX_TERMINAL_IDS) }, effects: [] };
    }
    return { machine: { ...machine, abandoned }, effects: [{ kind: "hangup", callId: call.id, action: hangupAction(call, me) }] };
  }
  return applyCurrent(machine, call);
}

function acceptRequested(machine: CallMachine, nowMs: number): StepResult {
  const phase = machine.phase;
  if (phase.kind !== "incoming" || (phase.accept !== "none" && phase.accept !== "failedAmbiguous")) return { machine, effects: [] };
  if (phase.call.state !== "ringing" || ringSecondsLeft(phase.call, nowMs) === 0) return { machine, effects: [] };
  return { machine: { ...machine, phase: { ...phase, accept: "inFlight" } }, effects: [{ kind: "accept", callId: phase.call.id }] };
}

function acceptResult(machine: CallMachine, callId: CallId, call: Call, me: AccountId): StepResult {
  const phase = machine.phase;
  if (phase.kind === "incoming" && phase.call.id === callId && !machine.terminal.includes(callId)) {
    if (call.state === "accepted") return { machine: { ...machine, phase: { kind: "active", call } }, effects: [] };
    if (rank(call.state) === 2) return finish(machine, callId, reasonForState(call.state), false);
    return { machine: { ...machine, phase: { ...phase, call, accept: "none" } }, effects: [] };
  }
  if (machine.abandoned.includes(callId)) return rest(machine, call, me);
  return { machine, effects: [] };
}

function acceptFailed(machine: CallMachine, callId: CallId, ambiguous: boolean): StepResult {
  const phase = machine.phase;
  if (phase.kind === "incoming" && phase.call.id === callId) {
    if (phase.serverAccepted) return finish(machine, callId, "answeredElsewhere", false);
    if (ambiguous) return { machine: { ...machine, phase: { ...phase, accept: "failedAmbiguous" } }, effects: [{ kind: "reconcile", callId }] };
    return { machine: { ...machine, phase: { ...phase, accept: "none" } }, effects: [] };
  }
  if (machine.abandoned.includes(callId)) {
    if (ambiguous) return { machine, effects: [{ kind: "reconcile", callId }] };
    return { machine: { ...machine, abandoned: machine.abandoned.filter((id) => id !== callId) }, effects: [] };
  }
  return { machine, effects: [] };
}

/** A ring that ran out locally (no server event arrived) ends as expired, so the screen can be dismissed. */
function tick(machine: CallMachine, nowMs: number): StepResult {
  const phase = machine.phase;
  const expired = (call: Call) => call.state === "ringing" && ringSecondsLeft(call, nowMs) === 0;
  if (phase.kind === "outgoing" && expired(phase.call)) {
    const done = finish(machine, phase.call.id, "expired", false);
    // A last-moment accept may still have happened on the server: reconcile, and end it if it did.
    const abandoned = bounded(machine.abandoned, phase.call.id, MAX_ABANDONED_IDS);
    return { machine: { ...done.machine, abandoned }, effects: [{ kind: "reconcile", callId: phase.call.id }] };
  }
  if (phase.kind === "incoming" && phase.accept !== "inFlight" && expired(phase.call)) {
    const done = finish(machine, phase.call.id, "expired", false);
    return { machine: done.machine, effects: [{ kind: "reconcile", callId: phase.call.id }] };
  }
  return { machine, effects: [] };
}

/** The whole transition function: `(machine, input) -> (machine, effects)`. Pure and deterministic. */
export function step(machine: CallMachine, input: CallInput, me: AccountId, nowMs: number): StepResult {
  switch (input.type) {
    case "server":
      return serverEvent(machine, input.event, me, nowMs);
    case "socketOpened": {
      const call = phaseCall(machine.phase);
      return { machine, effects: call === null ? [] : [{ kind: "reconcile", callId: call.id }] };
    }
    case "startRequested":
      return isBusy(machine.phase) ? { machine, effects: [] } : { machine: { ...machine, phase: { kind: "starting", seq: input.seq }, early: [] }, effects: [] };
    case "startResult":
      return startResult(machine, input.seq, input.call, me);
    case "startFailed": {
      if (machine.phase.kind !== "starting" || machine.phase.seq !== input.seq) return { machine, effects: [] };
      return {
        machine: { ...machine, phase: { kind: "idle" }, early: [] },
        effects: machine.early.map((item) => ({ kind: "reconcile" as const, callId: item.callId })),
      };
    }
    case "acceptRequested":
      return acceptRequested(machine, nowMs);
    case "acceptResult":
      return acceptResult(machine, input.callId, input.call, me);
    case "acceptFailed":
      return acceptFailed(machine, input.callId, input.ambiguous);
    case "rest":
      return rest(machine, input.call, me);
    case "restGone": {
      const call = phaseCall(machine.phase);
      if (call?.id !== input.callId) {
        const abandoned = machine.abandoned.filter((id) => id !== input.callId);
        return { machine: { ...machine, abandoned, terminal: bounded(machine.terminal, input.callId, MAX_TERMINAL_IDS) }, effects: [] };
      }
      return finish(machine, call.id, "ended", machine.phase.kind === "active");
    }
    case "localEnd":
      return leave(machine, me, nowMs, "ended");
    case "blockStarted":
      return blockPeer(machine, input.accountId, me, nowMs);
    case "tick":
      return tick(machine, nowMs);
    case "dismiss":
      return machine.phase.kind === "ended" ? { machine: { ...machine, phase: { kind: "idle" } }, effects: [] } : { machine, effects: [] };
  }
}

export interface SpeakingView {
  me: boolean;
  friend: boolean;
}

export interface SpeakerSample {
  isLocal: boolean;
}

/** Speaking indicators from the active-speaker list reported by the room. */
export function speakingView(activeSpeakers: readonly SpeakerSample[]): SpeakingView {
  return {
    me: activeSpeakers.some((speaker) => speaker.isLocal),
    friend: activeSpeakers.some((speaker) => !speaker.isLocal),
  };
}
