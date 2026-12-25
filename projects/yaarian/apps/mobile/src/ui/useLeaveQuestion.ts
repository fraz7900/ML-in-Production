import { useState } from "react";

/** A question that stands before an account is left: of this sign-in, or of a saved one that cannot be read. */
export type LeaveQuestion = { kind: "signOut"; token: string } | { kind: "giveUp" };

export function useLeaveQuestion() {
  const [question, show] = useState<LeaveQuestion | null>(null);

  return {
    question,
    ask: show,
    close: () => show(null),
    confirm: (leave: () => void) => () => {
      show(null);
      leave();
    },
  };
}
