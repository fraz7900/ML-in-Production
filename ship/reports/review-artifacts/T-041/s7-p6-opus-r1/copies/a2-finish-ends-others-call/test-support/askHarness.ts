/** Feeds the asker's machine a list of inputs. Shared by the tests of its slices (T-041 S7 P3). */
import type { TalkRequest } from "@yaarian/shared";

import { ASK_IDLE, next, type AskEffect, type AskInput, type AskState, type AskTimer, type CallSlotState } from "../src/practice/askMachine";
import type { PracticeFailure } from "../src/practice/practiceApi";
import { FRIEND, INSTALL_ID, ME } from "./fixtures";

export const ID = `treq_${"T".repeat(22)}`;
export const CALL = `call_${"C".repeat(22)}`;
export const KEY2 = "22222222-2222-4222-8222-222222222222";
export const T0 = Date.parse("2026-12-16T12:00:00.000Z");
export const req = (over: Partial<TalkRequest> = {}): TalkRequest => ({
  id: ID, kind: "practice", requester: ME, recipient: FRIEND, language: "ur", promptId: "practice_short",
  status: "pending", createdAt: "2026-12-16T12:00:00.000Z", expiresAt: "2026-12-16T12:01:00.000Z", ...over,
});
export const yes = req({ status: "accepted", callId: CALL });
export const closed = req({ status: "closed" });

export type Given = AskInput extends infer I ? (I extends AskInput ? Omit<I, "now" | "asked"> & { at?: number; asked?: number } : never) : never;

/**
 * `at` is seconds after the start and stays until the next one of the same call. An answer to a read that names no
 * `asked` answers the last question.
 */
export function run(inputs: readonly Given[], from: AskState = ASK_IDLE(ME)) {
  let at = 0;
  return inputs.reduce<{ state: AskState; effects: AskEffect[]; all: AskEffect[] }>(
    (before, { at: when, ...input }) => {
      at = when ?? at;
      const step = next(before.state, { asked: before.state.asked, ...input, now: T0 + at * 1000 } as AskInput);
      return { state: step.state, effects: [...step.effects], all: [...before.all, ...step.effects] };
    },
    { state: from, effects: [], all: [] },
  );
}

const when = (at: number | undefined) => (at === undefined ? {} : { at });

export const ask: Given = { type: "ask", to: FRIEND, name: "chai_lover", language: "ur", promptId: "practice_short", key: INSTALL_ID, at: 0 };
export const replied = (request: TalkRequest): Given => ({ type: "reply", of: "create", request });
export const read = (request: TalkRequest): Given => ({ type: "reply", of: "read", request });
export const slot = (value: CallSlotState): Given => ({ type: "callSlot", slot: value });
export const event =(request: TalkRequest): Given => ({ type: "event", request });
export const failedCreate = (kind: Exclude<PracticeFailure["kind"], "refused">, at?: number): Given => ({
  type: "failed", of: "create", failure: { kind }, ...when(at),
});
export const failed = (op: "create" | "read" | "list" | "cancel", kind: Exclude<PracticeFailure["kind"], "refused">, requestId = ID): Given => ({
  type: "failed", of: op, failure: { kind }, ...(op === "read" || op === "cancel" ? { requestId } : {}),
}) as Given;
export const listed =(...requests: TalkRequest[]): Given => ({ type: "list", requests });
export const timer = (name: AskTimer, at?: number): Given => ({ type: "timer", timer: name, ...when(at) });
export const of = <T extends AskEffect["type"]>(effects: AskEffect[], type: T) =>
  effects.filter((e): e is Extract<AskEffect, { type: T }> => e.type === type);
export const delays = (effects: AskEffect[], name: AskTimer) =>
  of(effects, "setTimer").filter((e) => e.timer === name).map((e) => e.delayMs / 1000);
