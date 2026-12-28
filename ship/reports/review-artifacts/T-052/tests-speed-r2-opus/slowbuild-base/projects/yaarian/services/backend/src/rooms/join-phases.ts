export class JoinCheckError extends Error {}

export interface Clock {
  now(): number;
  schedule(delay: number, wake: () => void): () => void;
}

export const joinClock: Clock = {
  now: () => performance.now(),
  schedule(delay, wake) {
    const timer = setTimeout(wake, Math.ceil(delay));
    return () => clearTimeout(timer);
  },
};

const COMMIT_WAIT_MS = 2_000;

export interface Phase {
  checkDecisionTime(): void;
  gate(): void;
  observeCommit(): void;
}

// The caller's bound can move from D to Dc while the transaction continues independently.
export function waitForPhase<T>(deadline: number, work: (phase: Phase) => Promise<T>, clock = joinClock): Promise<T> {
  let bound = deadline;
  let replyAt: number | undefined;
  let cancel: (() => void) | undefined;
  let expire!: (error: JoinCheckError) => void;
  const expiry = new Promise<never>((_resolve, reject) => { expire = reject; });

  function arm() {
    const previous = cancel;
    const armed = bound;
    cancel = clock.schedule(Math.max(0, armed - clock.now()), () => {
      if (armed !== bound) return;
      if ((replyAt ?? clock.now()) >= armed) expire(new JoinCheckError());
      else if (replyAt === undefined) arm();
    });
    previous?.();
  }

  const check = (now: number) => {
    if (now >= deadline) throw new JoinCheckError();
  };
  const phase: Phase = {
    checkDecisionTime: () => check(clock.now()),
    gate() {
      const now = clock.now();
      check(now);
      bound = now + COMMIT_WAIT_MS;
      arm();
    },
    observeCommit: () => { replyAt = clock.now(); },
  };
  arm();
  const result = Promise.resolve().then(() => {
    phase.checkDecisionTime();
    return work(phase);
  }).then((value) => {
    if ((replyAt ?? clock.now()) >= bound) throw new JoinCheckError();
    return value;
  });
  return Promise.race([result, expiry]).finally(() => cancel?.());
}
