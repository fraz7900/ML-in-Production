/**
 * "Only a newer answer counts": `begin()` numbers a request, `invalidate()` (e.g. the filters changed)
 * makes every earlier number stale, `answer(token)` accepts a result if nothing newer already answered
 * (so a newer failure never discards an older good answer, F-T-052-455), and `fail(token)` reports whether
 * no other request is still out.
 */
export interface LatestOnly {
  begin: () => number;
  invalidate: () => void;
  isCurrent: (token: number) => boolean;
  answer: (token: number) => boolean;
  fail: (token: number) => boolean;
  /** The newest number, taken without making anything stale. */
  peek: () => number;
}

export function createLatestOnly(): LatestOnly {
  let current = 0;
  let answered = 0;
  let epochStart = 0;
  const inFlight = new Set<number>();
  return {
    begin: () => {
      const token = ++current;
      inFlight.add(token);
      return token;
    },
    invalidate: () => {
      current += 1;
      epochStart = current;
      answered = current;
      inFlight.clear();
    },
    isCurrent: (token) => token === current,
    answer: (token) => {
      if (token <= epochStart) return false;
      inFlight.delete(token);
      if (token <= answered) return false;
      answered = token;
      return true;
    },
    fail: (token) => {
      if (token <= epochStart) return false;
      inFlight.delete(token);
      return token > answered && inFlight.size === 0;
    },
    peek: () => current,
  };
}
