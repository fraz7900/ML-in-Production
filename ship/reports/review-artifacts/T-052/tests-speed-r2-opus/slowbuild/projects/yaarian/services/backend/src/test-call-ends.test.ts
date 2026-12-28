// The retry of the ending tests' helper: which time it looks at (F-T-041-1522).
import { describe, expect, it, vi } from "vitest";

import { againOn503, timed } from "./test-call-ends.js";

describe("againOn503", () => {
  it.each([
    ["a quick 503 behind a slow first request is a failure", 4_200, 10, 1],
    ["a 503 that took the whole wait is asked again", 10, 4_200, 4],
  ])("%s", async (_name, first, second, asks) => {
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    const answer = (statusCode: number, ms: number) => timed(async () => { now += ms; return { statusCode }; });
    let asked = 0;
    try {
      const reply = await againOn503(async () => {
        asked++;
        await answer(200, first);
        return answer(503, second);
      });
      expect([reply.statusCode, asked]).toEqual([503, asks]);
    } finally {
      clock.mockRestore();
    }
  });
});
