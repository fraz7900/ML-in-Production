import { CALL_TAP_GUARD_MS } from "../src/ui/useCallArrival";

/** A deterministic simulated clock for tests that pass `now` to `SafetyPanel`. */
export function makeGuardClock() {
  let at = 0;
  return {
    now: () => at,
    pass: (ms = CALL_TAP_GUARD_MS + 10) => {
      at += ms;
    },
  };
}

/** Wait past the report form's double-tap guard (500 ms) on the simulated clock. */
export const waitReportGuard = async (advance: (ms: number) => Promise<void> | void): Promise<void> => {
  await advance(CALL_TAP_GUARD_MS + 10);
};

/** Open Block's confirmation question, wait past its 500 ms guard, and confirm. */
export const confirmBlock = async (
  press: (label: string) => Promise<unknown> | unknown,
  advance: (ms: number) => Promise<void> | void,
): Promise<void> => {
  await press("Block");
  await advance(CALL_TAP_GUARD_MS + 10);
  await press("Block");
};
