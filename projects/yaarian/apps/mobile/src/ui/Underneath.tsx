import { createContext, useCallback, useEffect, useSyncExternalStore, type ReactNode } from "react";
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
 * (F-T-033-721), and an open keyboard closes. Under a practice screen it is not drawn either, but stays mounted.
 */
export function Underneath({ calls, practice = null, panel = false, children }: UnderneathProps) {
  const covered = () => (calls !== null && overlayShown(calls.snapshot())) || panel || practiceFull(practice);
  const subscribe = useCallback((listener: () => void) => calls?.subscribe(listener) ?? noop, [calls]);
  const under = useSyncExternalStore(subscribe, covered);
  const full = () => practiceFull(practice);
  const asked = useSyncExternalStore(practice?.subscribe ?? never, full);
  const answering = useSyncExternalStore(practice?.answer.subscribe ?? never, full);
  const gone = panel || asked || answering;
  const hidden = under || gone;
  // Also when a call's screen comes: its own form must not open under a keyboard that it never heard of (F-T-053-45).
  useEffect(() => {
    if (hidden) Keyboard.dismiss();
  }, [hidden]);
  return (
    <CoveredContext.Provider value={covered}>
      <View style={gone ? styles.gone : styles.all} accessibilityElementsHidden={hidden} importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}>
        {children}
      </View>
    </CoveredContext.Provider>
  );
}

const styles = StyleSheet.create({ all: { flex: 1 }, gone: { display: "none" } });
