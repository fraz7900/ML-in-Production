// T-056, D-614 and D-616: one waiting line in front of the sign-in. Keys this process has seen sign in go first.
// The order decides only who goes first: every request still asks the database.
import { HttpError } from "../http.js";
import { budgetExpired, type Deadline } from "./deadline.js";
import type { Session } from "./session-lookup.js";

// turns: how many places in a row the front is given while someone waits at the back.
export const SIGN_IN_LINE = { front: 400, back: 200, perKey: 8, turns: 8, waitMs: 1_000, known: 10_000 };
// The pool's own words, so the reply and the log line of a refusal are those of a full pool.
const full = () => new Error("timeout exceeded when trying to connect");

// stale: the key was refused while this lookup ran, so its answer is older than the refusal.
type Lookup = { keyHash: string; stale?: boolean };
type Waiter = { keyHash: string; go: () => boolean };

export class SignInLine {
  // Private fields, so that no log line or printed object can show a hash.
  readonly #front = new Set<Waiter>();
  readonly #back = new Set<Waiter>();
  readonly #known = new Set<string>(); // the least recently used first
  readonly #running = new Set<Lookup>();
  #inFront = 0; // places in a row given to the front while someone waited at the back

  constructor(private readonly places: number, private readonly numbers: typeof SIGN_IN_LINE = SIGN_IN_LINE) {}

  async run<T extends Pick<Session, "status">>(keyHash: string, signal: AbortSignal, deadline: Deadline | undefined,
    lookup: () => Promise<T>): Promise<T> {
    const own: Lookup = { keyHash };
    if (this.#running.size < this.places) this.#running.add(own);
    else await this.#wait(own, signal, deadline);
    try {
      const session = await lookup();
      if (session.status !== "active") this.forget(keyHash);
      else if (!own.stale) this.#remember(keyHash);
      return session;
    } catch (error) {
      // The lookup refused the key: unknown, over, or barred. A server fault (503) says nothing about it.
      if (error instanceof HttpError && error.status < 500) this.forget(keyHash);
      throw error;
    } finally {
      this.#leave(own);
    }
  }

  // Requests of this key that already wait keep their place.
  forget(keyHash: string): void {
    this.#known.delete(keyHash);
    for (const lookup of this.#running) if (lookup.keyHash === keyHash) lookup.stale = true;
  }

  // Running, waiting in front, waiting at the back. Numbers only.
  counts(): [number, number, number] {
    return [this.#running.size, this.#front.size, this.#back.size];
  }

  #wait(own: Lookup, signal: AbortSignal, deadline: Deadline | undefined): Promise<void> {
    const { keyHash } = own;
    const { front, back, perKey, waitMs } = this.numbers;
    const room = (queue: Set<Waiter>, size: number) =>
      queue.size < size && [...queue].filter((waiter) => waiter.keyHash === keyHash).length < perKey;
    const queue = this.#known.has(keyHash) && room(this.#front, front) ? this.#front
      : room(this.#back, back) ? this.#back : undefined;
    if (!queue) throw full();
    // One reading of the clock: the end is never later than the request's own deadline.
    const now = performance.now(), end = Math.min(deadline?.expiresAt ?? Infinity, now + waitMs);
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", gone);
        queue.delete(waiter);
        if (!this.#back.size) this.#inFront = 0;
      };
      const expire = () => { done(); reject(end < now + waitMs ? budgetExpired() : full()); };
      const gone = () => { done(); reject(budgetExpired()); };
      // A late event loop can free a place before the overdue timer has run.
      const go = () => {
        if (performance.now() >= end) { expire(); return false; }
        done();
        this.#running.add(own);
        resolve();
        return true;
      };
      const waiter = { keyHash, go };
      const timer = setTimeout(expire, end - now);
      queue.add(waiter);
      signal.addEventListener("abort", gone, { once: true });
    });
  }

  // The place goes straight to the next one, so a new arrival cannot take it in between.
  #leave(over: Lookup): void {
    this.#running.delete(over);
    for (;;) {
      const front = this.#front.values().next().value, back = this.#back.values().next().value;
      const next = back && (!front || this.#inFront >= this.numbers.turns) ? back : front;
      if (!next) return;
      if (!next.go()) continue;
      if (next === back) this.#inFront = 0;
      else if (this.#back.size) ++this.#inFront;
      return;
    }
  }

  #remember(keyHash: string): void {
    this.#known.delete(keyHash);
    this.#known.add(keyHash);
    if (this.#known.size > this.numbers.known) this.#known.delete(this.#known.values().next().value!);
  }
}
