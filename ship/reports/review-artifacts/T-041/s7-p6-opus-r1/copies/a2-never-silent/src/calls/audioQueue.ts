/**
 * One process-wide serialized queue for native audio session start, stop and routing (design: "Native audio lease
 * and completion"). A command advances the queue only after its acknowledgment, which must come from inside the native
 * operation after it was applied (a timer or a bare JS promise is never a barrier). In development builds only (D-272),
 * an acknowledgment is the native state read back; it must be measured on a phone before a shipped build uses it.
 * Every command carries a unique
 * lease; a lease that was closed or transferred is stale even if its numeric generation is reused.
 */

export type AudioRoute = "default" | "speaker";

/** What native reports after the operation really applied: the resulting session and route state. */
export interface AudioAck {
  applied: boolean;
  sessionActive: boolean;
  route: AudioRoute;
}

/** The app-local native bridge. Implementations must acknowledge from inside the native operation. In development builds only (D-272), an acknowledgment is the native state read back; it must be measured on a phone before a shipped build uses it. */
export interface AudioBridge {
  start(config: { earpieceFirst: true }): Promise<AudioAck>;
  stop(): Promise<AudioAck>;
  setRoute(route: AudioRoute): Promise<AudioAck>;
}

export interface AudioOwner {
  sessionId: string;
  callId: string;
  gen: number;
}

export interface AudioLease {
  /** Unique for the life of the process, never reused. */
  readonly id: number;
  readonly owner: AudioOwner;
}

export type AudioResult = { status: "done"; ack: AudioAck } | { status: "stale" } | { status: "failed" };

export interface AudioQueue {
  open(owner: AudioOwner): AudioLease;
  /** Revokes a lease synchronously. Native audio it started stays until its stop runs. */
  close(lease: AudioLease): void;
  /** Moves native ownership to a new lease for a new generation in one synchronous step. Null unless `lease` owns a confirmed native session. */
  transfer(lease: AudioLease, gen: number): AudioLease | null;
  isCurrent(lease: AudioLease): boolean;
  start(lease: AudioLease): Promise<AudioResult>;
  stop(lease: AudioLease): Promise<AudioResult>;
  setRoute(lease: AudioLease, route: AudioRoute): Promise<AudioResult>;
}

const STALE: AudioResult = { status: "stale" };
const FAILED: AudioResult = { status: "failed" };

const settledOk = (ack: AudioAck | null, active: boolean): ack is AudioAck => ack !== null && ack.applied && ack.sessionActive === active;

async function attempt(run: () => Promise<AudioAck>): Promise<AudioAck | null> {
  try {
    return await run();
  } catch {
    return null;
  }
}

export function createAudioQueue(bridge: AudioBridge): AudioQueue {
  let counter = 0;
  const revoked = new Set<number>();
  /** The lease whose native session is (or may be) running. Null means native audio is quiescent. */
  let nativeOwner: number | null = null;
  /** True when the last native command for `nativeOwner` did not confirm: the session may still be active. */
  let uncertain = false;
  /** F-T-015-705: leases whose native stop is dispatched and unacknowledged: they cannot hand their session on. */
  const stopping = new Set<number>();
  let tail: Promise<unknown> = Promise.resolve();

  const enqueue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = tail.then(job, job);
    tail = run.then(() => undefined, () => undefined);
    return run;
  };
  const isCurrent = (lease: AudioLease): boolean => lease.id <= counter && !revoked.has(lease.id);

  async function stopNative(owner: number): Promise<boolean> {
    stopping.add(owner);
    try {
      const ack = await attempt(() => bridge.stop());
      const confirmed = settledOk(ack, false);
      if (confirmed && nativeOwner === owner) {
        nativeOwner = null;
        uncertain = false;
      } else if (!confirmed) {
        uncertain = true;
      }
      return confirmed;
    } finally {
      stopping.delete(owner); // F-T-015-705: cleared only after ownership and uncertainty were updated, in the same turn
    }
  }

  async function runStart(lease: AudioLease): Promise<AudioResult> {
    if (!isCurrent(lease)) return STALE;
    if (nativeOwner !== null && nativeOwner !== lease.id) {
      if (!uncertain) return FAILED; // another lease still owns a running session and is not being stopped
      if (!(await stopNative(nativeOwner))) return FAILED; // cannot confirm quiescence: fail closed
      if (!isCurrent(lease)) return STALE;
    }
    const ack = await attempt(() => bridge.start({ earpieceFirst: true }));
    nativeOwner = lease.id;
    if (!settledOk(ack, true)) {
      uncertain = true;
      return FAILED;
    }
    uncertain = false;
    if (!isCurrent(lease)) {
      await stopNative(lease.id);
      return STALE;
    }
    return { status: "done", ack };
  }

  async function runStop(lease: AudioLease): Promise<AudioResult> {
    if (nativeOwner !== lease.id) return STALE;
    return (await stopNative(lease.id)) ? { status: "done", ack: { applied: true, sessionActive: false, route: "default" } } : FAILED;
  }

  async function runRoute(lease: AudioLease, route: AudioRoute): Promise<AudioResult> {
    if (!isCurrent(lease) || nativeOwner !== lease.id) return STALE;
    if (uncertain) return FAILED;
    const ack = await attempt(() => bridge.setRoute(route));
    if (!isCurrent(lease)) return STALE;
    return ack !== null && ack.applied ? { status: "done", ack } : FAILED;
  }

  return {
    open: (owner) => ({ id: (counter += 1), owner: { ...owner } }),
    close: (lease) => {
      revoked.add(lease.id);
    },
    transfer: (lease, gen) => {
      if (!isCurrent(lease) || nativeOwner !== lease.id || uncertain || stopping.has(lease.id)) return null;
      revoked.add(lease.id);
      const next: AudioLease = { id: (counter += 1), owner: { ...lease.owner, gen } };
      nativeOwner = next.id;
      return next;
    },
    isCurrent,
    start: (lease) => enqueue(() => runStart(lease)),
    stop: (lease) => enqueue(() => runStop(lease)),
    setRoute: (lease, route) => enqueue(() => runRoute(lease, route)),
  };
}
