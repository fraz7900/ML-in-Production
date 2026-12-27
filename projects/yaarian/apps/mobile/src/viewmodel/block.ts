import { ApiError } from "../api/errors";
import { errorText } from "./errorText";

/** Shown wherever a Block request failed (profile, chat, call). The answer may be lost after the block was stored. */
export const BLOCK_FAILED_TEXT = "We don't know if this person is blocked. Please try again.";
export const BLOCKED_TEXT = "Blocked.";
export const BLOCK_CHAT_TEXT = "Your chat disappears for both of you and is erased within 3 days.";
export const BLOCK_REPORT_FIRST_TEXT = "If you want to report a message, do that first.";

/** A 4xx answer refuses the request; after anything else (503, no answer) the block may be stored (D-363, D-449). */
export function blockFailureText(error: unknown): string {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 ? errorText(error.code) : BLOCK_FAILED_TEXT;
}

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
