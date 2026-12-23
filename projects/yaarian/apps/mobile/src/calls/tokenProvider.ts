import { RoomTokenError, type RoomToken } from "./callApi";
import { roomTokenStillValid } from "./roomTokenPolicy";

/** Design "Token acquisition and provisioning retries": 10 s from entry to `joining`, four attempts, 1/2/4 s backoff. */
export const TOKEN_BUDGET_MS = 10_000;
export const TOKEN_MAX_ATTEMPTS = 4;
export const TOKEN_BACKOFF_MS: readonly number[] = [1000, 2000, 4000];
const MS_PER_SECOND = 1000;

export type JoinFailureReason = "connection_error" | "rate_limited" | "ended";

/** The only failure acquisition reports: a fixed reason, never a body, URL or credential. */
export class JoinFailure extends Error {
  readonly reason: JoinFailureReason;

  constructor(reason: JoinFailureReason) {
    super(reason);
    this.name = "JoinFailure";
    this.reason = reason;
  }
}

export interface TokenProviderDeps {
  callId: string;
  /** Throws `RoomTokenError`; any other error is terminal. */
  fetchToken: (callId: string, signal: AbortSignal) => Promise<RoomToken>;
  now: () => number;
  setTimer: (run: () => void, delayMs: number) => () => void;
  /** The slot's abort signal: aborting stops the retries, the timers and the request in flight. */
  signal: AbortSignal;
}

const abortError = (): Error => Object.assign(new Error("aborted"), { name: "AbortError" });

type Verdict = { kind: "retry" } | { kind: "rate_limited"; hintSeconds: number | null } | { kind: "terminal" } | { kind: "ended" };

function classify(error: unknown): Verdict {
  if (!(error instanceof RoomTokenError)) return { kind: "terminal" };
  if (error.kind === "network") return { kind: "retry" };
  if (error.kind !== "http") return { kind: "terminal" };
  if (error.status >= 500) return { kind: "retry" };
  // Every 403, whatever its code: after a hang-up the route says `not_accepted`, after a block `not_friends` (F-T-041-781).
  if (error.status === 403) return { kind: "ended" };
  if (error.status === 429) return { kind: "rate_limited", hintSeconds: error.retryAfterSeconds };
  return { kind: "terminal" };
}

/**
 * A lazy, single-acquisition credential provider for one join. The budget starts at creation (entry to `joining`).
 * Every ask shares one acquisition; a failure stays failed; a token that expired by the time it is asked for again is
 * refused, so the adapter never enters the SDK with stale credentials.
 */
export function createTokenProvider(deps: TokenProviderDeps): () => Promise<RoomToken> {
  const { callId, fetchToken, now, setTimer, signal } = deps;
  const deadline = now() + TOKEN_BUDGET_MS;
  let acquisition: Promise<RoomToken> | null = null;

  const attempt = (remainingMs: number): Promise<RoomToken> =>
    new Promise<RoomToken>((resolve, reject) => {
      const request = new AbortController();
      let settled = false;
      const finish = (action: () => void): void => {
        if (settled) return;
        settled = true;
        cancelTimer();
        signal.removeEventListener("abort", onAbort);
        action();
      };
      const cancelTimer = setTimer(() => finish(() => {
        request.abort();
        reject(new RoomTokenError("network"));
      }), remainingMs);
      const onAbort = (): void => finish(() => {
        request.abort();
        reject(abortError());
      });
      signal.addEventListener("abort", onAbort, { once: true });
      try {
        fetchToken(callId, request.signal).then(
          (token) => finish(() => resolve(token)),
          (error: unknown) => finish(() => reject(error)),
        );
      } catch (error) {
        finish(() => reject(error));
      }
    });

  const sleep = (delayMs: number): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      const cancel = setTimer(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      }, delayMs);
      const onAbort = (): void => {
        cancel();
        reject(abortError());
      };
      signal.addEventListener("abort", onAbort, { once: true });
    });

  const acquire = async (): Promise<RoomToken> => {
    for (let index = 0; index < TOKEN_MAX_ATTEMPTS; index += 1) {
      if (signal.aborted) throw abortError();
      if (now() >= deadline) throw new JoinFailure("connection_error");
      try {
        const token = await attempt(deadline - now());
        if (signal.aborted) throw abortError();
        if (now() >= deadline) throw new JoinFailure("connection_error"); // F-T-015-704: an overdue success loses to the budget
        return token;
      } catch (error) {
        if (signal.aborted) throw abortError();
        const verdict = classify(error);
        if (verdict.kind === "terminal") throw new JoinFailure("connection_error");
        if (verdict.kind === "ended") throw new JoinFailure("ended");
        const hintSeconds = verdict.kind === "rate_limited" ? verdict.hintSeconds : null;
        const failure = new JoinFailure(verdict.kind === "rate_limited" ? "rate_limited" : "connection_error");
        if (verdict.kind === "rate_limited" && hintSeconds === null) throw failure;
        if (index === TOKEN_MAX_ATTEMPTS - 1) throw failure;
        const backoff = TOKEN_BACKOFF_MS[index] as number;
        const delay = hintSeconds === null ? backoff : Math.max(hintSeconds * MS_PER_SECOND, backoff);
        if (now() + delay >= deadline) throw failure;
        await sleep(delay);
      }
    }
    throw new JoinFailure("connection_error");
  };

  return () => {
    acquisition ??= acquire();
    return acquisition.then((token) => {
      if (signal.aborted) throw abortError();
      if (!roomTokenStillValid(token.expiresAtMs, now())) throw new JoinFailure("connection_error");
      return token;
    });
  };
}
