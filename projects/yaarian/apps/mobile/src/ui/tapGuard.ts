import { useRef } from "react";

/**
 * The clock of the double-tap guards: time since the app started, which no correction of the phone's time moves. It may
 * stand still while the phone sleeps; a guard that was running then ends at most its own length after the wake.
 */
export const elapsed = (): number => performance.now();

/** Asked at a tap: may it count? Touch start/end/cancel judge by the first finger down (survives slide-off/back). */
export type TapGuard = (() => boolean) & {
  pressIn: () => void;
  pressOut: () => void;
  touchStart?: () => void;
  touchEnd?: (event?: { nativeEvent?: { touches?: readonly unknown[] } }) => void;
  touchCancel?: () => void;
};

/**
 * For one set of buttons that came at `since`: a tap counts when `length` has passed since then, and it is judged by when
 * its touch began (F-T-052-262). Without a touch, as from a screen reader, by now.
 * Uses touchStart/touchEnd/touchCancel (which RN Pressable passes through without clobbering) so sliding off and back
 * never resets the timestamp (F-T-052-406/421) and cancelled touches leave nothing behind (411).
 */
export function useTapGuard(now: () => number, since: { readonly current: number }, length: number): TapGuard {
  const active = useRef<{ readonly at: number; count: number } | null>(null);
  const ended = useRef<{ readonly at: number } | null>(null);
  const began = useRef<{ readonly at: number } | null>(null);
  const allows = () => {
    const at = active.current?.at ?? ended.current?.at ?? began.current?.at ?? now();
    active.current = null;
    ended.current = null;
    began.current = null;
    return at - since.current >= length;
  };
  return Object.assign(allows, {
    touchStart: () => {
      if (active.current === null) active.current = { at: now(), count: 1 };
      else active.current = { at: active.current.at, count: active.current.count + 1 };
      ended.current = null;
    },
    touchEnd: (event?: { nativeEvent?: { touches?: readonly unknown[] } }) => {
      const remaining = event?.nativeEvent?.touches?.length;
      if (active.current === null) {
        began.current = null;
        return;
      }
      if (remaining !== undefined && remaining > 0) {
        active.current = { at: active.current.at, count: remaining };
        return;
      }
      const mine = { at: active.current.at };
      ended.current = mine;
      active.current = null;
      began.current = null;
      // Drop ended one turn later so a touch without a tap never blocks a screen reader (F-T-052-411).
      setTimeout(() => {
        if (ended.current === mine) ended.current = null;
      }, 0);
    },
    touchCancel: () => {
      active.current = null;
      ended.current = null;
      began.current = null;
    },
    pressIn: () => {
      // While a raw touch is active, slide-off + pressIn must not reset the start time (F-T-052-406/421).
      if (active.current === null) began.current = { at: now() };
    },
    pressOut: () => {
      // Slide-off triggers pressOut while the finger is still down; keep active touch intact.
      if (active.current !== null) return;
      const mine = began.current;
      setTimeout(() => {
        if (began.current === mine) began.current = null;
      }, 0);
    },
  });
}
