/**
 * "May I use the microphone?", asked before a request or a yes goes out (T-041 S7 P10a, plan 1.4): after the join it would
 * be too late, the other person would have said yes in vain. One per session, for both sides.
 */

/** As long as a request lives: a yes that waits longer for the phone's question has nothing left to answer. */
export const MICROPHONE_WAIT_MS = 60_000;
/** Back at the front, the phone's question is gone; its answer comes right after, or never (F-T-041-2561). */
export const MICROPHONE_BACK_MS = 2_000;

export interface MicrophoneDeps {
  /** The phone's question; it answers at once when the answer is already known. */
  request: () => Promise<"granted" | "denied">;
  /** The phone is never asked from the background. */
  inBackground: () => boolean;
  setTimer: (run: () => void, delayMs: number) => () => void;
}

export interface AskMicrophone {
  (): Promise<boolean>;
  /** The app has come to the front: the next tap asks anew, and who waits gets a no if nothing follows. */
  front(): void;
}

export function createMicrophone({ request, inBackground, setTimer }: MicrophoneDeps): AskMicrophone {
  /** The question that is out. It is forgotten after its limit and at the front, so a lost one holds up nothing. */
  let asking: Promise<boolean> | null = null;
  /** One for each caller that waits: the app is back. */
  let waiting: readonly (() => void)[] = [];
  const ask = (): Promise<boolean> => {
    if (asking === null) {
      const question: Promise<boolean> = request()
        .then((answer) => answer === "granted", () => false)
        .finally(() => {
          if (asking === question) asking = null;
        });
      asking = question;
    }
    return asking;
  };
  const may = (): Promise<boolean> => {
    if (inBackground()) return Promise.resolve(false);
    const question = ask();
    return new Promise<boolean>((done) => {
      let stopBack: () => void = () => undefined;
      const answer = (allowed: boolean): void => {
        stopLimit();
        stopBack();
        waiting = waiting.filter((other) => other !== cameBack);
        done(allowed);
      };
      const cameBack = (): void => {
        stopBack();
        stopBack = setTimer(() => answer(false), MICROPHONE_BACK_MS);
      };
      const stopLimit = setTimer(() => {
        if (asking === question) asking = null;
        answer(false);
      }, MICROPHONE_WAIT_MS);
      waiting = [...waiting, cameBack];
      void question.then(answer);
    });
  };
  return Object.assign(may, {
    front: (): void => {
      asking = null;
      for (const cameBack of waiting) cameBack();
    },
  });
}
