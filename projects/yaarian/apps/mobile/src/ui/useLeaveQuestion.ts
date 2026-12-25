import { useRef, useState } from "react";

import type { AuthView } from "../session/authController";

/** A question that stands before an account is left: of this sign-in, or of a saved one that cannot be read. */
export type LeaveQuestion = { kind: "signOut"; token: string } | { kind: "giveUp" };

/** Whether what the question was asked about is still there: no 401, suspension or new read has come in between. */
function stillAsked(question: LeaveQuestion, { state, barred }: AuthView): boolean {
  if (question.kind === "giveUp") return state.kind === "storageError";
  return state.kind === "signedIn" && state.session.sessionToken === question.token && barred === null;
}

export function useLeaveQuestion(view: AuthView, latestView: () => AuthView) {
  const [asked, setAsked] = useState<LeaveQuestion | null>(null);
  const open = useRef<LeaveQuestion | null>(null);
  const show = (question: LeaveQuestion | null) => {
    open.current = question;
    setAsked(question);
  };
  const question = asked !== null && stillAsked(asked, view) ? asked : null;
  // Closed by itself, and for good: it does not come back when a suspension is lifted.
  if (asked !== null && question === null) show(null);

  return {
    question,
    ask: show,
    close: () => show(null),
    /** Runs `leave` for the question that is open now, once: a tap on one that is gone does nothing. */
    confirm: (expected: LeaveQuestion, leave: () => void) => () => {
      if (open.current !== expected || !stillAsked(expected, latestView())) return;
      show(null);
      leave();
    },
  };
}
