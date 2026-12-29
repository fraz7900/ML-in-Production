import type { AccountId, ProfileCard } from "@yaarian/shared";

import { ApiError, type ApiErrorCode } from "../api/errors";
import type { ScopeOwned, SessionScope } from "../sync/sessionScope";

/** Shown when a handle cannot be looked up (unknown, blocked either way, or no profile yet). */
export const UNKNOWN_HANDLE = "Someone";

/** The least time before an id without an answer is read again. */
export const HANDLE_RETRY_MS = 60_000;

/** How many reads of one book are on their way at once; the server lets only a few of one sign-in wait (D-614). */
export const HANDLE_READS_AT_ONCE = 4;

/** The answers of `GET /v1/profiles/:accountId` that are about the id itself. Every other failure may pass. */
const DEFINITE: ReadonlySet<ApiErrorCode> = new Set(["not_found", "invalid_request"]);

/**
 * An id that was read. `since`: when it was sent, or failed for a passing reason; null once it is settled.
 * `sentElapsed`: the elapsed clock at the sending, kept only while the read is on its way.
 */
interface Read {
  readonly since: number | null;
  readonly sentElapsed?: number;
}

/** A read on its way. */
interface SentRead extends Read {
  readonly since: number;
  readonly sentElapsed: number;
}

const SETTLED: Read = { since: null };

/**
 * Handles for account ids (`GET /v1/profiles/:id` in the app), one book per signed-in session. At most
 * `HANDLE_READS_AT_ONCE` reads are on their way; other ids wait in the order asked and go when a read ends or a screen
 * asks. A handle or a definite refusal settles an id. An unanswered read (the API client has no request timeout) holds
 * its place until the book finds `HANDLE_RETRY_MS` passed since the sending on the wall or the elapsed clock, and never
 * takes it back. Then, or that long after a passing failure (a wall clock moved back does not delay that), a screen may
 * have it read again (no timer); a waiting re-read stays and goes in its turn. The first handle to arrive counts, also
 * from a superseded read (handles cannot change), so a name can stay although a newer, pending read would have said
 * `not_found`, as after a block. A superseded read's failure is ignored. A failed lookup shows a generic name and
 * exposes nothing about it. A closed book is empty for good: it sends nothing and drops late answers.
 */
export class HandleBook implements ScopeOwned {
  private handles: Readonly<Record<string, string>> = {};
  private readonly reads = new Map<string, Read>();
  private readonly waiting = new Set<AccountId>();
  private readonly unanswered = new Set<SentRead>(); // those that hold a place
  private readonly listeners: Set<() => void>;
  private version = 0;
  private closed = false;

  constructor(
    private readonly lookup: (id: AccountId) => Promise<Pick<ProfileCard, "handle">>,
    onChange: () => void = () => undefined,
    private readonly now: () => number = () => Date.now(),
    private readonly elapsed: () => number = () => performance.now(),
  ) {
    this.listeners = new Set([onChange]);
  }

  request(ids: readonly AccountId[]): void {
    if (this.closed) return;
    this.letOldReadsGo();
    for (const id of ids) {
      const last = this.reads.get(id);
      if (last === undefined || this.mayReadAgain(last)) this.waiting.add(id);
    }
    this.send();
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
    this.waiting.clear(); // and nothing is left to send
    const listeners = [...this.listeners];
    this.listeners.clear();
    this.notify(listeners); // a mounted screen must stop showing the names now, not at its next render
  }

  /**
   * The one look at the clocks for the reads on their way. One gets old only by time that has passed, on either clock
   * (one may stand in sleep), and gives up its place for good.
   */
  private letOldReadsGo(): void {
    for (const read of this.unanswered) {
      if (this.now() - read.since >= HANDLE_RETRY_MS || this.elapsed() - read.sentElapsed >= HANDLE_RETRY_MS) {
        this.unanswered.delete(read);
      }
    }
  }

  private send(): void {
    for (const id of this.waiting) {
      if (this.unanswered.size >= HANDLE_READS_AT_ONCE) return;
      this.waiting.delete(id);
      const read: SentRead = { since: this.now(), sentElapsed: this.elapsed() };
      this.reads.set(id, read);
      this.unanswered.add(read);
      // Async, so a lookup that throws at once rejects like any other and gives its place back.
      (async () => this.lookup(id))().then(
        (profile) => {
          this.unanswered.delete(read);
          this.remember(id, profile.handle);
          this.letOldReadsGo();
          this.send();
        },
        (failure: unknown) => {
          this.unanswered.delete(read);
          this.failed(id, read, failure);
          this.letOldReadsGo();
          this.send();
        },
      );
    }
  }

  /** On its way: only once it holds no place. After a failure, a clock moved back does not count as "recently". */
  private mayReadAgain(read: Read): boolean {
    const { since, sentElapsed } = read;
    if (since === null) return false;
    if (sentElapsed !== undefined) return !this.unanswered.has(read as SentRead);
    const wall = this.now() - since;
    return wall < 0 || wall >= HANDLE_RETRY_MS;
  }

  private remember(id: string, handle: string): void {
    const current = this.reads.get(id);
    if (current === undefined || current === SETTLED) return;
    this.reads.set(id, SETTLED);
    this.waiting.delete(id);
    this.handles = { ...this.handles, [id]: handle };
    this.notify([...this.listeners]);
  }

  private failed(id: string, read: Read, failure: unknown): void {
    if (this.reads.get(id) !== read) return;
    const definite = failure instanceof ApiError && DEFINITE.has(failure.code);
    this.reads.set(id, definite ? SETTLED : { since: this.now() });
    if (definite) this.waiting.delete(id);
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
