import type { AccountId, Call, CallId, ServerEvent } from "@yaarian/shared";

import { ringSecondsLeft } from "./ring";

/**
 * The call state machine (pure). Rules that make it race-safe:
 * - A terminal call id is final: later events or REST replies for it change nothing, and a REST reply can
 *   only move a call FORWARD (ringing -> accepted -> terminal), never back.
 * - While `POST /v1/calls` is in flight (`starting`) the call id is unknown, so early `call.accepted` and
 *   terminal events are buffered and replayed once the response arrives.
 * - An event for an unknown id asks the hook to reconcile with `GET /v1/calls/:id` instead of guessing.
 * - Ending a call (end, block, unmount) is local first: the phase becomes `ended` and media is torn down
 *   immediately; the REST hang-up is only an effect.
 */

export type CallPhase =
  | { kind: "idle" }
  | { kind: "starting"; seq: number }
  | { kind: "outgoing"; call: Call }
  | { kind: "incoming"; call: Call }
  | { kind: "active"; call: Call }
  | { kind: "ended"; callId: CallId; message: string };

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
}

export const INITIAL_MACHINE: CallMachine = { phase: { kind: "idle" }, terminal: [], early: [] };

export type HangupAction = "cancel" | "decline" | "end";

export type Effect =
  | { kind: "reconcile"; callId: CallId }
  | { kind: "teardownMedia" }
  | { kind: "hangup"; callId: CallId; action: HangupAction };

export type CallInput =
  | { type: "server"; event: ServerEvent }
  | { type: "socketOpened" }
  | { type: "startRequested"; seq: number }
  | { type: "startResult"; seq: number; call: Call }
  | { type: "startFailed"; seq: number }
  /** A REST `Call` for an existing call: an action reply or a reconcile `GET`. */
  | { type: "rest"; call: Call }
  /** `GET /v1/calls/:id` answered 404: the call is gone. */
  | { type: "restGone"; callId: CallId }
  | { type: "localEnd" }
  | { type: "dismiss" };

export interface StepResult {
  machine: CallMachine;
  effects: readonly Effect[];
}

const MAX_TERMINAL_IDS = 32;
const MAX_EARLY_EVENTS = 4;

const ENDED_TEXT: Record<Exclude<EarlyType, "call.accepted">, string> = {
  "call.declined": "Call declined",
  "call.expired": "The call wasn't answered in time",
  "call.cancelled": "Call cancelled",
  "call.ended": "Call ended",
};

const TERMINAL_STATE_TEXT: Record<Exclude<Call["state"], "ringing" | "accepted">, string> = {
  declined: ENDED_TEXT["call.declined"],
  expired: ENDED_TEXT["call.expired"],
  cancelled: ENDED_TEXT["call.cancelled"],
  ended: ENDED_TEXT["call.ended"],
};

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

function withTerminal(terminal: readonly CallId[], id: CallId): readonly CallId[] {
  if (terminal.includes(id)) return terminal;
  return [...terminal, id].slice(-MAX_TERMINAL_IDS);
}

function hangupFor(phase: CallPhase): Effect | null {
  const call = phaseCall(phase);
  if (call === null) return null;
  const action: HangupAction = phase.kind === "active" ? "end" : phase.kind === "incoming" ? "decline" : "cancel";
  return { kind: "hangup", callId: call.id, action };
}

/** Moves the machine to a finished call: marks the id terminal and tears media down if it was running. */
function finish(machine: CallMachine, callId: CallId, message: string, wasActive: boolean): StepResult {
  return {
    machine: { ...machine, phase: { kind: "ended", callId, message }, terminal: withTerminal(machine.terminal, callId) },
    effects: wasActive ? [{ kind: "teardownMedia" }] : [],
  };
}

function phaseFor(call: Call, me: AccountId): CallPhase {
  if (call.state === "accepted") return { kind: "active", call };
  return call.caller === me ? { kind: "outgoing", call } : { kind: "incoming", call };
}

/** Applies a call object for the call the machine is currently on (forward only). */
function applyCurrent(machine: CallMachine, call: Call, me: AccountId): StepResult {
  const current = phaseCall(machine.phase);
  if (current === null || current.id !== call.id || machine.terminal.includes(call.id)) return { machine, effects: [] };
  if (rank(call.state) < rank(current.state)) return { machine, effects: [] };
  if (call.state === "ringing" || call.state === "accepted") {
    return { machine: { ...machine, phase: phaseFor(call, me) }, effects: [] };
  }
  return finish(machine, call.id, TERMINAL_STATE_TEXT[call.state], machine.phase.kind === "active");
}

function applyEarly(machine: CallMachine, early: EarlyEvent, me: AccountId): StepResult {
  const current = phaseCall(machine.phase);
  if (current === null || current.id !== early.callId || machine.terminal.includes(early.callId)) {
    return { machine, effects: [] };
  }
  if (early.type === "call.accepted") {
    if (rank(current.state) >= 1) return { machine, effects: [] };
    return { machine: { ...machine, phase: phaseFor({ ...current, state: "accepted" }, me) }, effects: [] };
  }
  return finish(machine, early.callId, ENDED_TEXT[early.type], machine.phase.kind === "active");
}

function bufferEarly(early: readonly EarlyEvent[], next: EarlyEvent): readonly EarlyEvent[] {
  const existing = early.find((item) => item.callId === next.callId);
  if (existing !== undefined && eventRank(existing.type) >= eventRank(next.type)) return early;
  return [...early.filter((item) => item.callId !== next.callId), next].slice(-MAX_EARLY_EVENTS);
}

const EARLY_TYPES: readonly string[] = ["call.accepted", "call.declined", "call.expired", "call.cancelled", "call.ended"];

function serverEvent(machine: CallMachine, event: ServerEvent, me: AccountId, nowMs: number): StepResult {
  if (event.type === "call.ringing") {
    const { call } = event;
    if (isBusy(machine.phase) || machine.terminal.includes(call.id) || ringSecondsLeft(call, nowMs) === 0) {
      return { machine, effects: [] };
    }
    return { machine: { ...machine, phase: phaseFor(call, me) }, effects: [] };
  }
  if (!EARLY_TYPES.includes(event.type)) return { machine, effects: [] };
  const typed = event as Extract<ServerEvent, { type: EarlyType }>;
  const early: EarlyEvent = { callId: typed.callId, type: typed.type };
  if (machine.terminal.includes(early.callId)) return { machine, effects: [] };
  if (phaseCall(machine.phase)?.id === early.callId) return applyEarly(machine, early, me);
  if (machine.phase.kind === "starting") {
    return { machine: { ...machine, early: bufferEarly(machine.early, early) }, effects: [] };
  }
  return { machine, effects: [{ kind: "reconcile", callId: early.callId }] };
}

function terminalText(state: Call["state"]): string {
  return state === "ringing" || state === "accepted" ? ENDED_TEXT["call.ended"] : TERMINAL_STATE_TEXT[state];
}

function startResult(machine: CallMachine, seq: number, call: Call, me: AccountId): StepResult {
  if (machine.phase.kind !== "starting" || machine.phase.seq !== seq) {
    // The user left (or restarted) while the request was in flight: do not leave an unowned ring behind.
    const finished = rank(call.state) === 2 || machine.terminal.includes(call.id);
    return { machine, effects: finished ? [] : [{ kind: "hangup", callId: call.id, action: "cancel" }] };
  }
  const buffered = machine.early;
  const base: CallMachine = { ...machine, phase: { kind: "idle" }, early: [] };
  let result: StepResult;
  if (machine.terminal.includes(call.id)) result = { machine: base, effects: [] };
  else if (rank(call.state) === 2) result = finish(base, call.id, terminalText(call.state), false);
  else result = { machine: { ...base, phase: phaseFor(call, me) }, effects: [] };
  const effects: Effect[] = [...result.effects];
  for (const item of buffered) {
    if (item.callId !== call.id) {
      effects.push({ kind: "reconcile", callId: item.callId });
      continue;
    }
    const replay = applyEarly(result.machine, item, me);
    result = { machine: replay.machine, effects: [] };
    effects.push(...replay.effects);
  }
  return { machine: result.machine, effects };
}

function localEnd(machine: CallMachine): StepResult {
  const call = phaseCall(machine.phase);
  if (call === null) {
    // `starting` has no id yet: go idle; a late start result is then cancelled by `startResult`.
    return machine.phase.kind === "starting"
      ? { machine: { ...machine, phase: { kind: "idle" }, early: [] }, effects: [] }
      : { machine, effects: [] };
  }
  const hangup = hangupFor(machine.phase);
  const done = finish(machine, call.id, ENDED_TEXT["call.ended"], true);
  return { machine: done.machine, effects: [{ kind: "teardownMedia" }, ...(hangup === null ? [] : [hangup])] };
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
    case "rest":
      return applyCurrent(machine, input.call, me);
    case "restGone": {
      const call = phaseCall(machine.phase);
      if (call?.id !== input.callId) return { machine: { ...machine, terminal: withTerminal(machine.terminal, input.callId) }, effects: [] };
      return finish(machine, call.id, ENDED_TEXT["call.ended"], machine.phase.kind === "active");
    }
    case "localEnd":
      return localEnd(machine);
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
