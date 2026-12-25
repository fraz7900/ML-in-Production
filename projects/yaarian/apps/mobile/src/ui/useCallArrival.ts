import { useEffect, useRef } from "react";
import { Keyboard } from "react-native";

import type { CallController } from "../calls/CallController";
import { callButtons, overlayShown } from "../viewmodel/callUi";

/** How long the buttons of a call's screen that has just come, or whose buttons changed, take no tap (97, 106). No longer. */
export const CALL_TAP_GUARD_MS = 500;

/**
 * Watches the call's screen come, whatever it comes over: a chat, the panel over a card, Settings. An open keyboard
 * closes then (F-T-053-96), and the answer says whether a finger may press the screen's buttons yet.
 */
export function useCallArrival(
  controller: Pick<CallController, "snapshot" | "subscribe"> | null,
  now: () => number,
  acceptEnabled = false,
): () => boolean {
  const since = useRef(Number.NEGATIVE_INFINITY);
  useEffect(() => {
    if (controller === null) return undefined;
    let buttons = "";
    let call: string | null | undefined; // undefined: no screen
    const look = () => {
      const shown = controller.snapshot();
      if (!overlayShown(shown)) {
        call = undefined;
        return;
      }
      // Once for each call: the id that an outgoing call gets on the way is not another call.
      const another = call === undefined || (call !== null && shown.callId !== call);
      const seen = callButtons(shown, acceptEnabled);
      if (another || seen !== buttons) since.current = now();
      if (another) Keyboard.dismiss();
      call = shown.callId;
      buttons = seen;
    };
    look();
    return controller.subscribe(look);
  }, [controller]); // `now` is the same clock throughout
  // A clock that was set back does not leave the buttons dead.
  return () => now() - since.current >= CALL_TAP_GUARD_MS || now() < since.current;
}
