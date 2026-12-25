/**
 * The practice screens over the app (T-041 S7 P7b). On top lies the call's screen (`CallLayer`, drawn after this), then
 * "Connecting", the card, the asker's waiting or ending, and the app. A full screen here is no overlay: `Underneath` is
 * not drawn while it is up, so it takes that place and the box for failed blocks stays below it.
 */
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { BackHandler, StyleSheet, View } from "react-native";

import type { CallController } from "../calls/CallController";
import type { PracticeSession } from "../practice/meeting";
import { overlayShown } from "../viewmodel/callUi";
import { runWaitAction, waitModel } from "../viewmodel/practiceWait";
import { PracticeCard } from "./PracticeCard";
import { PracticeWait } from "./PracticeWait";
import { useSpoken } from "./useSpoken";

export interface PracticeLayerProps {
  /** Null while practice calls are switched off: then nothing is drawn. */
  practice: PracticeSession | null;
  calls: Pick<CallController, "snapshot" | "subscribe"> | null;
}

const noop = (): void => undefined;
const never = () => noop;

export function PracticeLayer({ practice, calls }: PracticeLayerProps) {
  const ask = useSyncExternalStore(practice?.subscribe ?? never, () => practice?.snapshot() ?? null);
  const connecting = useSyncExternalStore(practice?.answer.subscribe ?? never, () => practice?.answer.snapshot().connecting ?? false);
  const subscribeCalls = useCallback((listener: () => void) => calls?.subscribe(listener) ?? noop, [calls]);
  const underCall = useSyncExternalStore(subscribeCalls, () => calls !== null && overlayShown(calls.snapshot()));
  const model = ask === null ? null : waitModel(ask);

  // Android's back button is "Cancel" or "Close" of the screen on top, never a silent way out. Under a call: not ours.
  // What is drawn decides: an ending's "Close" must not cancel a join that began since.
  const wait = model === null ? "none" : model.actions.some((action) => action.key === "close") ? "ending" : "wait";
  const top = underCall || practice === null ? "none" : connecting ? "connecting" : wait;
  useEffect(() => {
    if (practice === null || top === "none") return undefined;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (top === "connecting") practice.answer.cancel();
      else if (top === "ending") practice.dismiss(); // "Close", never "Cancel it"
      else practice.cancel();
      return true;
    });
    return () => back.remove();
  }, [practice, top]);

  if (practice === null) return null;
  return (
    <View
      pointerEvents="box-none"
      style={model !== null || connecting ? styles.full : styles.over}
      accessibilityElementsHidden={underCall}
      importantForAccessibility={underCall ? "no-hide-descendants" : "auto"}
    >
      {model === null ? null : (
        <PracticeWait key="wait" model={model} covered={underCall || connecting} onAction={(key) => runWaitAction(practice, key)} />
      )}
      {/* The card and "Connecting". "Report or block" gets its panel with P10. */}
      <PracticeCard key="card" door={practice.answer} onReport={noop} useSpoken={useSpoken} />
    </View>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1 },
  over: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
});
