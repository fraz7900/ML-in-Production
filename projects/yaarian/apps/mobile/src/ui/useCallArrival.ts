import { useEffect, useRef } from "react";
import { Keyboard } from "react-native";

import type { CallController } from "../calls/CallController";
import { overlayShown } from "../viewmodel/callUi";

/** How long the buttons of a call's screen that has just come, or changed, take no tap (F-T-053-97). No longer. */
export const CALL_TAP_GUARD_MS = 500;

/**
 * Watches the call's screen come, whatever it comes over: a chat, the panel over a card, Settings. An open keyboard
 * closes then (F-T-053-96), and the answer says whether a finger may press the screen's buttons yet.
 */
export function useCallArrival(controller: Pick<CallController, "snapshot" | "subscribe"> | null, now: () => number): () => boolean {
  const since = useRef(Number.NEGATIVE_INFINITY);
  useEffect(() => {
    if (controller === null) return undefined;
    let state: string | null = null; // null: no screen
    let call: string | null | undefined; // undefined: no screen
    const look = () => {
      const shown = controller.snapshot();
      const seen = overlayShown(shown) ? `${shown.phase} ${shown.callId}` : null;
      if (seen === state) return;
      state = seen;
      if (seen === null) {
        call = undefined;
        return;
      }
      since.current = now();
      // Once for each call: the id that an outgoing call gets on the way is not another call.
      if (call === undefined || (call !== null && shown.callId !== call)) Keyboard.dismiss();
      call = shown.callId;
    };
    look();
    return controller.subscribe(look);
  }, [controller]); // `now` is the same clock throughout
  // A clock that was set back does not leave the buttons dead.
  return () => now() - since.current >= CALL_TAP_GUARD_MS || now() < since.current;
}
