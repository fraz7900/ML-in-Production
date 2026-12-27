import { useContext, useEffect, useRef } from "react";
import { AccessibilityInfo } from "react-native";

import { CoveredContext } from "./Underneath";

/**
 * Says a practice screen's text aloud on both platforms (F-T-041-2534). It is announced and not left to a live region:
 * the card and its texts are drawn anew, so a region would come together with its words and may stay silent, and the
 * same words for the next request would be no change. So none of these texts has a live region: never twice.
 *
 * `number` as in `useSpoken`. While `covered` (a call's screen lies over it) nothing is said; what was not said yet is
 * said when it is seen again (F-T-041-2535). Without a `number`, a text is said again each time it is seen again.
 */
export function usePracticeSpoken(text: string | null, number?: number, covered = false): void {
  const heard = covered ? null : text;
  const said = useRef<number | undefined>(undefined);
  const beneath = useContext(CoveredContext);
  useEffect(() => {
    if (heard === null || beneath() || (number !== undefined && said.current === number)) return;
    said.current = number;
    AccessibilityInfo.announceForAccessibilityWithOptions(heard, { queue: true });
  }, [number ?? heard, covered]); // with a number, the words alone do not make a new saying
}
