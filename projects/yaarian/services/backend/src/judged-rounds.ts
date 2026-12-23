// A test that holds a lock and looks from outside whether the server waits proves nothing when the look came too late.
// Such a round is not judged but tried again. Lateness excuses only what lateness can cause.

export const ROUNDS = 3;

export interface Round {
  /** Why lateness may have spoiled this round; undefined when it was in time. */
  late: string | undefined;
  /** What a correct server can never show, however late the computer is. Checked in every round. */
  never: () => void;
  /** What lateness can spoil. Checked only in a round that was in time. */
  inTime: () => void;
}

/** Plays `round`, with fresh state each time, until one is in time; at most ROUNDS times. */
export async function judgedRounds(round: () => Promise<Round>): Promise<void> {
  const late: string[] = [];
  while (late.length < ROUNDS) {
    const result = await round();
    result.never();
    if (result.late === undefined) return result.inTime();
    late.push(result.late);
  }
  throw new Error(`this computer was too slow to try it (${ROUNDS} late rounds): ${late.join("; ")}`);
}

const TICK_MS = 50;

/**
 * Watches for this process standing still. The returned function ends the watch and gives the longest standstill: a
 * server that runs inside the test stood still just as long.
 */
export function watchStandstill(): () => number {
  let last = Date.now();
  let longest = 0;
  const look = () => {
    longest = Math.max(longest, Date.now() - last - TICK_MS);
    last = Date.now();
  };
  const timer = setInterval(look, TICK_MS);
  timer.unref();
  return () => {
    clearInterval(timer);
    look();
    return longest;
  };
}
