// T-056, D-614 and D-616: one waiting line in front of the sign-in. Keys this process has seen sign in go first.
// The order decides only who goes first: every request still asks the database.
import { HttpError } from "../http.js";
import { budgetExpired, remainingMs, type Deadline } from "./deadline.js";
import type { Session } from "./session-lookup.js";

export const SIGN_IN_LINE = { front: 400, back: 200, perKey: 8, waitMs: 1_000, known: 10_000 };
// The pool's own words, so the reply and the log line of a refusal are those of a full pool.
const full = () => new Error("timeout exceeded when trying to connect");

type Waiter = { keyHash: string; go: () => void };

export class SignInLine {
  // Private fields, so that no log line or printed object can show a hash.
  readonly #front = new Set<Waiter>();
  readonly #back = new Set<Waiter>();
  readonly #known = new Set<string>(); // the least recently used first
  #running = 0;

  constructor(private readonly places: number, private readonly numbers: typeof SIGN_IN_LINE = SIGN_IN_LINE) {}

  async run<T extends Pick<Session, "status">>(keyHash: string, signal: AbortSignal, deadline: Deadline | undefined,
    lookup: () => Promise<T>): Promise<T> {
    if (this.#running < this.places) ++this.#running;
    else await this.#wait(keyHash, signal, deadline);
    try {
      const session = await lookup();
      if (session.status === "active") this.#remember(keyHash);
      else this.#forget(keyHash);
      return session;
    } catch (error) {
      // The lookup refused the key: unknown, over, or barred. A server fault (503) says nothing about it.
      if (error instanceof HttpError && error.status < 500) this.#forget(keyHash);
      throw error;
    } finally {
      this.#leave();
    }
  }

  #wait(keyHash: string, signal: AbortSignal, deadline: Deadline | undefined): Promise<void> {
    const { front, back, perKey, waitMs } = this.numbers;
    const room = (queue: Set<Waiter>, size: number) =>
      queue.size < size && [...queue].filter((waiter) => waiter.keyHash === keyHash).length < perKey;
    const queue = this.#known.has(keyHash) && room(this.#front, front) ? this.#front
      : room(this.#back, back) ? this.#back : undefined;
    if (!queue) throw full();
    const left = deadline ? remainingMs(deadline) : Infinity;
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", gone);
        queue.delete(waiter);
      };
      const gone = () => { done(); reject(budgetExpired()); };
      const waiter = { keyHash, go: () => { done(); resolve(); } };
      const timer = setTimeout(() => { done(); reject(left < waitMs ? budgetExpired() : full()); }, Math.min(left, waitMs));
      queue.add(waiter);
      signal.addEventListener("abort", gone, { once: true });
    });
  }

  // The place goes straight to the next one, so a new arrival cannot take it in between.
  #leave(): void {
    const next = this.#front.values().next().value ?? this.#back.values().next().value;
    if (next) next.go();
    else --this.#running;
  }

  #remember(keyHash: string): void {
    this.#known.delete(keyHash);
    this.#known.add(keyHash);
    if (this.#known.size > this.numbers.known) this.#known.delete(this.#known.values().next().value!);
  }

  // Requests of this key that already wait in front keep their place.
  #forget(keyHash: string): void {
    this.#known.delete(keyHash);
  }
}
