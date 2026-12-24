import type { TalkRequest } from "@yaarian/shared";

import type { PracticeCallView } from "../calls/callApi";
import type { PracticeFailure } from "./practiceApi";

/**
 * Cleaning up after a yes that is walked away from or given up (rule 4). Each request is kept apart from the card in
 * front. Nothing of it is shown. A call is ended only if this session accepted it.
 */

const PAUSES_MS = [1_000, 2_000] as const;

/** `await`: the accept is still on its way. */
export type LeaveStepName = "await" | "decline" | "readRequest" | "readCall" | "end";

export interface Leaving {
  step: LeaveStepName;
  /** Sends of this step: three at most. */
  tries: number;
  busy: boolean;
  callId: string | null;
}

export type Leavings = Readonly<Record<string, Leaving>>;

export type LeaveInput =
  | { type: "accepted" | "callRead"; requestId: string; view: PracticeCallView }
  | { type: "failed"; of: "accept" | "decline" | "read" | "readAfter" | "readCall" | "end"; requestId: string; failure: PracticeFailure }
  /** `read` answers the front's `readOne`, `readAfter` the clean-up's own: one is never taken for the other. */
  | { type: "read" | "readAfter"; request: TalkRequest }
  | { type: "declined" | "ended"; requestId: string }
  | { type: "timer"; timer: "limit" | "retry" | "slot" | "leave"; requestId: string }
  | { type: "online" };

export type LeaveEffect =
  | { type: "decline" | "readOne" | "readAfter"; requestId: string }
  | { type: "readCall" | "end"; requestId: string; callId: string }
  | { type: "setTimer"; timer: "leave"; requestId: string; delayMs: number };

export interface LeaveResult {
  leaving: Leavings;
  effects: readonly LeaveEffect[];
}

const keep = (leaving: Leavings, ...effects: LeaveEffect[]): LeaveResult => ({ leaving, effects });
const done = (leaving: Leavings, id: string): LeaveResult =>
  keep(Object.fromEntries(Object.entries(leaving).filter(([key]) => key !== id)));

function effectOf(id: string, { step, callId }: Leaving): LeaveEffect {
  if (step === "readCall" || step === "end") return { type: step, requestId: id, callId: callId! };
  return { type: step === "decline" ? "decline" : "readAfter", requestId: id };
}

function send(leaving: Leavings, id: string): LeaveResult {
  const entry = { ...leaving[id]!, tries: leaving[id]!.tries + 1, busy: true };
  return keep({ ...leaving, [id]: entry }, effectOf(id, entry));
}

/** Goes to a step and sends it at once; `await` only waits. */
export function leave(leaving: Leavings, id: string, step: LeaveStepName, callId: string | null = null): LeaveResult {
  const next = { ...leaving, [id]: { step, tries: 0, busy: step === "await", callId } };
  return step === "await" ? keep(next) : send(next, id);
}

/** Three tries, then it is given up: the server runs out the request, or ends the call that was never joined. */
function failed(leaving: Leavings, id: string, failure: PracticeFailure): LeaveResult {
  const { step, tries } = leaving[id]!;
  const reading = step === "readRequest" || step === "readCall";
  const again = ["no_answer", "server", "rate_limited", ...(reading ? ["unreadable"] : [])].includes(failure.kind);
  const pause = PAUSES_MS[tries - 1];
  if (!again || pause === undefined) return done(leaving, id);
  return keep({ ...leaving, [id]: { ...leaving[id]!, busy: false } }, { type: "setTimer", timer: "leave", requestId: id, delayMs: pause });
}

/** The reply to the yes that was waited for. A clear refusal means that no call is mine. */
function acceptFailed(leaving: Leavings, id: string, { kind }: PracticeFailure): LeaveResult {
  return kind === "conflict" || kind === "refused" || kind === "not_found" ? done(leaving, id) : leave(leaving, id, "decline");
}

export function leaveNext(leaving: Leavings, input: LeaveInput): LeaveResult {
  if (input.type === "online") {
    return Object.keys(leaving).reduce<LeaveResult>((all, id) => {
      if (all.leaving[id]!.busy) return all;
      const one = send(all.leaving, id);
      return keep(one.leaving, ...all.effects, ...one.effects);
    }, keep(leaving));
  }
  if (input.type === "read") return keep(leaving);
  const id = "request" in input ? input.request.id : input.requestId;
  const entry = leaving[id];
  if (entry === undefined) return keep(leaving);
  const { step } = entry;
  switch (input.type) {
    case "accepted":
      // Also a late one, after the limit: this session has the call then.
      if (input.view.acceptedByThisSession === true) return step === "end" ? keep(leaving) : leave(leaving, id, "end", input.view.call.id);
      return step === "await" ? done(leaving, id) : keep(leaving);
    case "failed": {
      const { of, failure } = input;
      if (of === "accept") return step === "await" ? acceptFailed(leaving, id, failure) : keep(leaving);
      if (of !== (step === "readRequest" ? "readAfter" : step) && !(of === "read" && step === "readRequest")) return keep(leaving);
      // 409 to the decline: it ended another way. Was it by my own yes?
      return of === "decline" && failure.kind === "conflict" ? leave(leaving, id, "readRequest") : failed(leaving, id, failure);
    }
    case "declined":
      return step === "decline" ? done(leaving, id) : keep(leaving);
    case "readAfter": {
      if (step !== "readRequest") return keep(leaving);
      const { callId } = input.request;
      return callId === undefined ? done(leaving, id) : leave(leaving, id, "readCall", callId);
    }
    case "callRead": {
      if (step !== "readCall") return keep(leaving);
      const mine = input.view.acceptedByThisSession === true && input.view.call.state === "accepted";
      return mine ? leave(leaving, id, "end", entry.callId) : done(leaving, id);
    }
    case "ended":
      return step === "end" ? done(leaving, id) : keep(leaving);
    case "timer":
      if (input.timer === "limit") return step === "await" ? leave(leaving, id, "decline") : keep(leaving);
      return input.timer === "leave" && !entry.busy ? send(leaving, id) : keep(leaving);
  }
}
