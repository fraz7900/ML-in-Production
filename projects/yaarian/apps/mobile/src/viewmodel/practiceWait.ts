/**
 * The asker's full screen (T-041 S7 P7b): the words and buttons for each phase of the runtime's snapshot, and whether a
 * practice screen takes the whole app. Every word comes from `practiceTexts.ts`.
 */
import type { AskSnapshot } from "../practice/PracticeRuntime";
import type { PracticeSession } from "../practice/meeting";
import * as texts from "./practiceTexts";

export type WaitActionKey = "cancel" | "close" | "retry" | "cancelOpen";

export interface WaitModel {
  text: string;
  actions: readonly { key: WaitActionKey; label: string }[];
}

const CANCEL = { key: "cancel", label: texts.CANCEL } as const;
const CLOSE = { key: "close", label: texts.CLOSE } as const;
const RETRY = { key: "retry", label: texts.TRY_AGAIN } as const;
const CANCEL_IT = { key: "cancelOpen", label: texts.CANCEL_IT } as const;

/** Null: no screen. */
export function waitModel({ phase, name, refusal, offline, canRetry }: AskSnapshot): WaitModel | null {
  const who = name ?? texts.SOMEONE;
  /** "No connection" is said only where the runtime knows it. */
  const going = (words: string): WaitModel => ({ text: offline ? texts.NO_CONNECTION_TEXT : words, actions: [CANCEL] });
  switch (phase) {
    case "none":
      return null;
    case "sending":
    case "unsure":
      return going(texts.SENDING_TEXT);
    case "waiting":
      return going(texts.waitingText(who));
    case "joining":
      return { text: texts.CONNECTING_TEXT, actions: [CANCEL] };
    case "notSent":
      return { text: texts.NOT_SENT_TEXT, actions: [RETRY, CLOSE] };
    case "noCall":
      return { text: texts.noCallText(who), actions: [CLOSE] };
    case "refused": {
      const first = refusal === "open_request" ? [CANCEL_IT] : canRetry ? [RETRY] : [];
      return { text: texts.refusalText(refusal ?? "failed", who), actions: [...first, CLOSE] };
    }
  }
}

/** A practice screen that takes the whole app: the asker's, or the asked person's "Connecting". The card does not. */
export const practiceFull = (practice: PracticeSession | null): boolean =>
  practice !== null && (practice.snapshot().phase !== "none" || practice.answer.snapshot().connecting);

/** "Cancel" and "Close" are one input of the runtime: it knows by its phase what is being left. */
export function runWaitAction(practice: PracticeSession, key: WaitActionKey): void {
  if (key === "retry") practice.retry();
  else if (key === "cancelOpen") practice.cancelOpen();
  else if (key === "cancel") practice.cancel();
  else practice.dismiss();
}
