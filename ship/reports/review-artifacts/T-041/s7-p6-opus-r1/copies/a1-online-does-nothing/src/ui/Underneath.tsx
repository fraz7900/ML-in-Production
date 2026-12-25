import { createContext, useCallback, useSyncExternalStore, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import type { CallController } from "../calls/CallController";
import { overlayShown } from "../viewmodel/callUi";

/** Whether the call's screen lies over this part of the app, asked at the moment something would be said aloud. */
export const CoveredContext = createContext<() => boolean>(() => false);

const noop = (): void => undefined;

/** What the call's screen can lie over. While it does, the screen reader hears and finds nothing here (F-T-033-721). */
export function Underneath({ calls, children }: { calls: Pick<CallController, "snapshot" | "subscribe"> | null; children: ReactNode }) {
  const covered = () => calls !== null && overlayShown(calls.snapshot());
  const subscribe = useCallback((listener: () => void) => calls?.subscribe(listener) ?? noop, [calls]);
  const under = useSyncExternalStore(subscribe, covered);
  return (
    <CoveredContext.Provider value={covered}>
      <View style={styles.all} accessibilityElementsHidden={under} importantForAccessibility={under ? "no-hide-descendants" : "auto"}>
        {children}
      </View>
    </CoveredContext.Provider>
  );
}

const styles = StyleSheet.create({ all: { flex: 1 } });
