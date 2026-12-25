/**
 * "Only the newest request counts": `begin()` numbers a request, `invalidate()` (e.g. the filters changed)
 * makes every earlier number stale, and a response is applied only while `isCurrent(its number)`.
 */
export interface LatestOnly {
  begin: () => number;
  invalidate: () => void;
  isCurrent: (token: number) => boolean;
}

export function createLatestOnly(): LatestOnly {
  let current = 0;
  return {
    begin: () => ++current,
    invalidate: () => {
      current += 1;
    },
    isCurrent: (token) => token === current,
  };
}
