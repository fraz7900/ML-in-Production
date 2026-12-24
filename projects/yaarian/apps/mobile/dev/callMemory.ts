/**
 * T-039 S4.2f: what belongs to the session's calls and not to one mounted screen. It is kept under the session's call
 * runtime, so a screen built anew goes on where the old one was.
 */
import type { CallRuntime } from "../src/calls/callRuntime";
import type { SafetyOutbox } from "../src/viewmodel/safetyOutbox";

/** "failed": the request may still succeed. "missed": the server refused it. "confirmed": the server has it. */
export type BlockState = "none" | "failed" | "missed" | "confirmed";
export type Outbox = Pick<SafetyOutbox, "onSent" | "subscribe" | "getSnapshot" | "dismiss" | "keep">;

export interface CallMemory {
  /** Blocks on their way. */
  blocking: number;
  block: BlockState;
  calledBefore: boolean;
  lost: boolean;
  /** The call that is or was last connected: its clock and the "I hear" tap. */
  connected: { callId: string | null; at: number; heardAt: number | null } | null;
  /** The other phone of this pair, once known; only a Block of that account counts (F-T-039-1543). */
  peer: string | null;
  readonly blocked: Set<string>;
  /** What the safety box holds of the pair's Block is out of date: refused, or the two called again since. */
  stale: boolean;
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

/** An out-of-date entry goes from the box, so that it never says something else than the words do (F-T-039-1521). */
function sweep(memory: CallMemory, outbox: Outbox): void {
  if (!memory.stale && memory.block !== "confirmed") return;
  for (const person of outbox.getSnapshot()) {
    if (person.accountId !== memory.peer || !person.requests.some((request) => request.kind === "block")) continue;
    outbox.dismiss(person.accountId);
    for (const request of person.requests) if (request.kind === "report") outbox.keep(request, person.name); // it stays
  }
}

export function memoryFor(runtime: CallRuntime, outbox: Outbox | null): CallMemory {
  const memory = memories.get(runtime) ?? { blocking: 0, block: "none", calledBefore: false, lost: false, connected: null, peer: null, blocked: new Set<string>(), stale: false, moved: new Set<() => void>() };
  memories.set(runtime, memory);
  // F-T-039-1141: `block.applied` and an answer after its 30 s count too; the session's safety box hears both.
  if (outbox !== null && !hearing.has(memory)) {
    hearing.add(memory);
    outbox.onSent((request) => {
      if (request.kind !== "block") return;
      memory.blocked.add(request.accountId);
      tell(memory);
    });
    outbox.subscribe(() => quietly(() => sweep(memory, outbox)));
  }
  return memory;
}

/** With a new call, what was not known of an earlier Block is past; a confirmed one stays. */
export function callBegan(memory: CallMemory, outbox: Outbox | null): void {
  if (memory.block === "confirmed") return;
  memory.stale ||= memory.block !== "none";
  memory.block = "none";
  if (outbox !== null) sweep(memory, outbox);
}

export function blockSent(memory: CallMemory): void {
  memory.blocking += 1;
  memory.stale = false;
  tell(memory);
}

/** "unknown": no answer that rules a success out, whatever a consent read says meanwhile (F-T-039-1542). */
export function blockAnswered(memory: CallMemory, result: "ok" | "refused" | "unknown"): void {
  memory.blocking -= 1;
  if (result === "ok") memory.block = "confirmed";
  // A refusal of this request says nothing of an earlier one that is still not known.
  else if (memory.block !== "confirmed" && !(result === "refused" && memory.block === "failed")) {
    memory.block = result === "refused" ? "missed" : "failed";
    memory.stale = result === "refused";
  }
  tell(memory);
}
