import { SIGN_OUT_FOR_GOOD, SIGN_OUT_TEXT, SIGN_OUT_TITLE, STAY_SIGNED_IN } from "../viewmodel/accountTexts";
import { ConfirmScreen } from "./ConfirmScreen";

export interface SignOutQuestionProps {
  onStay: () => void;
  onSignOut: () => void;
  now?: () => number;
}

/** "Sign out for good?" over the signed-in app. */
export function SignOutQuestion({ onStay, onSignOut, now }: SignOutQuestionProps) {
  return (
    <ConfirmScreen
      title={SIGN_OUT_TITLE}
      text={SIGN_OUT_TEXT}
      keepLabel={STAY_SIGNED_IN}
      onKeep={onStay}
      goLabel={SIGN_OUT_FOR_GOOD}
      onGo={onSignOut}
      {...(now === undefined ? {} : { now })}
    />
  );
}
