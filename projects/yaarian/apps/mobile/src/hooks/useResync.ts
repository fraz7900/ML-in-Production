import { useEffect, useRef } from "react";

/**
 * Runs `run` each time `count` moves on: the socket opened or the app came back, and the phone reads what it shows anew
 * (docs/client-sync.md section 5). Not at mounting, where a screen has just read or has nothing to read.
 */
export function useResync(count: number, run: () => void): void {
  const seen = useRef(count);
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (seen.current === count) return;
    seen.current = count;
    latest.current();
  }, [count]);
}
