export class JoinCheckError extends Error {
}
export const joinClock = {
    now: () => performance.now(),
    schedule(delay, wake) {
        const timer = setTimeout(wake, Math.ceil(delay));
        return () => clearTimeout(timer);
    },
};
const COMMIT_WAIT_MS = 2_000;
// The caller's bound can move from D to Dc while the transaction continues independently.
export function waitForPhase(deadline, work, clock = joinClock) {
    let bound = deadline;
    let replyAt;
    let cancel;
    let expire;
    const expiry = new Promise((_resolve, reject) => { expire = reject; });
    function arm() {
        const previous = cancel;
        const armed = bound;
        cancel = clock.schedule(Math.max(0, armed - clock.now()), () => {
            if (armed !== bound)
                return;
            if ((replyAt ?? clock.now()) >= armed)
                expire(new JoinCheckError());
            else if (replyAt === undefined)
                arm();
        });
        previous?.();
    }
    const check = (now) => {
        if (now >= deadline)
            throw new JoinCheckError();
    };
    const phase = {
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
        if ((replyAt ?? clock.now()) >= bound)
            throw new JoinCheckError();
        return value;
    });
    return Promise.race([result, expiry]).finally(() => cancel?.());
}
