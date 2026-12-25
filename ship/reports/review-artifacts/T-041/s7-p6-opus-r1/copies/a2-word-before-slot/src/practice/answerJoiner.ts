/**
 * The join of the call that was accepted (T-041 S7 P6a2): one `joinPractice` for each `join` of the machine, which keeps
 * the pauses and the 10 s itself. It also says what `callSlot` means for this side: other calls only.
 */
import type { AccountId } from "@yaarian/shared";

import type { CallController } from "../calls/CallController";
import type { CallSnapshot } from "../calls/callTypes";
import type { BusEvent } from "../events/bus";
import type { CallSlotState } from "./answerMachine";
import type { AnswerJoiner } from "./AnswerRuntime";
import { otherCallSlot } from "./runtimeParts";

export interface AnswerJoinerDeps {
  calls: Pick<CallController, "joinPractice" | "takeBackPractice" | "refresh" | "snapshot">;
  bus: { subscribe(listener: (event: BusEvent) => void): () => void };
  selfId: AccountId;
  /** The name to show for the asker, null if none was read. */
  peerName: (requestId: string) => string | null;
  report: (slot: CallSlotState) => void;
}

export interface Joiner extends AnswerJoiner {
  /** Every change of the call slot comes in here. */
  observe(snapshot: CallSnapshot): void;
}

interface Attempt {
  requestId: string;
  callId: string;
  /** The controller has the join and has said no word yet. */
  held: boolean;
  said: boolean;
}

export function createAnswerJoiner(deps: AnswerJoinerDeps): Joiner {
  let current: Attempt | null = null;
  /** Calls the server has ended: one that is still waiting for the phone is not joined any more. */
  const ended = new Set<string>();

  const observe = (snapshot: CallSnapshot): void =>
    deps.report(otherCallSlot(snapshot, current !== null && !current.said ? current.callId : null));

  const unsubscribe = deps.bus.subscribe((event) => {
    if (event.type === "call.ended") ended.add(event.callId);
  });

  return {
    observe,
    // What holds the phone may be over without this phone having heard it.
    busy: () => deps.calls.refresh(),
    join: ({ requestId, from }, call, port) => {
      const attempt: Attempt = { requestId, callId: call.id, held: false, said: false };
      current = attempt;
      /** The slot is told first: what was this call a moment ago counts as a call from now on. */
      const say = (word: () => void): void => {
        attempt.said = true;
        attempt.held = false;
        word();
        observe(deps.calls.snapshot());
      };
      const taken = deps.calls.joinPractice({
        call: ended.has(call.id) ? { ...call, state: "ended" } : call,
        request: { id: requestId, requester: from, recipient: deps.selfId },
        peerName: deps.peerName(requestId),
        onConnected: () => say(port.joined),
        onOver: (silent) => say(() => port.over(silent)),
      });
      if (taken) {
        if (attempt.said) return; // a word came before the return
        attempt.held = true;
        port.held();
        return;
      }
      // Another call holds the phone. A ring is never declined for this.
      port.refused();
      observe(deps.calls.snapshot());
    },
    stop: (callId) => {
      const attempt = current;
      if (attempt === null || !attempt.held || attempt.callId !== callId) return null;
      attempt.held = false;
      return deps.calls.takeBackPractice(callId);
    },
    close: () => {
      current = null;
      unsubscribe();
    },
  };
}
