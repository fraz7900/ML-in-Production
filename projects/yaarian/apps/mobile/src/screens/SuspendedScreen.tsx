import { useState } from "react";

import type { Barred } from "../session/authController";
import { Button, Notice, Screen } from "../ui/kit";
import { useSpoken } from "../ui/useSpoken";
import { CONTACT_ADDRESS, SIGN_OUT_WARNING, suspendedText } from "../viewmodel/suspendedTexts";

export interface SuspendedScreenProps {
  barred: Barred;
  onCheck: () => void;
  onSignOut: () => void;
}

/** The whole app of a suspended or banned person (T-053). Sign-out takes two taps: the account may be lost with it. */
export function SuspendedScreen({ barred, onCheck, onSignOut }: SuspendedScreenProps) {
  const [leaving, setLeaving] = useState(false);
  const text = suspendedText(barred);
  // Said when it comes and when it changes, not at each drawing.
  useSpoken(text);
  useSpoken(leaving ? SIGN_OUT_WARNING : null);
  return (
    <Screen title="Yaarian">
      <Notice text={text ?? "Loading…"} live />
      <Notice text={CONTACT_ADDRESS} />
      {leaving ? (
        <>
          <Notice text={SIGN_OUT_WARNING} tone="error" />
          <Button label="Sign out" kind="danger" onPress={onSignOut} />
          <Button label="Cancel" kind="secondary" onPress={() => setLeaving(false)} />
        </>
      ) : (
        <>
          <Button label="Check again" onPress={onCheck} />
          <Button label="Sign out" kind="secondary" onPress={() => setLeaving(true)} />
        </>
      )}
    </Screen>
  );
}
