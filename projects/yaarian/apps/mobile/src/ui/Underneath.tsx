import { createContext, useCallback, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { Keyboard, StyleSheet, View } from "react-native";

import type { CallController } from "../calls/CallController";
import type { PracticeSession } from "../practice/meeting";
import { overlayShown } from "../viewmodel/callUi";
import { practiceFull } from "../viewmodel/practiceWait";

/** Whether a full screen lies over this part of the app, asked at the moment something would be said aloud. */
export const CoveredContext = createContext<() => boolean>(() => false);

const noop = (): void => undefined;
const never = () => noop;

export interface UnderneathProps {
  calls: Pick<CallController, "snapshot" | "subscribe"> | null;
  practice?: PracticeSession | null;
  /** The card's report and block panel is open: a full screen like a practice one. */
  panel?: boolean;
  children: ReactNode;
}

/**
 * What a call's screen or a practice screen can lie over. While one does, the screen reader hears and finds nothing here
 * (F-T-033-721). Under a practice screen it is not drawn either, but stays mounted, and an open keyboard closes.
 */
export function Underneath({ calls, practice = null, panel = false, children }: UnderneathProps) {
  // One function for as long as this is there, reading what holds now: a late answer asks the one that it was given
  // when it was drawn, and a cover may have come since (F-T-051-236).
  const now = useRef({ calls, practice, panel });
  now.current = { calls, practice, panel };
  const covered = useCallback(() => {
    const at = now.current;
    return (at.calls !== null && overlayShown(at.calls.snapshot())) || at.panel || practiceFull(at.practice);
  }, []);
  const subscribe = useCallback((listener: () => void) => calls?.subscribe(listener) ?? noop, [calls]);
  const under = useSyncExternalStore(subscribe, covered);
  const full = () => practiceFull(practice);
  const asked = useSyncExternalStore(practice?.subscribe ?? never, full);
  const answering = useSyncExternalStore(practice?.answer.subscribe ?? never, full);
  const gone = panel || asked || answering;
  useEffect(() => {
    if (gone) Keyboard.dismiss();
  }, [gone]); // for a call's screen the call layer closes it, over whatever it comes (F-T-053-96)
  const hidden = under || gone;
  // A new function when that changes, so that what waits beneath to be seen is drawn again (F-T-052-289).
  const told = useMemo(() => () => covered(), [covered, hidden]);
  return (
    <CoveredContext.Provider value={told}>
      <View style={gone ? styles.gone : styles.all} accessibilityElementsHidden={hidden} importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}>
        {children}
      </View>
    </CoveredContext.Provider>
  );
}

const styles = StyleSheet.create({ all: { flex: 1 }, gone: { display: "none" } });
