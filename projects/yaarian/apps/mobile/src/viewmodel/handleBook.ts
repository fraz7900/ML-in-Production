import type { AccountId, ProfileCard } from "@yaarian/shared";

import { ApiError, type ApiErrorCode } from "../api/errors";
import type { ScopeOwned, SessionScope } from "../sync/sessionScope";

/** Shown when a handle cannot be looked up (unknown, blocked either way, or no profile yet). */
export const UNKNOWN_HANDLE = "Someone";

/** The least time before an id without an answer is read again. */
export const HANDLE_RETRY_MS = 60_000;

/** The answers of `GET /v1/profiles/:accountId` that are about the id itself. Every other failure may pass. */
const DEFINITE: ReadonlySet<ApiErrorCode> = new Set(["not_found", "invalid_request"]);

/** An id that was read. `since`: when it was sent, or failed for a passing reason; null once it is settled. */
interface Read {
  readonly since: number | null;
}

const SETTLED: Read = { since: null };

/**
 * Resolves account ids to handles (`GET /v1/profiles/:id` in the app), one book per signed-in session. A handle or a
 * definite refusal settles the id. Otherwise (a passing failure, or no answer: the API client has no request timeout) it
 * may be read again, but only when a screen asks and at least `HANDLE_RETRY_MS` later (no timer, no retry loop). The
 * first handle to arrive counts, also from a superseded read, since a slow read is not a failed one; a handle cannot
 * change. So a name can stay if a newer read, still pending then, would have said `not_found`, as it does when a block
 * follows a resolved read. A superseded read's failure is ignored. A failed lookup shows a generic name and nothing
 * about the failure is exposed. A closed book is empty for good: it sends nothing and drops answers that arrive late.
 */
export class HandleBook implements ScopeOwned {
  private handles: Readonly<Record<string, string>> = {};
  private readonly reads = new Map<string, Read>();
  private readonly listeners: Set<() => void>;
  private version = 0;
  private closed = false;

  constructor(
    private readonly lookup: (id: AccountId) => Promise<Pick<ProfileCard, "handle">>,
    onChange: () => void = () => undefined,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.listeners = new Set([onChange]);
  }

  request(ids: readonly AccountId[]): void {
    for (const id of ids) {
      if (this.closed) return;
      const last = this.reads.get(id);
      if (last !== undefined && !this.mayReadAgain(last)) continue;
      const read: Read = { since: this.now() };
      this.reads.set(id, read);
      this.lookup(id).then(
        (profile) => this.remember(id, profile.handle),
        (failure: unknown) => this.failed(id, read, failure),
      );
    }
  }

  get(id: AccountId): string {
    return this.handles[id] ?? UNKNOWN_HANDLE;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    if (this.closed) return () => undefined;
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Changes whenever `get` may answer differently. */
  readonly getVersion = (): number => this.version;

  /** The sign-out drain has nothing to send: the names go at once. */
  finish(): Promise<void> {
    this.close();
    return Promise.resolve();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.handles = {};
    this.reads.clear(); // with no entry, an answer still on its way is dropped
    const listeners = [...this.listeners];
    this.listeners.clear();
    this.notify(listeners); // a mounted screen must stop showing the names now, not at its next render
  }

  /** A clock moved back since then does not count as "recently". */
  private mayReadAgain({ since }: Read): boolean {
    if (since === null) return false;
    const elapsed = this.now() - since;
    return elapsed < 0 || elapsed >= HANDLE_RETRY_MS;
  }

  private remember(id: string, handle: string): void {
    const current = this.reads.get(id);
    if (current === undefined || current === SETTLED) return;
    this.reads.set(id, SETTLED);
    this.handles = { ...this.handles, [id]: handle };
    this.notify([...this.listeners]);
  }

  private failed(id: string, read: Read, failure: unknown): void {
    if (this.reads.get(id) !== read) return;
    const definite = failure instanceof ApiError && DEFINITE.has(failure.code);
    this.reads.set(id, definite ? SETTLED : { since: this.now() });
  }

  private notify(listeners: readonly (() => void)[]): void {
    this.version += 1;
    for (const listener of listeners) listener();
  }
}

/** The session's one book, closed with its scope. Null once the scope is draining or closed. */
export function handleBookFor(scope: SessionScope): HandleBook | null {
  return scope.owned("handles", ({ api }) => new HandleBook((id) => api.getProfile(id)));
}
