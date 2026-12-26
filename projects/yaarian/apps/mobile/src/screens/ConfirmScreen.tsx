import { useEffect, useRef, useState } from "react";

import { Button, Notice, Screen } from "../ui/kit";
import { elapsed, useTapGuard } from "../ui/tapGuard";
import { CALL_TAP_GUARD_MS } from "../ui/useCallArrival";
import { useBackButton } from "../ui/useBackButton";
import { useSpoken } from "../ui/useSpoken";

export interface ConfirmScreenProps {
  title: string;
  text: string;
  /** The button that changes nothing: first, so that it is reached first. */
  keepLabel: string;
  onKeep: () => void;
  /** The button that cannot be undone. */
  goLabel: string;
  onGo: () => void;
  /** Another way on, below both: it leads to a question of its own. */
  other?: { label: string; onPress: () => void } | undefined;
  now?: () => number;
}

/** The second step before something that cannot be undone (T-048). */
export function ConfirmScreen({ title, text, keepLabel, onKeep, goLabel, onGo, other, now = elapsed }: ConfirmScreenProps) {
  const came = useRef(now());
  // Android reads words that come into a live line that was there before (F-T-053-151), so they come after the screen.
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(true), []);
  useSpoken(text);
  useBackButton(onKeep);
  // No second tap of a double tap goes on.
  const guard = useTapGuard(now, came, CALL_TAP_GUARD_MS);
  const go = () => {
    if (guard()) onGo();
  };

  return (
    <Screen title={title}>
      <Notice text={shown ? text : null} live />
      <Button label={keepLabel} kind="secondary" onPress={onKeep} />
      <Button
        label={goLabel}
        kind="danger"
        onPress={go}
        onPressIn={guard.pressIn}
        onPressOut={guard.pressOut}
        {...(guard.touchStart === undefined ? {} : { onTouchStart: guard.touchStart })}
        {...(guard.touchEnd === undefined ? {} : { onTouchEnd: guard.touchEnd })}
        {...(guard.touchCancel === undefined ? {} : { onTouchCancel: guard.touchCancel })}
      />
      {other === undefined ? null : <Button label={other.label} kind="link" onPress={other.onPress} />}
    </Screen>
  );
}
