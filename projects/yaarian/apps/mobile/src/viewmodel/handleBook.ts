import type { AccountId, ProfileCard } from "@yaarian/shared";

import { ApiError, type ApiErrorCode } from "../api/errors";
import type { ScopeOwned, SessionScope } from "../sync/sessionScope";

/** Shown when a handle cannot be looked up (unknown, blocked either way, or no profile yet). */
export const UNKNOWN_HANDLE = "Someone";

/** The least time between a temporary failure and the next read of the same id. */
export const HANDLE_RETRY_MS = 60_000;

/** Failures that may pass; every other one is final for the session. */
const TEMPORARY: ReadonlySet<ApiErrorCode> = new Set(["rate_limited", "network", "internal"]);

/**
 * Resolves account ids to handles (`GET /v1/profiles/:id` in the app), one book per signed-in session. An id is read once;
 * after a temporary failure it may be read again, but only when a screen asks and at least `HANDLE_RETRY_MS` later (no
 * timer, no retry loop). A failed lookup shows a generic name and nothing about the failure is exposed. A closed book is
 * empty for good: it sends nothing and drops answers that arrive late.
 */
export class HandleBook implements ScopeOwned {
  private handles: Readonly<Record<string, string>> = {};
  /** Ids that must not be read (again): in flight, resolved, or failed for good. */
  private readonly asked = new Set<string>();
  /** When each temporarily failed id failed. */
  private readonly failedAt = new Map<string, number>();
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
      if (this.asked.has(id) || this.failedRecently(id)) continue;
      this.asked.add(id);
      this.failedAt.delete(id);
      this.lookup(id).then(
        (profile) => this.remember(id, profile.handle),
        (failure: unknown) => this.failed(id, failure),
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
    this.asked.clear();
    this.failedAt.clear();
    const listeners = [...this.listeners];
    this.listeners.clear();
    this.notify(listeners); // a mounted screen must stop showing the names now, not at its next render
  }

  /** A clock moved back since the failure does not count as "recently". */
  private failedRecently(id: string): boolean {
    const at = this.failedAt.get(id);
    if (at === undefined) return false;
    const elapsed = this.now() - at;
    return elapsed >= 0 && elapsed < HANDLE_RETRY_MS;
  }

  private remember(id: string, handle: string): void {
    if (this.closed) return;
    this.handles = { ...this.handles, [id]: handle };
    this.notify([...this.listeners]);
  }

  private failed(id: string, failure: unknown): void {
    if (this.closed || !(failure instanceof ApiError) || !TEMPORARY.has(failure.code)) return;
    this.asked.delete(id);
    this.failedAt.set(id, this.now());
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
