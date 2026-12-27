import { useContext, useEffect } from "react";
import { AccessibilityInfo, Platform } from "react-native";

import { CoveredContext } from "./Underneath";

/**
 * Says a screen's text aloud on iOS, once for each saying and not at each drawing; null says nothing. With a `number`,
 * each new number is a saying, also with the same words; without one, each new text is. Android reads the text's own
 * live region (F-T-041-784).
 */
export function useSpoken(text: string | null, number?: number): void {
  const saying = number ?? text;
  const covered = useContext(CoveredContext);
  useEffect(() => {
    // A late answer can bring words to a screen that something lies over by now (F-T-051-236).
    if (text !== null && Platform.OS === "ios" && !covered()) AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });
  }, [saying]); // with a number, the words alone do not make a new saying
}
