import { useEffect } from "react";
import { AccessibilityInfo, Platform } from "react-native";

/**
 * Says a screen's text aloud on iOS, once for each saying and not at each drawing; null says nothing. With a `number`,
 * each new number is a saying, also with the same words; without one, each new text is. Android reads the text's own
 * live region (F-T-041-784).
 */
export function useSpoken(text: string | null, number?: number): void {
  const saying = number ?? text;
  useEffect(() => {
    if (text !== null && Platform.OS === "ios") AccessibilityInfo.announceForAccessibilityWithOptions(text, { queue: true });
  }, [saying]); // with a number, the words alone do not make a new saying
}
