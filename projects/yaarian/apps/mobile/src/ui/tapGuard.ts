import { useRef } from "react";

/**
 * The clock of the double-tap guards: time since the app started, which no correction of the phone's time moves. It may
 * stand still while the phone sleeps; a guard that was running then ends at most its own length after the wake.
 */
export const elapsed = (): number => performance.now();

/** Asked at a tap: may it count? `pressIn` is told when a finger comes down. */
export type TapGuard = (() => boolean) & { pressIn: () => void };

/**
 * For one set of buttons that came at `since`: a tap counts when `length` has passed since then, and it is judged by when
 * its touch began (F-T-052-262). Without a touch, as from a screen reader, by now.
 */
export function useTapGuard(now: () => number, since: { readonly current: number }, length: number): TapGuard {
  const began = useRef<number | null>(null);
  const allows = () => {
    const at = began.current ?? now();
    began.current = null;
    return at - since.current >= length;
  };
  return Object.assign(allows, {
    pressIn: () => {
      began.current = now();
    },
  });
}
