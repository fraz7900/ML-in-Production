import { useRef } from "react";
import type { LayoutChangeEvent, ScrollViewInstance } from "react-native";

/**
 * Scrolls a sentence into sight when it comes, no further than its own start (F-T-041-2707); one that is in sight moves
 * nothing. Both measures are needed and either may come first. `requestId` keeps a measure of an earlier card out.
 */
export function useShownSentence(requestId: string | null) {
  const scroll = useRef<ScrollViewInstance>(null);
  const part = useRef(0);
  const sentence = useRef<{ requestId: string; y: number; height: number } | null>(null);
  const show = (): void => {
    const words = sentence.current;
    if (words === null || words.requestId !== requestId || part.current === 0) return;
    const past = words.y + words.height - part.current;
    if (past > 0) scroll.current?.scrollTo({ y: Math.min(words.y, past), animated: true });
  };
  return {
    scroll,
    onPartLayout: (event: LayoutChangeEvent): void => {
      part.current = event.nativeEvent.layout.height;
      show();
    },
    onSentenceLayout: (event: LayoutChangeEvent): void => {
      const { y, height } = event.nativeEvent.layout;
      if (requestId !== null) sentence.current = { requestId, y, height };
      show();
    },
  };
}
