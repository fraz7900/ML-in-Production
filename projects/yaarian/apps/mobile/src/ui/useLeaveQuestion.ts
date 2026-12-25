import { useRef, useState } from "react";

import type { AuthView } from "../session/authController";

/**
 * A question that stands before an account is left: of this sign-in, or of a saved one that cannot be read. An account may
 * be deleted while suspended too, so that question remembers from where it was asked.
 */
export type LeaveQuestion =
  | { kind: "signOut"; token: string }
  | { kind: "delete"; token: string; barred: boolean; forgotten?: number }
  | { kind: "giveUp" };

/** Whether what the question was asked about is still there: no 401, suspension or new read has come in between. */
function stillAsked(question: LeaveQuestion, { state, barred, deletion }: AuthView, forgotten: number): boolean {
  if (question.kind === "giveUp") return state.kind === "storageError";
  if (state.kind !== "signedIn" || state.session.sessionToken !== question.token) return false;
  if (question.kind === "signOut") return barred === null;
  if (question.forgotten !== forgotten) return false; // "Not now" was said, here or on another screen
  // Once the request is out, or its failure is to be told, a suspension does not take the screen away.
  return deletion !== null || (barred !== null) === question.barred;
}

export function useLeaveQuestion(view: AuthView, latestView: () => AuthView, forgotten: () => number = () => 0) {
  const [asked, setAsked] = useState<LeaveQuestion | null>(null);
  const open = useRef<LeaveQuestion | null>(null);
  const show = (next: LeaveQuestion | null) => {
    const question = next?.kind === "delete" ? { ...next, forgotten: forgotten() } : next;
    open.current = question;
    setAsked(question);
  };
  // A call that came took the screen's place after a failure; a new request brings the screen back.
  const [aside, setAside] = useState(false);
  if (aside && view.deletion !== "unknown") setAside(false);
  let question = asked !== null && stillAsked(asked, view, forgotten()) ? asked : null;
  // Closed by itself, and for good: it does not come back when a suspension is lifted.
  if (asked !== null && question === null) show(null);
  // A deletion that is out, or whose end is unknown, is shown also by a screen built anew (F-T-052-132).
  if (view.deletion && !aside && question?.kind !== "delete" && view.state.kind === "signedIn") {
    question = { kind: "delete", token: view.state.session.sessionToken, barred: view.barred !== null, forgotten: forgotten() };
    show(question);
  }

  /** Runs `run` for the question that is open now: a tap on one that is gone does nothing. */
  const act = (expected: LeaveQuestion, run: () => void) => () => {
    if (open.current === expected && stillAsked(expected, latestView(), forgotten())) run();
  };

  return {
    question,
    ask: show,
    close: () => show(null),
    putAside: () => {
      setAside(true);
      show(null);
    },
    act,
    /** The same, once: the question closes first. */
    confirm: (expected: LeaveQuestion, leave: () => void) =>
      act(expected, () => {
        show(null);
        leave();
      }),
  };
}
