/**
 * Whether our server has said that this app is too old (T-051 H12b). One for the running app, in memory only: a start
 * begins without it, and a refusal brings it again.
 */
export type UpdateState = "none" | "shown" | "lifted";

const whenGone = new Set<() => void>();

/** Told when the notice goes, for whatever was refused while it was there (F-T-051-41). Returns the way to stop. */
export function onNoticeGone(listener: () => void): () => void {
  whenGone.add(listener);
  return () => void whenGone.delete(listener);
}

export class UpdateNotice {
  private state: UpdateState = "none";
  private refusals = 0;
  private readonly listeners = new Set<() => void>();

  /** `ask`: a small question that an app of a good version gets an ordinary answer to. */
  constructor(private readonly ask: () => Promise<unknown>) {}

  getState = (): UpdateState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** A request was refused. A notice that the person lifted stays lifted. */
  refused(): void {
    this.refusals += 1;
    if (this.state === "none") this.set("shown");
  }

  notNow(): void {
    if (this.state === "shown") this.set("lifted");
  }

  /** The app has come to the front: a lifted notice is shown again, and the server is asked once. */
  front(): void {
    if (this.state === "none") return;
    this.set("shown");
    const heard = this.refusals;
    void this.ask().then(
      () => {
        if (this.refusals === heard) this.set("none"); // a refusal heard since then is newer than this answer
      },
      () => undefined,
    );
  }

  private set(state: UpdateState): void {
    if (this.state === state) return;
    this.state = state;
    for (const listener of [...this.listeners]) listener();
    if (state === "none") for (const listener of [...whenGone]) listener();
  }
}
