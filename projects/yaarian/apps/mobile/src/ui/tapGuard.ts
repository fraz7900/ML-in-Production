import { useRef } from "react";

/**
 * The clock of the double-tap guards: time since the app started, which no correction of the phone's time moves. It may
 * stand still while the phone sleeps; a guard that was running then ends at most its own length after the wake.
 */
export const elapsed = (): number => performance.now();

/** Asked at a tap: may it count? `pressIn` is told when a finger comes down, `pressOut` when its touch ends. */
export type TapGuard = (() => boolean) & { pressIn: () => void; pressOut: () => void };

/**
 * For one set of buttons that came at `since`: a tap counts when `length` has passed since then, and it is judged by when
 * its touch began (F-T-052-262). Without a touch, as from a screen reader, by now.
 */
export function useTapGuard(now: () => number, since: { readonly current: number }, length: number): TapGuard {
  const began = useRef<{ readonly at: number } | null>(null);
  const allows = () => {
    const at = began.current?.at ?? now();
    began.current = null;
    return at - since.current >= length;
  };
  return Object.assign(allows, {
    pressIn: () => {
      began.current = { at: now() };
    },
    // A touch that was dragged away leaves nothing behind. React Native ends a touch BEFORE it tells the tap, so the
    // start is dropped one turn later, and only if it is still this touch's.
    pressOut: () => {
      const mine = began.current;
      setTimeout(() => {
        if (began.current === mine) began.current = null;
      }, 0);
    },
  });
}
