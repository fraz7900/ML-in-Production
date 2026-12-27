/**
 * Where the two sides of a practice call meet (T-041 S7 P6b3): one call slot and two machines, and one owned object for
 * the session. While a yes is on its way or connecting, the asker's side hears `talking`; while the asker's side is
 * connecting and no yes is out, the asked side does. A yes that fails gives the slot back: an open request of mine goes on
 * waiting, and one accepted meanwhile is joined then.
 */
import type { AnswerRuntime } from "./AnswerRuntime";
import type { AskMicrophone } from "./microphone";
import type { CallSlotState } from "./askMachine";
import type { OwnState } from "./ownState";
import type { PracticeRuntime } from "./PracticeRuntime";

/** May the microphone be used? Asked before a request or a yes goes out (P10a). */
export type Microphone = () => Promise<boolean>;

/** What the card of P9 can do. */
export type AnswerDoor = Pick<AnswerRuntime, "yes" | "notNow" | "cancel" | "dismiss" | "snapshot" | "subscribe"> & {
  microphone: Microphone;
};

export interface PracticeSession extends PracticeRuntime {
  readonly microphone: Microphone;
  /** `covered`: the card's report and block panel, which the card itself does not know of. */
  readonly answer: AnswerDoor & Pick<AnswerRuntime, "covered">;
  readonly own: Pick<OwnState, "get" | "requestsOn" | "saving" | "setRequests" | "subscribe" | "refresh">;
}

export interface Meeting {
  session: PracticeSession;
  /** Each side's joiner says which other call holds the phone, as it sees it. */
  askerSlot(slot: CallSlotState): void;
  answerSlot(slot: CallSlotState): void;
}

export function createMeeting(asker: PracticeRuntime, answer: AnswerRuntime, own: OwnState, microphone: AskMicrophone): Meeting {
  let forAsker: CallSlotState = "free";
  let forAnswer: CallSlotState = "free";
  const tellAsker = (): void =>
    asker.callSlot(forAsker === "free" && answer.snapshot().connecting ? "talking" : forAsker);
  // A yes that is already out keeps the slot: told "talking" back, both joins would wait for each other and fail.
  const tellAnswer = (): void => {
    const asking = asker.snapshot().phase === "joining" && !answer.snapshot().connecting;
    answer.callSlot(forAnswer === "free" && asking ? "talking" : forAnswer);
  };
  // When my yes ends, both are told: my own accepted request may be waiting, and then the phone stays busy (2415).
  answer.subscribe(() => {
    tellAsker();
    tellAnswer();
  });
  asker.subscribe(tellAnswer);

  const { yes, notNow, cancel, dismiss, covered, snapshot, subscribe } = answer;
  const session: PracticeSession = {
    ...asker,
    microphone,
    answer: { yes, notNow, cancel, dismiss, covered, snapshot, subscribe, microphone },
    own: { get: own.get, requestsOn: own.requestsOn, saving: own.saving, setRequests: own.setRequests, subscribe: own.subscribe, refresh: own.refresh },
    online: () => {
      asker.online();
      answer.online();
      own.read();
    },
    foreground: () => {
      microphone.front();
      asker.foreground();
      answer.foreground();
      own.refresh(); // my switch may have been moved on another device (F-T-041-2659)
    },
    finish: () => {
      // The asker first: it has given up its request before the asked side lets go of the slot.
      const done = Promise.all([asker.finish(), answer.finish()]);
      own.close();
      return done.then(() => undefined);
    },
    close: () => {
      asker.close();
      answer.close();
      own.close();
    },
  };
  own.read();

  return {
    session,
    askerSlot: (slot) => {
      forAsker = slot;
      tellAsker();
    },
    answerSlot: (slot) => {
      forAnswer = slot;
      tellAnswer();
    },
  };
}
