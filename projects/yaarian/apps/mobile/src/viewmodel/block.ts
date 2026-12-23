/** Shown wherever a Block request failed (profile, chat, call). The answer may be lost after the block was stored. */
export const BLOCK_FAILED_TEXT = "We don't know if this person is blocked. Please try again.";

export interface BlockSteps {
  /** Runs first, synchronously, before any request (on a call: stops the microphone and ends the call). */
  onBlockStart?: () => void;
  block: () => Promise<void>;
  onBlocked: () => void;
}

/**
 * Block in the one safe order: `onBlockStart` always runs first and whatever the request does, so a failed
 * block can never leave a call (and its microphone) running; `onBlocked` runs only after the server accepted.
 */
export async function runBlock({ onBlockStart, block, onBlocked }: BlockSteps): Promise<void> {
  onBlockStart?.();
  await block();
  onBlocked();
}
