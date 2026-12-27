import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import type { CallController } from "../calls/CallController";
import type { PracticeSession } from "../practice/meeting";
import { Button, Notice, Screen } from "../ui/kit";
import { useBackButton } from "../ui/useBackButton";
import { useSpoken } from "../ui/useSpoken";
import { overlayShown } from "../viewmodel/callUi";
import { practiceFull } from "../viewmodel/practiceWait";
import { NOT_NOW, UPDATE_TEXT, UPDATE_TITLE } from "../viewmodel/updateTexts";

const noop = (): void => undefined;
const never = () => noop;

/** Whether a call's screen or a practice screen is up: the notice waits for its end. */
export function useFullScreenUp(calls: Pick<CallController, "snapshot" | "subscribe"> | null, practice: PracticeSession | null): boolean {
  const subscribe = useCallback((listener: () => void) => calls?.subscribe(listener) ?? noop, [calls]);
  const call = useSyncExternalStore(subscribe, () => calls !== null && overlayShown(calls.snapshot()));
  const asked = useSyncExternalStore(practice?.subscribe ?? never, () => practiceFull(practice));
  const answering = useSyncExternalStore(practice?.answer.subscribe ?? never, () => practiceFull(practice));
  return call || asked || answering;
}

/** "Please update Yaarian" over the signed-in app (T-051 H12b). */
export function UpdateCover({ onNotNow }: { onNotNow: () => void }) {
  // Android reads words that come into a live line that was there before (F-T-053-151), so they come after the screen.
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(true), []);
  useSpoken(`${UPDATE_TITLE}. ${UPDATE_TEXT}`);
  useBackButton(onNotNow);
  return (
    <Screen title={UPDATE_TITLE}>
      <Notice text={shown ? UPDATE_TEXT : null} live />
      <Button label={NOT_NOW} onPress={onNotNow} />
    </Screen>
  );
}
