/**
 * Runs async tasks strictly one after another, in the order `run` was called. A task that fails rejects ITS
 * promise only; the next task still runs. A task must never call `run` on the queue it runs in (it would wait
 * for itself forever).
 */
export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task);
    this.tail = result.catch(() => undefined);
    return result;
  }
}
