/**
 * "May I use the microphone?", asked before a request or a yes goes out (T-041 S7 P10a, plan 1.4): after the join it would
 * be too late, the other person would have said yes in vain. One per session, for both sides.
 */

/** As long as a request lives: a yes that waits longer for the phone's question has nothing left to answer. */
export const MICROPHONE_WAIT_MS = 60_000;

export interface MicrophoneDeps {
  /** The phone's question; it answers at once when the answer is already known. */
  request: () => Promise<"granted" | "denied">;
  /** The phone is never asked from the background. */
  inBackground: () => boolean;
  setTimer: (run: () => void, delayMs: number) => () => void;
}

export function createMicrophone({ request, inBackground, setTimer }: MicrophoneDeps): () => Promise<boolean> {
  /** The question that is out: it stays one, also after a caller has stopped waiting for it. */
  let asking: Promise<boolean> | null = null;
  const ask = (): Promise<boolean> => {
    if (asking === null) {
      asking = request()
        .then((answer) => answer === "granted", () => false)
        .finally(() => {
          asking = null;
        });
    }
    return asking;
  };
  return () => {
    if (inBackground()) return Promise.resolve(false);
    return new Promise<boolean>((done) => {
      const stop = setTimer(() => done(false), MICROPHONE_WAIT_MS);
      void ask().then((allowed) => {
        stop();
        done(allowed);
      });
    });
  };
}
