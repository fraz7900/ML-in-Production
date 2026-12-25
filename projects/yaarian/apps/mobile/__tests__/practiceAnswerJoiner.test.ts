// T-041 S7: points 4 and 9 of the list for P6, a join whose word comes before `joinPractice` has returned.
import type { PracticeJoin } from "../src/calls/CallController";
import { createAnswerJoiner } from "../src/practice/answerJoiner";
import { otherCallSlot } from "../src/practice/runtimeParts";
import { CALL, ID } from "../test-support/askHarness";
import { FRIEND, ME } from "../test-support/fixtures";

function join(joinPractice: (given: PracticeJoin) => boolean) {
  const words: string[] = [];
  const joiner = createAnswerJoiner({
    calls: {
      joinPractice,
      takeBackPractice: () => Promise.resolve(),
      refresh: () => undefined,
      snapshot: () => ({ callId: null, overlay: false }) as never,
    },
    bus: { subscribe: () => () => undefined },
    selfId: ME,
    peerName: () => null,
    report: () => undefined,
  });
  joiner.join(
    { type: "join", requestId: ID, callId: CALL, from: FRIEND },
    { id: CALL } as never,
    {
      held: () => words.push("held"),
      joined: () => words.push("joined"),
      over: () => words.push("over"),
      refused: () => words.push("refused"),
    },
  );
  return { words, joiner };
}

it.each([
  ["incomingRinging", "ringing"],
  ["outgoingRinging", "talking"],
  ["active", "talking"],
  ["ended", "talking"],
])("F-T-041-2381: another call in %s counts as %s", (phase, slot) => {
  expect(otherCallSlot({ callId: CALL, phase, overlay: true } as never, null)).toBe(slot);
});

describe("a word of the join before it returns", () => {
  it("a call read as ended: over is reported before the refusal", () => {
    const t = join((given) => {
      given.onOver(false);
      return false;
    });
    expect(t.words).toEqual(["over", "refused"]);
  });

  it("connected at once: nothing is held, and there is nothing to take back", () => {
    const t = join((given) => {
      given.onConnected();
      return true;
    });
    expect([t.words, t.joiner.stop(CALL)]).toEqual([["joined"], null]);
  });
});
