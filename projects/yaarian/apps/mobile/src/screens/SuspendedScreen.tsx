import { useRef, useState } from "react";

import type { Barred } from "../session/authController";
import { Button, Notice, Screen } from "../ui/kit";
import { SaidError } from "../ui/SaidError";
import { elapsed, useTapGuard } from "../ui/tapGuard";
import { CALL_TAP_GUARD_MS } from "../ui/useCallArrival";
import { useSpoken } from "../ui/useSpoken";
import { DELETE_ENTRY, DELETE_UNKNOWN_TEXT } from "../viewmodel/deletionTexts";
import { CONTACT_ADDRESS, contactLine } from "../viewmodel/contact";
import { SIGN_OUT_WARNING, suspendedText } from "../viewmodel/suspendedTexts";

export interface SuspendedScreenProps {
  barred: Barred;
  /** Ends when the question has: "Check again" is busy until then. */
  onCheck: () => Promise<void>;
  onSignOut: () => void;
  /** A suspended or banned person may delete the account (T-052). */
  onDelete?: () => void;
  /** A deletion was asked for and nobody knows what the server did: said here too (F-T-052-271). */
  unknown?: boolean;
  now?: () => number;
}

/** The whole app of a suspended or banned person (T-053). Sign-out takes two taps: the account may be lost with it. */
export function SuspendedScreen({ barred, onCheck, onSignOut, onDelete, unknown = false, now = elapsed }: SuspendedScreenProps) {
  const [leaving, setLeaving] = useState(false);
  const leftAt = useRef(0);
  const open = useRef(false); // the sign-out question, until its first answer
  const asking = useRef(false);
  const [busy, setBusy] = useState(false);
  // The last tapped question that has ended: its number, and the words at the tap.
  const [checked, setChecked] = useState<{ count: number; before: string | null }>({ count: 0, before: null });
  const text = suspendedText(barred);
  // Said when it comes and when it changes, not at each drawing.
  useSpoken(text);
  useSpoken(leaving ? SIGN_OUT_WARNING : null);
  // The same words after a tap are said once more; changed words were said as they came. Android has busy alone.
  useSpoken(checked.before === text ? text : null, checked.count);

  const check = async () => {
    if (asking.current) return;
    asking.current = true;
    setBusy(true);
    try {
      await onCheck();
    } finally {
      asking.current = false;
      setBusy(false);
      setChecked({ count: checked.count + 1, before: text });
    }
  };
  const leave = () => {
    leftAt.current = now();
    open.current = true;
    setLeaving(true);
  };
  const cancel = () => {
    open.current = false;
    setLeaving(false);
  };
  // No second tap of a double tap signs out (F-T-053-152). The first answer to the question counts, whatever is still
  // drawn (F-T-053-361).
  const guard = useTapGuard(now, leftAt, CALL_TAP_GUARD_MS);
  const signOut = () => {
    if (!open.current || !guard()) return;
    open.current = false;
    onSignOut();
  };

  return (
    <Screen title="Yaarian">
      <Notice text={text ?? "Loading…"} live />
      {unknown ? <SaidError text={DELETE_UNKNOWN_TEXT} /> : null}
      <Notice text={contactLine(CONTACT_ADDRESS)} selectable />
      {/* Always there, so that Android hears the words come into it (F-T-053-151). */}
      <Notice text={leaving ? SIGN_OUT_WARNING : null} tone="error" live />
      {leaving ? (
        <>
          {/* Its own key and words: the focus does not stay on a button that signs out. */}
          <Button
            key="yes"
            label="Yes, sign out"
            kind="danger"
            onPress={signOut}
            onPressIn={guard.pressIn}
            onPressOut={guard.pressOut}
            {...(guard.touchStart === undefined ? {} : { onTouchStart: guard.touchStart })}
            {...(guard.touchEnd === undefined ? {} : { onTouchEnd: guard.touchEnd })}
            {...(guard.touchCancel === undefined ? {} : { onTouchCancel: guard.touchCancel })}
          />
          <Button label="Cancel" kind="secondary" onPress={cancel} />
        </>
      ) : (
        <>
          <Button label="Check again" onPress={() => void check()} busy={busy} disabled={busy} />
          <Button key="first" label="Sign out" kind="secondary" onPress={leave} />
        </>
      )}
      {/* Below everything else. */}
      {onDelete === undefined ? null : <Button key="delete" label={DELETE_ENTRY} kind="link" onPress={onDelete} />}
    </Screen>
  );
}
