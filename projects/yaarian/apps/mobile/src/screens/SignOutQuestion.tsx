import { useEffect, useRef } from "react";

import type { CallController } from "../calls/CallController";
import { SIGN_OUT_FOR_GOOD, SIGN_OUT_TEXT, SIGN_OUT_TITLE, STAY_SIGNED_IN } from "../viewmodel/accountTexts";
import { overlayShown } from "../viewmodel/callUi";
import { DELETE_INSTEAD } from "../viewmodel/deletionTexts";
import { ConfirmScreen } from "./ConfirmScreen";

export interface SignOutQuestionProps {
  /** The session's calls; null where there are none. */
  calls: Pick<CallController, "snapshot" | "subscribe"> | null;
  onStay: () => void;
  onSignOut: () => void;
  /** "Delete it instead" (T-052). */
  onDelete?: () => void;
  now?: () => number;
}

/**
 * "Sign out for good?" over the signed-in app. A call that comes in closes it, so that it is seen and can be taken; so
 * does one that rang between the tap and this screen (F-T-048-381).
 */
export function SignOutQuestion({ calls, onStay, onSignOut, onDelete, now }: SignOutQuestionProps) {
  const stay = useRef(onStay);
  stay.current = onStay;
  useEffect(() => {
    if (calls === null) return undefined;
    let up = overlayShown(calls.snapshot());
    if (up) stay.current();
    return calls.subscribe(() => {
      const next = overlayShown(calls.snapshot());
      if (next && !up) stay.current();
      up = next;
    });
  }, [calls]);

  return (
    <ConfirmScreen
      title={SIGN_OUT_TITLE}
      text={SIGN_OUT_TEXT}
      keepLabel={STAY_SIGNED_IN}
      onKeep={onStay}
      goLabel={SIGN_OUT_FOR_GOOD}
      onGo={onSignOut}
      {...(onDelete === undefined ? {} : { other: { label: DELETE_INSTEAD, onPress: onDelete } })}
      {...(now === undefined ? {} : { now })}
    />
  );
}
