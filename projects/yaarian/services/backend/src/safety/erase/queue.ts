// T-052 S6b1: how one minute of the erasing loop is shared between its kinds of work.

/** "more": something went and the item has more; "did": something went; "idle": nothing did. */
export type StepResult = "more" | "did" | "idle";

/** A place in a list: the time it is ordered by, as text with all six microsecond digits, and the id. */
export interface Mark { id: string; ended: string }

export interface EraseQueue {
  /** Stay on an item until it has no more (chats). Else an item gets one step and goes behind the others. */
  drain?: boolean;
  /** One list for the minute: what comes after the mark first, then from the start again. */
  list(after: Mark | undefined): Promise<Mark[]>;
  step(id: string): Promise<StepResult>;
}

export interface Turns {
  now: () => number;
  pause: () => Promise<void>;
  stopped: () => boolean;
  failed: () => void;
  turnMs: number;
  /** The mode `all`: a step for every kind however late it is, and a pause between any two steps that did something. */
  everyKind: boolean;
}

/**
 * Rounds through the queues in their order, one turn each, until the deadline or until nothing is listed. An error of
 * one item is one word, and the next item: it may have committed all the same, so nothing is concluded from it.
 *
 * With `everyKind` each queue with work gets one step in the first round even when the time is spent. So a minute can run
 * over by seven steps: the call step up to 2.9 s, each other one its 1 s transaction, each plus waits for a connection.
 * A second tick never starts while one runs.
 */
export function createMinute(queues: readonly EraseQueue[], turns: Turns): (deadline: number) => Promise<void> {
  // The marks outlive the minutes: whatever fails or waits is so never the first again before the others had a turn.
  const marks = new Map<EraseQueue, Mark>();
  return async (deadline) => {
    const lists = new Map<EraseQueue, { items: Mark[]; seen: Set<string> }>();
    let owed = false;
    for (let first = true; ; first = false) {
      for (const queue of queues) {
        if (turns.stopped()) return;
        let list = lists.get(queue);
        if (!list) {
          let items: Mark[] = [];
          try { items = await queue.list(marks.get(queue)); } catch { turns.failed(); }
          list = { items, seen: new Set() };
          lists.set(queue, list);
        }
        const turnEnd = Math.min(turns.now() + turns.turnMs, deadline);
        for (let must = first && turns.everyKind; list.items.length && !turns.stopped() && (must || turns.now() < turnEnd);
          must = false) {
          if (owed) {
            await turns.pause();
            owed = false;
            if (turns.stopped()) return;
          }
          const item = list.items[0]!;
          let result: StepResult = "idle";
          try { result = await queue.step(item.id); } catch { turns.failed(); }
          const more = result === "more";
          if (!(more && queue.drain)) list.items.shift();
          if (more && !queue.drain) list.items.push(item);
          // Only the first visit of a minute moves the mark of a queue that takes turns.
          if (queue.drain ? !more : !list.seen.has(item.id)) marks.set(queue, item);
          list.seen.add(item.id);
          if (turns.everyKind) owed = result !== "idle";
          else if (more && !turns.stopped() && turns.now() < deadline) await turns.pause();
        }
      }
      if (turns.now() >= deadline || [...lists.values()].every((list) => !list.items.length)) return;
    }
  };
}
