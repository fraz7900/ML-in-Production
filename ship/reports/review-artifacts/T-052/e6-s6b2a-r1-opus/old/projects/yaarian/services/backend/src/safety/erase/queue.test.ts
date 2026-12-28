// T-052 S6b1: the queues of one minute, without a database.
import { describe, expect, it } from "vitest";

import { createMinute, type StepResult } from "./queue.js";

describe("one minute of the erasing loop (T-052 S6b1)", () => {
  it("moves the mark by the first visit of an item only, not by its further batches", async () => {
    const after: (string | undefined)[] = [], answers: StepResult[] = ["more"]; // the first item has more, once
    const minute = createMinute([{
      list: async (mark) => { after.push(mark?.id); return ["a", "b", "c"].map((id) => ({ id, ended: id })); },
      step: async () => answers.shift() ?? "did",
    }], { now: () => 0, pause: async () => {}, stopped: () => false, failed: () => {}, turnMs: 1, everyKind: true });
    await minute(1);
    await minute(1);
    expect(after).toEqual([undefined, "c"]);
  });
});
