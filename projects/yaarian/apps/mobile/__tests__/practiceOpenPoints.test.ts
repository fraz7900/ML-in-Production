// T-041 S7 P10d: a microphone question that is never answered (F-T-041-2561), and the cards that a taken yes has closed
// (F-T-041-2575).
import { ANSWER_IDLE, card, next, type AnswerInput, type AnswerState } from "../src/practice/answerMachine";
import { createMicrophone, MICROPHONE_WAIT_MS } from "../src/practice/microphone";
import { req } from "../test-support/askHarness";
import { elapse, FakeClock, settle } from "../test-support/callFakes";
import { FRIEND, ME } from "../test-support/fixtures";

type Word = "granted" | "denied";

/** A phone whose first question gets no answer, ever; later ones are known. */
function lostOnce() {
  const clock = new FakeClock();
  const request = jest.fn((): Promise<Word> => (request.mock.calls.length === 1 ? new Promise(() => undefined) : Promise.resolve("granted")));
  const microphone = createMicrophone({ request, inBackground: () => false, setTimer: clock.setTimer });
  const tap = () => {
    const answers: boolean[] = [];
    void microphone().then((allowed) => answers.push(allowed));
    return answers;
  };
  return { clock, request, tap };
}

describe("F-T-041-2561: a question that is never answered holds up nothing", () => {
  it("after its 60 s the next tap looks at the permission anew", async () => {
    const t = lostOnce();
    const first = t.tap();
    await elapse(t.clock, MICROPHONE_WAIT_MS);
    const second = t.tap();
    await settle();
    expect([first, second, t.request.mock.calls.length]).toEqual([[false], [true], 2]);
  });
});

const A = req({ requester: FRIEND, recipient: ME });
const B = {
  ...A, id: `treq_${"U".repeat(22)}`, requester: `acct_${"C".repeat(22)}`, createdAt: "2026-12-16T12:00:01.000Z",
  expiresAt: "2026-12-16T12:01:01.000Z",
} as typeof A;
const view = { call: { id: `call_${"C".repeat(22)}`, state: "accepted" }, acceptedByThisSession: true } as never;
const drive = (inputs: readonly AnswerInput[]): AnswerState =>
  inputs.reduce((state, input) => next(state, input).state, ANSWER_IDLE(ME));

describe("F-T-041-2575: after a yes that the server took, the others are read before one is drawn", () => {
  it("also when no call follows and the event about them is lost", () => {
    const state = drive([
      { type: "event", request: A, now: 0 }, { type: "event", request: B, now: 10 },
      { type: "yes", requestId: A.id, now: 1_500 }, { type: "accepted", requestId: A.id, view, now: 2_000 },
      { type: "joinOver", requestId: A.id, silent: true, now: 12_000 },
    ]);
    expect(card(state)).toBeNull();
  });
});
