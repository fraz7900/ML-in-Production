/**
 * The practice screens over the app (T-041 S7 P7b). On top lies the call's screen (`CallLayer`, drawn after this), then
 * "Connecting", the card, the asker's waiting or ending, and the app. A full screen here is no overlay: `Underneath` is
 * not drawn while it is up, so it takes that place and the box for failed blocks stays below it.
 */
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { BackHandler, StyleSheet, View } from "react-native";

import type { CallController } from "../calls/CallController";
import type { PracticeSession } from "../practice/meeting";
import { overlayShown } from "../viewmodel/callUi";
import { runWaitAction, waitModel } from "../viewmodel/practiceWait";
import { cardPlace } from "../viewmodel/safetyOutbox";
import { PracticeCard } from "./PracticeCard";
import { PracticeReport, type PracticeReporting } from "./PracticeReport";
import { PracticeWait } from "./PracticeWait";
import { usePracticeSpoken } from "./usePracticeSpoken";

export interface PracticeLayerProps {
  /** Null while practice calls are switched off: then nothing is drawn. */
  practice: PracticeSession | null;
  calls: Pick<CallController, "snapshot" | "subscribe"> | null;
  /** Report and block from the card; without it the card's link does nothing. */
  reporting?: PracticeReporting | null;
  /** A question or a notice of the whole app lies over this layer: it is treated as under a call's screen, and takes no tap. */
  silenced?: boolean;
}

const noop = (): void => undefined;
const never = () => noop;

export function PracticeLayer({ practice, calls, reporting = null, silenced = false }: PracticeLayerProps) {
  const ask = useSyncExternalStore(practice?.subscribe ?? never, () => practice?.snapshot() ?? null);
  const connecting = useSyncExternalStore(practice?.answer.subscribe ?? never, () => practice?.answer.snapshot().connecting ?? false);
  const subscribeCalls = useCallback((listener: () => void) => calls?.subscribe(listener) ?? noop, [calls]);
  const called = useSyncExternalStore(subscribeCalls, () => calls !== null && overlayShown(calls.snapshot()));
  const underCall = silenced || called;
  // The report panel asks this after an answer has come, from a closure that may be older than the cover (F-T-051-43).
  const silencedNow = useRef(silenced);
  silencedNow.current = silenced;
  const model = ask === null ? null : waitModel(ask);

  // Android's back button is "Cancel" or "Close" of the screen on top, never a silent way out. Under a call: not ours.
  // What is drawn decides: an ending's "Close" must not cancel a join that began since.
  const reported = reporting?.open ?? null;
  const panel = reported !== null;
  const wait = model === null ? "none" : model.actions.some((action) => action.key === "close") ? "ending" : "wait";
  const top = underCall || practice === null ? "none" : connecting ? "connecting" : panel ? "report" : wait;
  useEffect(() => {
    if (practice === null || top === "none") return undefined;
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (top === "report") {
        reporting!.outbox?.giveUpDraft(reporting!.open!.accountId, cardPlace(reporting!.open!.requestId)); // as "Close"
        reporting!.set(null);
      }
      else if (top === "connecting") practice.answer.cancel();
      else if (top === "ending") practice.dismiss(); // "Close", never "Cancel it"
      else practice.cancel();
      return true;
    });
    return () => back.remove();
  }, [practice, top]);

  if (practice === null) return null;
  return (
    <View
      pointerEvents={silenced ? "none" : "box-none"}
      style={model !== null || connecting || panel ? styles.full : styles.over}
      accessibilityElementsHidden={underCall}
      importantForAccessibility={underCall ? "no-hide-descendants" : "auto"}
    >
      {model === null ? null : (
        <PracticeWait key="wait" model={model} covered={underCall || connecting || panel} onAction={(key) => runWaitAction(practice, key)} />
      )}
      {/* The card and "Connecting", or the card's report and block panel in their place. */}
      {reported === null ? (
        <PracticeCard
          key="card"
          door={practice.answer}
          onReport={(request) =>
            reporting?.set({ requestId: request.id, accountId: request.requester, name: practice.answer.snapshot().name })
          }
          useSpoken={(text, number) => usePracticeSpoken(text, number, underCall)}
        />
      ) : (
        <PracticeReport
          key={`report:${reported.requestId}`}
          reporting={reporting!}
          reported={reported}
          covered={() => silencedNow.current || (calls !== null && overlayShown(calls.snapshot()))}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1 },
  over: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
});
