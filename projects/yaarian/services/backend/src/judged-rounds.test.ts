import { describe, expect, it } from "vitest";

import { judgedRounds, watchStandstill, type Round } from "./judged-rounds.js";

const pass = () => undefined;
const fail = (what: string) => () => { throw new Error(what); };

// Plays the given rounds in turn and counts how many were asked for.
function script(...rounds: Array<Partial<Round>>) {
  const played = { count: 0 };
  const round = async (): Promise<Round> => ({ late: undefined, never: pass, inTime: pass, ...rounds[played.count++] });
  return { played, run: () => judgedRounds(round) };
}

describe("judgedRounds", () => {
  it("repeats a late round without judging what lateness can spoil", async () => {
    const { played, run } = script({ late: "slow", inTime: fail("judged a late round") }, {});
    await run();
    expect(played.count).toBe(2);
  });

  it("is red at the first round that was in time, when the server is wrong", async () => {
    const { played, run } = script({ late: "slow" }, { inTime: fail("wrong server") }, {});
    await expect(run()).rejects.toThrow("wrong server");
    expect(played.count).toBe(2);
  });

  it("is red at once when a late round shows what a correct server can never do", async () => {
    const { played, run } = script({ late: "slow", never: fail("impossible answer") }, {});
    await expect(run()).rejects.toThrow("impossible answer");
    expect(played.count).toBe(1);
  });

  it("ends with a clear message after three late rounds", async () => {
    const { played, run } = script({ late: "one" }, { late: "two" }, { late: "three" }, {});
    await expect(run()).rejects.toThrow("this computer was too slow to try it (3 late rounds): one; two; three");
    expect(played.count).toBe(3);
  });

  it("notices that the process stood still", async () => {
    const stood = watchStandstill();
    await new Promise((resolve) => setTimeout(resolve, 10));
    const until = Date.now() + 300;
    while (Date.now() < until);
    expect(stood()).toBeGreaterThanOrEqual(200);
  });
});
