/**
 * T-039 S4.2f: what belongs to the session's calls and not to one mounted screen. It is kept under the session's call
 * runtime, so a screen built anew goes on where the old one was.
 */
import type { CallRuntime } from "../src/calls/callRuntime";
import type { SafetyOutbox } from "../src/viewmodel/safetyOutbox";

/** "failed": no confirmation yet. "missed": a newer answer says both may still call. "confirmed": the server has it. */
export type BlockState = "none" | "failed" | "missed" | "confirmed";

export interface CallMemory {
  /** Blocks on their way. */
  blocking: number;
  block: BlockState;
  calledBefore: boolean;
  lost: boolean;
  /** The call that is or was last connected: its clock and the "I hear" tap. */
  connected: { callId: string | null; at: number; heardAt: number | null } | null;
  /** The panels on screen, told when a Block moves. */
  readonly moved: Set<() => void>;
}

/** The test screen watches the call and never stands in its way: what fails in the watching goes no further. */
export function quietly(run: () => void): void {
  try {
    run();
  } catch {
    // no line, no log: the person's tap and the app's controller go on
  }
}

const tell = (memory: CallMemory) => memory.moved.forEach(quietly);
const memories = new WeakMap<CallRuntime, CallMemory>();
const hearing = new WeakSet<CallMemory>();

export function memoryFor(runtime: CallRuntime, outbox: Pick<SafetyOutbox, "onSent"> | null): CallMemory {
  const memory = memories.get(runtime) ?? { blocking: 0, block: "none", calledBefore: false, lost: false, connected: null, moved: new Set<() => void>() };
  memories.set(runtime, memory);
  // F-T-039-1141: `block.applied` and an answer after its 30 s count too; the session's safety box hears both.
  if (outbox !== null && !hearing.has(memory)) {
    hearing.add(memory);
    outbox.onSent((request) => {
      if (request.kind !== "block") return;
      memory.block = "confirmed";
      tell(memory);
    });
  }
  return memory;
}

export function blockSent(memory: CallMemory): void {
  memory.blocking += 1;
  tell(memory);
}

export function blockAnswered(memory: CallMemory, ok: boolean): void {
  memory.blocking -= 1;
  if (ok) memory.block = "confirmed";
  else if (memory.block !== "confirmed") memory.block = "failed";
  tell(memory);
}

/** An answer of the server that began after the last failed Block. */
export function consentAnswered(memory: CallMemory, mutual: boolean): void {
  if (!mutual && memory.block !== "none") memory.block = "confirmed";
  if (mutual && memory.block === "failed" && memory.blocking === 0) memory.block = "missed";
}
