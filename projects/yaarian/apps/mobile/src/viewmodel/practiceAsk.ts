/**
 * The part "Practice call" on a profile and the line about my own state (T-041 S7 P8, plan 1.1 and 1.3). One person asks
 * one chosen person: nothing here says whether that person can be reached, and nobody else is ever suggested.
 */
import { TALK_PROMPTS, type ProfileCard, type TalkPromptId } from "@yaarian/shared";

import type { PracticeSession } from "../practice/meeting";
import type { OwnStateWord } from "../practice/ownState";
import type { Choice } from "../practice/askMachine";
import { EMAIL_NOT_CONFIRMED_TEXT, languageName, PRACTICE_OFF_TEXT, promptSentence } from "./practiceTexts";

/** What a screen may do with the session's practice object. Null while the screens are switched off. */
export type PracticeDoor = Pick<PracticeSession, "ask" | "microphone"> & { own: Pick<PracticeSession["own"], "get" | "subscribe"> };

/** The sentence about my own state, null if there is nothing to say. */
export const ownStateText = (state: OwnStateWord | null): string | null =>
  state === "practice_off" ? PRACTICE_OFF_TEXT : state === "email_not_confirmed" ? EMAIL_NOT_CONFIRMED_TEXT : null;

/** The languages we both have, in the order of theirs; none while my own profile is not known. */
export const sharedLanguages = (
  own: Pick<ProfileCard, "languages"> | null,
  theirs: Pick<ProfileCard, "languages">,
): readonly string[] => theirs.languages.filter((code) => own?.languages.includes(code) === true);

export interface Picked {
  language: string | null;
  promptId: TalkPromptId | null;
}

export const NOTHING_PICKED: Picked = { language: null, promptId: null };

export type AskPart =
  | { kind: "none" }
  | { kind: "off"; text: string }
  | {
      kind: "ask";
      languages: readonly { code: string; label: string; selected: boolean }[];
      /** Empty until a language is chosen: each sentence names it. */
      sentences: readonly { promptId: TalkPromptId; label: string; selected: boolean }[];
      /** Null until both are chosen. */
      chosen: Pick<Choice, "language" | "promptId"> | null;
    };

export function askPart(state: OwnStateWord | null, shared: readonly string[], picked: Picked): AskPart {
  if (state === null || shared.length === 0) return { kind: "none" };
  const off = ownStateText(state);
  if (off !== null) return { kind: "off", text: off };
  // One alone is already chosen.
  const only = shared.length === 1 ? shared[0]! : null;
  const language = picked.language !== null && shared.includes(picked.language) ? picked.language : only;
  const { promptId } = picked;
  const ids = Object.keys(TALK_PROMPTS) as TalkPromptId[];
  return {
    kind: "ask",
    languages: shared.map((code) => ({ code, label: languageName(code), selected: code === language })),
    sentences:
      language === null
        ? []
        : ids.map((id) => ({ promptId: id, label: promptSentence(id, language), selected: id === promptId })),
    chosen: language === null || promptId === null ? null : { language, promptId },
  };
}

/** What became of a tap: `denied` is the phone's word about the microphone, `failed` a request that was not taken. */
export type Tapped = "sent" | "denied" | "failed" | "nothing";

export interface Asking {
  /** Until the returned function is called, the profile is open. */
  start(): () => void;
  /** A tap while one is under way, or after the profile was left, sends nothing. */
  tap(choice: Choice): Promise<Tapped>;
}

/** The microphone is asked for first: refused, nothing is sent. */
export function createAsking(door: Pick<PracticeDoor, "ask" | "microphone">): Asking {
  let busy = false;
  let left = false;
  return {
    start: () => {
      left = false;
      return () => {
        left = true;
      };
    },
    tap: async (choice) => {
      if (busy) return "nothing";
      busy = true;
      try {
        const allowed = await door.microphone().catch(() => false);
        if (left) return "nothing";
        if (!allowed) return "denied";
        return door.ask(choice) ? "sent" : "failed";
      } finally {
        busy = false;
      }
    },
  };
}
